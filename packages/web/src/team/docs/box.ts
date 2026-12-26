/** The documents of the open workspace, and the ones being written, which outlive their page. No React. */
import { ApiError, errorText } from "../../http";
import type { FeedEvent } from "../types";
import type { DocsApi } from "./api";
import { DocSession, type Base } from "./save";
import { DOC_KEYS, drafts, forget, keep, keys, waiting, type Storing } from "./shelf";
import type { Doc, DocComment, DocFolder, DocRun, FullDoc } from "./types";

export interface DocsState {
  folders: DocFolder[];
  docs: Doc[];
  loaded: boolean;
  failed: boolean;
  comments: ReadonlyMap<string, DocComment[]>;
  runs: ReadonlyMap<string, DocRun[]>;
}

export interface DocsDeps {
  api: DocsApi;
  user(): string | null;
  /** Null where there are no documents for this person. */
  workspace(): string | null;
  refused(text: string): void;
  signedOut(): void;
  storage: Storing | null;
  /** This tab's name, and those of the others that are open. */
  tab(): Promise<string>;
  alive(): Promise<ReadonlySet<string>>;
  later(run: () => void, ms: number): () => void;
}

export type Opened = DocSession | "missing" | { failed: string };

const EMPTY: DocsState = { folders: [], docs: [], loaded: false, failed: false, comments: new Map(), runs: new Map() };

interface Held {
  session: DocSession;
  shown: number;
}

export class DocsBox {
  private state: DocsState = EMPTY;
  private version = 0;
  private readonly listeners = new Set<() => void>();
  private readonly held = new Map<string, Held>();
  private readonly opening = new Map<string, Promise<Opened>>();
  private reading = false;
  private again = false;
  private generation = 0;

  private constructor(private readonly deps: DocsDeps) {}

  static create(deps: DocsDeps): DocsBox {
    return new DocsBox(deps);
  }

  get = (): DocsState => this.state;
  tick = (): number => this.version;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private told(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }

  private set(patch: Partial<DocsState>): void {
    this.state = { ...this.state, ...patch };
    this.told();
  }

  private failedWith(cause: unknown): void {
    if (ApiError.isApiError(cause) && cause.status === 401) this.deps.signedOut();
    else this.deps.refused(errorText(cause));
  }

  async load(): Promise<void> {
    if (this.reading) {
      this.again = true;
      return;
    }
    this.reading = true;
    try {
      do {
        this.again = false;
        const w = this.deps.workspace();
        const generation = this.generation;
        if (w === null) break;
        try {
          const { folders, docs } = await this.deps.api.list(w, "all");
          if (generation !== this.generation) continue;
          this.set({ folders, docs, loaded: true, failed: false });
          // One that left the list was deleted or taken; its own read says which.
          const listed = new Set(docs.map((one) => `${w}/${one.id}`));
          for (const [key, held] of this.held) if (key.startsWith(`${w}/`) && !listed.has(key)) void held.session.refresh();
        } catch (cause) {
          if (ApiError.isApiError(cause) && cause.status === 401) this.deps.signedOut();
          else if (generation === this.generation) this.set({ failed: true, loaded: true });
        }
      } while (this.again);
    } finally {
      this.reading = false;
    }
  }

  /** What an answer says of a document, without waiting for the list. */
  noted(doc: FullDoc): void {
    const { content: _content, ...meta } = doc;
    const docs = this.state.docs.some((one) => one.id === meta.id) ? this.state.docs.map((one) => (one.id === meta.id ? meta : one)) : [...this.state.docs, meta];
    this.set({ docs });
  }

  session(d: string): DocSession | undefined {
    return this.held.get(`${this.deps.workspace()}/${d}`)?.session;
  }

  /** Shows one: the session kept for it, or a new one from the server and whatever the device kept. */
  open(d: string): Promise<Opened> {
    const w = this.deps.workspace();
    const user = this.deps.user();
    if (w === null || user === null) return Promise.resolve("missing");
    const key = `${w}/${d}`;
    const held = this.held.get(key);
    if (held !== undefined) {
      held.shown += 1;
      if (held.session.state === "error") void held.session.retry();
      else void held.session.refresh();
      return Promise.resolve(held.session);
    }
    let opening = this.opening.get(key);
    if (opening === undefined) {
      opening = this.make(w, user, d).finally(() => this.opening.delete(key));
      this.opening.set(key, opening);
    }
    return opening.then((made) => {
      const kept = this.held.get(key);
      if (kept !== undefined) kept.shown += 1;
      return made;
    });
  }

