import type { TeamClient } from "./api";
import { retire, toast } from "@reemoat/ui";
import { ApiError } from "../http";
import { untilWords } from "./inbox/when.js";
import { NO_FILTER, type InboxFilter } from "./inbox";
import type { BulkAction, FeedEvent, Follower, InboxRow, Preferences, RowAction, Subscribing } from "./types";

export interface InboxState {
  /** Every active row, newest first; null until read. */
  inbox: InboxRow[] | null;
  snoozed: InboxRow[];
  /** Read once somebody looks. */
  archived: { rows: InboxRow[]; next: string | null } | null;
  inboxFailed: boolean;
  /** Where the task page is to scroll to. */
  focus: { taskId: string; commentId?: string; runId?: string } | null;
  undo: { words: string; back: () => void } | null;
  /** The tasks with something new on them. */
  marks: ReadonlySet<string>;
  /** Unread rows of each of the person's workspaces. */
  elsewhere: ReadonlyMap<string, number>;
  /** Of the tasks somebody has opened. */
  followers: ReadonlyMap<string, Follower[]>;
  preferences: Preferences | null;
  preferencesFailed: boolean;
}

export const NO_INBOX: InboxState = { inbox: null, snoozed: [], archived: null, inboxFailed: false, focus: null, undo: null, marks: new Set(), elsewhere: new Map(), followers: new Map(), preferences: null, preferencesFailed: false };

export interface InboxDeps {
  client: TeamClient;
  get(): InboxState & { workspace: { id: string } | null };
  set(patch: Partial<InboxState>): void;
  refused(cause: unknown): void;
  signedOut(): void;
}

const ARCHIVE_PAGE = 50;
const UNDO_TOAST = "inbox-undo";
const snoozedWords = (until: number): string => `Snoozed until ${untilWords(until, Date.now())}`;
const ARCHIVE_MAX = 100;
const TIMER_MAX = 2 ** 31 - 1;

/** The inbox of the open workspace. Every change is read back from the server. */
export class InboxBox {
  private reading = false;
  private again = false;
  private filter: InboxFilter | undefined;
  private marking = false;
  private markAgain = false;
  private wake: ReturnType<typeof setTimeout> | undefined;
  /** Changes of a preference not yet answered, which a read must not take back. */
  private sending: Preferences[] = [];

  private constructor(private readonly deps: InboxDeps) {}

  static create(deps: InboxDeps): InboxBox {
    return new InboxBox(deps);
  }

  private get w(): string | undefined {
    return this.deps.get().workspace?.id;
  }

  reset(): void {
    clearTimeout(this.wake);
  }

  heard(event: FeedEvent): void {
    const held = this.deps.get();
    if (event.kind === "inbox.changed" || event.kind === "doc.deleted") void this.load();
    else if (event.kind === "unread.changed") void this.loadMarks();
    else if (event.kind === "preferences.changed") {
      if (held.preferences !== null) void this.loadPreferences();
    } else if (event.kind === "subscribers.changed") {
      if (event.data.taskId !== null && held.followers.has(event.data.taskId)) void this.loadFollowers(event.data.taskId);
    }
    else if (event.kind === "task.deleted" || event.kind === "task.gone") {
      const keep = (row: InboxRow): boolean => row.taskId !== event.data.id;
      this.deps.set({
        inbox: held.inbox?.filter(keep) ?? null,
        snoozed: held.snoozed.filter(keep),
        archived: held.archived === null ? null : { ...held.archived, rows: held.archived.rows.filter(keep) },
      });
    } else if (event.kind === "project.gone" || event.kind === "project.people") void this.load();
    else if ((event.kind === "comment.changed" || event.kind === "comment.deleted") && held.inbox?.some((row) => row.commentId === event.data.id)) void this.load();
  }

