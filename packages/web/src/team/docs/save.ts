/** One document being written: autosave, conflicts, lost answers and the draft on the device. No React, so the checks can run it. */
import { ApiError, errorText } from "../../http";
import { merge } from "./merge.js";

export interface DocText {
  title: string;
  content: string;
}

export interface Base extends DocText {
  revision: number;
}

export interface Draft extends DocText {
  base: Base;
  /** Texts of the person's own that found no place, shown beside the editor. */
  copies: DocText[];
  /** Sent with no answer: one of them may be what the server holds now. */
  sent: DocText[];
}

export type SaveState = "saved" | "saving" | "error" | "conflict" | "too_long";

export interface SessionDeps {
  save(patch: { baseRevision: number; title?: string; content?: string }): Promise<Base>;
  read(): Promise<Base>;
  later(run: () => void, ms: number): () => void;
  /** Answers false where the device would not keep it. */
  keep(draft: Draft | null): boolean;
  changed(): void;
  signedOut(): void;
}

export const SAVE_AFTER_MS = 1500;

/** As the server stores it. */
const clean = (text: DocText): DocText => ({ title: text.title.replaceAll("\0", "").trim(), content: text.content.replaceAll("\0", "") });

export const sameText = (a: DocText, b: DocText): boolean => {
  const [left, right] = [clean(a), clean(b)];
  return left.title === right.title && left.content === right.content;
};

const textOf = ({ title, content }: DocText): DocText => ({ title, content });

/** Both sides' changes to one text, or null where one of the two fields cannot hold both. */
function merged(base: DocText, mine: DocText, theirs: DocText): DocText | null {
  // The server trims a title, so a space still being typed is no change against somebody's new one.
  const title = theirs.title === base.title ? mine.title : merge(base.title, mine.title.trim(), theirs.title);
  const content = merge(base.content, mine.content, theirs.content);
  return title === null || content === null ? null : { title, content };
}

export class DocSession {
  title: string;
  content: string;
  copies: DocText[] = [];
  /** Deleted, or no longer this person's to see: what was not saved is kept to copy. */
  gone = false;
  problem: string | null = null;
  unkept = false;
  private status: Exclude<SaveState, "conflict"> = "saved";
  private sent: DocText[] = [];
  private flight: Promise<void> | null = null;
  private cancel: (() => void) | null = null;
  private heard = 0;
  private closed = false;
  /** A merged text waits for no pause in the typing. */
  private soon = false;

  private constructor(
    public base: Base,
    private readonly deps: SessionDeps,
  ) {
    this.title = base.title;
    this.content = base.content;
  }

  /** `drafts` is this tab's own first, then those left by tabs that are gone. */
  static create(server: Base, drafts: readonly Draft[], deps: SessionDeps): DocSession {
    const session = new DocSession(server, deps);
    let placed = false;
    for (const draft of drafts) {
      for (const copy of draft.copies) session.aside(copy);
      if (sameText(draft, server) || sameText(draft, draft.base)) continue;
      const untouched = draft.base.revision === server.revision || sameText(draft.base, server) || draft.sent.some((one) => sameText(one, server));
      const both = placed || untouched ? null : merged(draft.base, draft, server);
      if (!placed && (untouched || both !== null)) {
        placed = true;
        session.title = (both ?? draft).title;
        session.content = (both ?? draft).content;
        session.sent = both === null ? [...draft.sent] : [];
        session.soon = both !== null;
      } else session.aside(draft);
    }
    session.persist();
    if (session.dirty) session.schedule();
    return session;
  }

  private aside(text: DocText): void {
    if (!sameText(text, this.base) && !this.copies.some((one) => sameText(one, text))) this.copies.push(textOf(text));
  }

  get dirty(): boolean {
    return !sameText(this, this.base);
  }

  get state(): SaveState {
    return this.copies.length > 0 ? "conflict" : this.status;
  }

  /** Whether closing the page now would leave words that are only here. */
  get unsaved(): boolean {
    return this.dirty || this.flight !== null;
  }

  edit(patch: Partial<DocText>): void {
    this.title = patch.title ?? this.title;
    this.content = patch.content ?? this.content;
    if (this.status === "too_long") {
      this.status = "saved";
      this.problem = null;
    }
    this.persist();
    this.deps.changed();
    if (this.flight === null) this.schedule();
  }

  private schedule(): void {
    this.cancel?.();
    this.cancel = null;
    if (this.closed || this.gone || this.state !== "saved" || !this.dirty) return;
    this.cancel = this.deps.later(() => void this.flush(), this.soon ? 0 : SAVE_AFTER_MS);
    this.soon = false;
  }

