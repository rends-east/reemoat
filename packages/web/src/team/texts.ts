/** Saving a title or a description against the revision it was read at, and the twin of a new task. No React. */
import { ApiError } from "../http";

export interface TextNow {
  title: string;
  description: string;
  textRevision: number;
}

export type TextSaved = { revision: number | undefined } | { conflict: TextNow };

export interface Twin {
  twin: { id: string; key: string; title: string } | null;
}

export function conflictOf(cause: unknown): TextNow | null {
  if (!ApiError.isApiError(cause) || cause.code !== "text_conflict") return null;
  const now = cause.detail as Partial<TextNow> | null | undefined;
  return typeof now?.title === "string" && typeof now.description === "string" && typeof now.textRevision === "number" ? (now as TextNow) : null;
}

export function twinOf(cause: unknown): Twin | null {
  if (!ApiError.isApiError(cause) || cause.code !== "active_duplicate") return null;
  return { twin: (cause.detail as { task?: Twin["twin"] } | null | undefined)?.task ?? null };
}

/** One write of a task's words at a time, so that a page never conflicts with its own earlier save. */
export class TextWrites {
  private readonly last = new Map<string, Promise<unknown>>();
  private readonly own = new Map<string, Map<number, number>>();

  save(id: string, base: number | undefined, write: (textRevision: number | undefined) => Promise<number | undefined>): Promise<TextSaved> {
    const run = async (): Promise<TextSaved> => {
      const made = this.own.get(id) ?? new Map<number, number>();
      this.own.set(id, made);
      let from = base;
      while (from !== undefined && made.has(from)) from = made.get(from);
      try {
        const revision = await write(from);
        if (from !== undefined && revision !== undefined && revision > from) made.set(from, revision);
        return { revision };
      } catch (cause) {
        const conflict = conflictOf(cause);
        if (conflict === null) throw cause;
        return { conflict };
      }
    };
    const next = (this.last.get(id) ?? Promise.resolve()).then(run, run);
    this.last.set(id, next);
    return next;
  }
}