  /** A read asked for while one is under way is made after it, so the last word is never lost. */
  async load(): Promise<void> {
    if (this.reading) {
      this.again = true;
      return;
    }
    this.reading = true;
    try {
      do {
        this.again = false;
        await this.read();
      } while (this.again);
    } finally {
      this.reading = false;
    }
  }

  private async read(): Promise<void> {
    const w = this.w;
    if (w === undefined) return;
    const { client } = this.deps;
    const had = this.deps.get().archived;
    try {
      const [inbox, snoozed, archived] = await Promise.all([
        client.inbox(w),
        client.snoozedInbox(w),
        had === null ? null : client.archivedInbox(w, Math.min(ARCHIVE_MAX, Math.max(ARCHIVE_PAGE, had.rows.length)), null, this.filter),
      ]);
      if (w !== this.w) return;
      this.deps.set({ inbox, snoozed, inboxFailed: false, ...(archived !== null && { archived }) });
      this.sleepUntil(snoozed);
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) this.deps.signedOut();
      else if (w === this.w) this.deps.set({ inboxFailed: true });
    }
  }

  /** A row that wakes is told by no event. */
  private sleepUntil(snoozed: InboxRow[]): void {
    clearTimeout(this.wake);
    const first = Math.min(...snoozed.flatMap((row) => row.snoozedUntil ?? []));
    if (Number.isFinite(first)) this.wake = setTimeout(() => void this.load(), Math.min(TIMER_MAX, Math.max(1000, first - Date.now() + 500)));
  }

  async loadArchive(more = false): Promise<void> {
    const w = this.w;
    if (w === undefined) return;
    const had = this.deps.get().archived;
    const filter = this.filter;
    try {
      const page = await this.deps.client.archivedInbox(w, ARCHIVE_PAGE, more ? (had?.next ?? null) : null, filter);
      // Narrowed while it was away: the newer filter's own read may not have been started.
      if (filter !== this.filter) return await this.loadArchive();
      if (w === this.w) this.deps.set({ archived: more && had !== null ? { rows: [...had.rows, ...page.rows], next: page.next } : page });
    } catch (cause) {
      this.deps.refused(cause);
    }
  }

  /** The archive is narrowed by the server, so a new filter reads it again. */
  narrow(filter: InboxFilter): void {
    if (JSON.stringify(filter) === JSON.stringify(this.filter ?? NO_FILTER)) return;
    this.filter = filter;
    if (this.deps.get().archived !== null) void this.loadArchive();
  }

  remove(row: InboxRow, archived: boolean): Promise<void> {
    return this.act((w) => this.deps.client.removeRow(w, row.taskId, archived));
  }

  /** From the task's page, where there may be no row yet. */
  putOff(taskId: string, until: number): Promise<void> {
    const { client } = this.deps;
    return this.act((w) => client.snooze(w, taskId, until), this.undoable(snoozedWords(until), (w) => client.unsnooze(w, taskId, false)));
  }

  /** Sends the task's page to a comment. */
  look(taskId: string, commentId: string): void {
    this.deps.set({ focus: { taskId, commentId } });
  }

  /** Sends the task's page to a run's line or comment, as `placeOf` names it. */
  point(taskId: string, place: { commentId?: string; runId?: string }): void {
    this.deps.set({ focus: { taskId, ...place } });
  }

  /** One action of the person's; a refusal is said in words. `undo` is offered once it is done, in a toast and on Z. */
  private async act(work: (w: string) => Promise<unknown>, undo: InboxState["undo"] = null): Promise<void> {
    const w = this.w;
    if (w === undefined) return;
    this.deps.set({ undo: null });
    retire(UNDO_TOAST);
    try {
      await work(w);
      if (w === this.w) this.offer(undo);
    } catch (cause) {
      this.deps.refused(cause);
    }
    await this.load();
  }

  private offer(undo: InboxState["undo"]): void {
    this.deps.set({ undo });
    if (undo === null) return;
    // Only while it is still the last act: Z may have taken it already.
    toast("ok", undo.words, { label: "Undo", onPress: () => void (this.deps.get().undo === undo && undo.back()) }, UNDO_TOAST);
  }

  private undoable(words: string, back: (w: string) => Promise<unknown>): InboxState["undo"] {
    return { words, back: () => void this.act(back) };
  }

  row(taskId: string, action: RowAction): Promise<void> {
    const { client } = this.deps;
    const words: Record<RowAction, string> = { read: "Marked read", unread: "Marked unread", archive: "Archived", unarchive: "Moved to the inbox" };
    const opposite: Record<RowAction, RowAction> = { read: "unread", unread: "read", archive: "unarchive", unarchive: "archive" };
    return this.act((w) => client.inboxRow(w, taskId, action), this.undoable(words[action], (w) => client.inboxRow(w, taskId, opposite[action])));
  }

  snooze(row: InboxRow, until: number): Promise<void> {
    const { client } = this.deps;
    const before = row.snoozedUntil;
    const back = (w: string): Promise<void> => (before === null ? client.unsnooze(w, row.taskId, !row.unread) : client.snooze(w, row.taskId, before));
    return this.act((w) => client.snooze(w, row.taskId, until), this.undoable(snoozedWords(until), back));
  }

  unsnooze(row: InboxRow): Promise<void> {
    const { client } = this.deps;
    const before = row.snoozedUntil;
    return this.act(
      (w) => client.unsnooze(w, row.taskId, false),
      before === null ? null : this.undoable("Back in the inbox", (w) => client.snooze(w, row.taskId, before)),
    );
  }

  /** Undone row by row, over the rows that left or changed. */
  async all(action: BulkAction): Promise<void> {
    const { client } = this.deps;
    const w = this.w;
    const before = this.deps.get().inbox ?? [];
    await this.act((id) => client.inboxAll(id, action));
    const now = this.deps.get().inbox;
    if (w !== this.w || now === null) return;
    // Which tasks are finished is the server's to say, so those are the ones that left.
    const left = new Set(now.map((row) => row.taskId));
    const chosen = (row: InboxRow): boolean =>
      action === "read-all" ? row.unread : action === "archive-read" ? !row.unread : action === "archive-all" || !left.has(row.taskId);
    const touched = before.filter(chosen).map((row) => row.taskId);
    if (touched.length === 0) return;
    const opposite: RowAction = action === "read-all" ? "unread" : "unarchive";
    this.offer(
      this.undoable(action === "read-all" ? "All marked read" : `Archived ${touched.length}`, async (id) => {
        for (const task of touched) await client.inboxRow(id, task, opposite);
      }),
    );
  }

  /** The task takes the finishing status and its row is put away; undone, both come back. */
  finish(taskId: string, to: string, was: string): Promise<void> {
    const { client } = this.deps;
    const set = async (w: string, status: string, row: RowAction): Promise<void> => {
      await client.patchTask(w, taskId, { status });
      await client.inboxRow(w, taskId, row);
    };
    return this.act((w) => set(w, to, "archive"), this.undoable("Done and archived", (w) => set(w, was, "unarchive")));
  }

  unfollow(taskId: string): Promise<void> {
    const { client } = this.deps;
    const both = async (w: string, what: Subscribing, row: RowAction): Promise<void> => {
      await client.changeSubscription(w, taskId, what);
      await client.inboxRow(w, taskId, row);
      if (this.deps.get().followers.has(taskId)) await this.loadFollowers(taskId);
    };
    return this.act((w) => both(w, "unsubscribe", "archive"), this.undoable("Unfollowed and archived", (w) => both(w, "unsubscribe/undo", "unarchive")));
  }

  dismissUndo(): void {
    this.deps.set({ undo: null });
  }

  async open(row: InboxRow): Promise<void> {
    this.deps.set({ focus: { taskId: row.taskId, ...row.target } });
    if (row.docId || row.autopilotId || row.agentId || row.kind === "project_owner_joined") await this.quietly(async (w) => (await this.deps.client.inboxRow(w, row.taskId, "read"), {}));
    else await this.readTask(row.taskId);
    await this.load();
  }

  /** Quiet on failure, as with everything here that only decorates. */
  private async quietly(work: (w: string) => Promise<Partial<InboxState>>): Promise<void> {
    const w = this.w;
    if (w === undefined) return;
    try {
      const patch = await work(w);
      if (w === this.w) this.deps.set(patch);
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) this.deps.signedOut();
    }
  }

  /** Opening a task reads it and its row. */
  readTask(taskId: string): Promise<void> {
    return this.quietly(async (w) => {
      await this.deps.client.readTask(w, taskId);
      const marks = new Set(this.deps.get().marks);
      marks.delete(taskId);
      return { marks };
    });
  }

  /** One read at a time: a batch says this once for every task. */
  async loadMarks(): Promise<void> {
    if (this.marking) {
      this.markAgain = true;
      return;
    }
    this.marking = true;
    try {
      do {
        this.markAgain = false;
        await this.quietly(async (w) => ({ marks: new Set(await this.deps.client.unreadTasks(w)) }));
      } while (this.markAgain);
    } finally {
      this.marking = false;
    }
  }

  /** The other workspaces tell this page nothing, so they are asked. */
  async loadSummary(): Promise<void> {
    try {
      const workspaces = await this.deps.client.inboxSummary();
      this.deps.set({ elsewhere: new Map(workspaces.map((one) => [one.id, one.unread])) });
      const here = workspaces.find((one) => one.id === this.w);
      const rows = this.deps.get().inbox;
      if (here !== undefined && rows !== null && here.unread !== rows.filter((row) => row.unread).length) await this.load();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) this.deps.signedOut();
    }
  }

  loadFollowers(taskId: string): Promise<void> {
    return this.quietly(async (w) => {
      const list = await this.deps.client.subscribers(w, taskId);
      return { followers: new Map(this.deps.get().followers).set(taskId, list) };
    });
  }

  /** `userId` adds or takes off somebody else; without it, the person themselves. */
  async subscription(taskId: string, what: Subscribing, userId?: string): Promise<boolean> {
    const w = this.w;
    if (w === undefined) return false;
    let done = false;
    try {
      await this.deps.client.changeSubscription(w, taskId, what, userId);
      done = true;
    } catch (cause) {
      this.deps.refused(cause);
    }
    await this.loadFollowers(taskId);
    return done;
  }

  async loadPreferences(): Promise<void> {
    const w = this.w;
    if (w === undefined) return;
    this.deps.set({ preferencesFailed: false });
    try {
      const held = await this.deps.client.preferences(w);
      if (w === this.w) this.deps.set({ preferences: Object.assign({}, held, ...this.sending) as Preferences });
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) this.deps.signedOut();
      else if (w === this.w) this.deps.set({ preferencesFailed: true });
    }
  }

  /** Shown at once; taken back, and said, where the server refuses it. */
  async prefer(patch: Preferences): Promise<void> {
    const w = this.w;
    const before = this.deps.get().preferences;
    if (w === undefined || before === null) return;
    this.sending.push(patch);
    this.deps.set({ preferences: { ...before, ...patch } });
    const done = (): void => void this.sending.splice(this.sending.indexOf(patch), 1);
    try {
      const held = await this.deps.client.patchPreferences(w, patch);
      done();
      if (w === this.w) this.deps.set({ preferences: Object.assign({}, held, ...this.sending) as Preferences });
    } catch (cause) {
      done();
      const now = this.deps.get().preferences;
      if (w === this.w && now !== null) {
        const back = { ...now };
        for (const key of Object.keys(patch)) {
          if (before[key] === undefined) delete back[key];
          else back[key] = before[key];
        }
        this.deps.set({ preferences: Object.assign(back, ...this.sending) as Preferences });
      }
      this.deps.refused(cause);
    }
  }

  focused(): void {
    this.deps.set({ focus: null });
  }
}