  private async make(w: string, user: string, d: string): Promise<Opened> {
    const { api, storage } = this.deps;
    const generation = this.generation;
    const [tab, alive] = await Promise.all([this.deps.tab(), this.deps.alive()]);
    let server: Base | null = null;
    let cause: unknown = null;
    try {
      const doc = await api.get(w, d);
      this.noted(doc);
      server = doc;
    } catch (failed) {
      cause = failed;
    }
    if (generation !== this.generation) return "missing";
    const found = drafts(storage, user, w, d, tab, alive);
    const status = ApiError.isApiError(cause) ? cause.status : 0;
    if (status === 401) this.deps.signedOut();
    const gone = status === 404 || status === 403;
    const first = found.list[0];
    // With no answer the draft is shown over what it was begun on; with none to show there is nothing to open.
    const base = server ?? first?.base ?? null;
    if (base === null) return gone ? "missing" : { failed: errorText(cause) };
    const session = DocSession.create(base, found.list, {
      save: async (patch) => {
        const doc = await api.patch(w, d, patch);
        if (w === this.deps.workspace()) this.noted(doc);
        return doc;
      },
      read: async () => {
        const doc = await api.get(w, d);
        if (w === this.deps.workspace()) this.noted(doc);
        return doc;
      },
      later: this.deps.later,
      keep: (draft) => keep(storage, user, w, d, tab, draft),
      changed: () => this.told(),
      signedOut: () => this.deps.signedOut(),
    });
    if (!session.unkept) forget(storage, found.left);
    if (gone) session.deleted();
    else if (server === null) void session.flush();
    this.held.set(`${w}/${d}`, { session, shown: 0 });
    return session;
  }

  /** Its page is gone: saved at once, and let go once there is nothing to hold it for. */
  leave(d: string, w = this.deps.workspace()): void {
    const key = `${w}/${d}`;
    const held = this.held.get(key);
    if (held === undefined) return;
    held.shown -= 1;
    const title = held.session.title;
    void held.session.flush().then(() => {
      if (held.shown > 0 || this.held.get(key) !== held) return;
      const { session } = held;
      if (!session.dirty && session.copies.length === 0) {
        session.close();
        this.held.delete(key);
      } else if (!session.gone && session.state !== "saved") this.deps.refused(`“${title || "Untitled"}” is not saved. Open it again to finish.`);
      this.told();
    });
  }

  /** Gives up what was kept of a document that is gone. */
  discard(d: string): void {
    const w = this.deps.workspace();
    const user = this.deps.user();
    this.held.get(`${w}/${d}`)?.session.close();
    this.held.delete(`${w}/${d}`);
    if (w !== null && user !== null) forget(this.deps.storage, keys(this.deps.storage, `${DOC_KEYS}${user}:${w}:${d}:`));
    this.told();
  }

  /** The documents with words that have not reached the server. */
  waiting(): Set<string> {
    const w = this.deps.workspace();
    const user = this.deps.user();
    return w === null || user === null ? new Set() : waiting(this.deps.storage, user, w);
  }

  unsaved(): boolean {
    return [...this.held.values()].some((one) => one.session.unsaved);
  }

  async flush(): Promise<void> {
    await Promise.all([...this.held.values()].map((one) => one.session.flush()));
  }

  async loadTalk(d: string): Promise<void> {
    const w = this.deps.workspace();
    const generation = this.generation;
    if (w === null) return;
    try {
      const [comments, runs] = await Promise.all([this.deps.api.comments(w, d), this.deps.api.runs(w, d)]);
      if (generation === this.generation) this.set({ comments: new Map(this.state.comments).set(d, comments), runs: new Map(this.state.runs).set(d, runs) });
    } catch (cause) {
      if (!ApiError.isApiError(cause) || cause.status !== 404) this.failedWith(cause);
    }
  }

  /** One action of the person's; a refusal is said in words and answers false. */
  async act(work: (w: string) => Promise<unknown>): Promise<boolean> {
    const w = this.deps.workspace();
    if (w === null) return false;
    let done = false;
    try {
      await work(w);
      done = true;
    } catch (cause) {
      this.failedWith(cause);
    }
    await this.load();
    return done;
  }

  heard(event: FeedEvent): void {
    const w = this.deps.workspace();
    if (w === null) return;
    if (event.kind === "doc.changed") {
      void this.load();
      this.held.get(`${w}/${event.data.id}`)?.session.remote(event.data.revision);
    } else if (event.kind === "doc.deleted") {
      this.held.get(`${w}/${event.data.id}`)?.session.deleted();
      this.set({ docs: this.state.docs.filter((one) => one.id !== event.data.id) });
      void this.load();
    } else if (event.kind === "docs.tree") void this.load();
    else if (event.kind === "doc.comments") {
      if (this.state.comments.has(event.data.docId)) void this.loadTalk(event.data.docId);
    } else if (event.kind === "run.changed") {
      const d = (event.data as DocRun).docId;
      if (d !== undefined && d !== null && this.state.runs.has(d)) void this.loadTalk(d);
    }
  }

  /** Another workspace, or the same one read anew: lists go, what is unsaved stays and is sent. */
  reset(): void {
    this.generation += 1;
    this.again = false;
    for (const [key, held] of this.held) {
      void held.session.flush().then(() => {
        if (held.shown > 0 || held.session.dirty || this.held.get(key) !== held) return;
        held.session.close();
        this.held.delete(key);
      });
    }
    this.set(EMPTY);
  }

  /** Signed out without having asked for it: the drafts stay on the device for the same person. */
  drop(): void {
    this.generation += 1;
    for (const held of this.held.values()) held.session.close();
    this.held.clear();
    this.set(EMPTY);
  }

  /** Signed out on purpose: nothing written stays on the device. */
  wipe(): void {
    this.drop();
    forget(this.deps.storage, keys(this.deps.storage, DOC_KEYS));
  }
}