  /** Saves now what can be saved; settles when nothing more is on its way. */
  flush(): Promise<void> {
    this.cancel?.();
    this.cancel = null;
    if (this.flight !== null) return this.flight.then(() => this.flush());
    if (this.closed || this.gone || this.state !== "saved") return Promise.resolve();
    if (!this.dirty) {
      this.persist();
      return Promise.resolve();
    }
    this.flight = this.send().finally(() => {
      this.flight = null;
      this.persist();
      this.schedule();
      this.deps.changed();
      if (this.heard > this.base.revision) void this.refresh();
    });
    this.deps.changed();
    return this.flight;
  }

  private async send(): Promise<void> {
    const sending = clean(this);
    const before = clean(this.base);
    this.status = "saving";
    this.problem = null;
    this.sent = [...this.sent, sending].slice(-4);
    this.persist();
    try {
      const saved = await this.deps.save({
        baseRevision: this.base.revision,
        ...(sending.title !== before.title && { title: sending.title }),
        ...(sending.content !== before.content && { content: sending.content }),
      });
      if (this.closed) return;
      // Taken as the server wrote it, or a text it changes on the way in would be sent for ever.
      if (sameText(this, sending)) {
        this.content = saved.content;
        if (clean(this).title !== saved.title) this.title = saved.title;
      }
      this.base = saved;
      this.sent = [];
      this.status = "saved";
    } catch (cause) {
      if (this.closed) return;
      const status = ApiError.isApiError(cause) ? cause.status : 0;
      // A refusal means this one was not written; anything else leaves that unknown.
      if (status >= 400 && status < 500) this.sent = this.sent.filter((one) => one !== sending);
      if (status === 409) return this.conflicted(cause);
      if (status === 404 || status === 403) {
        this.gone = true;
        this.status = "saved";
        return;
      }
      this.status = status === 413 ? "too_long" : "error";
      this.problem = status === 413 ? "The text is too long to save." : errorText(cause);
      if (status === 401) this.deps.signedOut();
    }
  }

  private async conflicted(cause: unknown): Promise<void> {
    const told = ApiError.isApiError(cause) ? (cause.detail as { current?: Base } | null)?.current : undefined;
    let current: Base;
    try {
      current = told ?? (await this.deps.read());
    } catch (failed) {
      this.status = "error";
      this.problem = errorText(failed);
      return;
    }
    if (this.closed) return;
    this.status = "saved";
    // Its own earlier words, written though the answer was lost, or what the editor holds anyway.
    if (this.sent.some((one) => sameText(one, current)) || sameText(this, current)) {
      this.base = current;
      this.sent = [];
      return;
    }
    const mine = textOf(this);
    const both = merged(this.base, mine, current);
    this.base = current;
    this.sent = [];
    this.title = (both ?? current).title;
    this.content = (both ?? current).content;
    if (both === null) this.aside(mine);
    else this.soon = true;
  }

  retry(): Promise<void> {
    if (this.status === "error") {
      this.status = "saved";
      this.problem = null;
    }
    this.deps.changed();
    return this.flush();
  }

  dropCopy(at: number): void {
    this.copies.splice(at, 1);
    this.persist();
    this.schedule();
    this.deps.changed();
  }

  /** The feed says this revision exists. */
  remote(revision: number): void {
    this.heard = Math.max(this.heard, revision);
    if (!this.gone && this.flight === null && !this.dirty && revision > this.base.revision) void this.refresh();
  }

  /** Reads again, and takes the answer only where nothing of the person's is waiting. */
  async refresh(): Promise<void> {
    if (this.gone || this.closed || this.dirty || this.flight !== null) return;
    try {
      const now = await this.deps.read();
      if (this.closed || this.dirty || this.flight !== null || now.revision < this.base.revision) return;
      this.base = now;
      this.heard = 0;
      this.title = now.title;
      this.content = now.content;
      this.persist();
      this.deps.changed();
    } catch (cause) {
      if (ApiError.isApiError(cause) && (cause.status === 404 || cause.status === 403)) this.deleted();
    }
  }

  deleted(): void {
    if (this.closed) return;
    this.gone = true;
    this.cancel?.();
    this.cancel = null;
    this.persist();
    this.deps.changed();
  }

  private persist(): void {
    if (this.closed) return;
    const nothing = !this.dirty && this.flight === null && this.copies.length === 0;
    this.unkept = !this.deps.keep(nothing ? null : { base: this.base, ...textOf(this), copies: this.copies, sent: this.sent });
  }

  /** Stops saving and writing to the device; the draft stays as it is. */
  close(): void {
    this.closed = true;
    this.cancel?.();
    this.cancel = null;
  }
}
