export interface NoteChoice {
  on: boolean;
  chat: boolean;
}

export const NOTE_CHOICE_KEY = "reemoat.team.systemNotes";

export function readNoteChoice(text: string | null): NoteChoice {
  try {
    const held = JSON.parse(text ?? "") as Partial<NoteChoice> | null;
    return { on: held?.on !== false, chat: held?.chat !== false };
  } catch {
    return { on: true, chat: true };
  }
}

export type Allowed = "default" | "granted" | "denied" | "none";

export const allowed = (): Allowed => (typeof Notification === "undefined" ? "none" : Notification.permission);

export interface Seen {
  marks: ReadonlyMap<string, number>;
  newest: number;
}

export function seenOf<T>(items: readonly T[], id: (one: T) => string, mark: (one: T) => number): Seen {
  return { marks: new Map(items.map((one) => [id(one), mark(one)])), newest: Math.max(0, ...items.map(mark)) };
}

export const newRows = <T extends { taskId: string; at: number; unread: boolean }>(rows: readonly T[], seen: Seen): T[] =>
  rows.filter((row) => row.unread && row.at > (seen.marks.get(row.taskId) ?? seen.newest));
