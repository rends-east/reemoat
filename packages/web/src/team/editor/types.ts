import type { MutableRefObject } from "react";
import type { TaskFrom } from "../docs/MakeTask";
import type { Marked } from "./behaviour";
import type { Passage } from "./textView";

export type { Marked, Passage };

export interface EditorHandle {
  /** `line` is the end, on a new line where the words end in a blank one. */
  focus(where: "start" | "end" | "line"): void;
  headings(): { pos: number; level: number; text: string; slug: string }[];
  /** Scrolls to the block at a heading's position. */
  show(pos: number): void;
  /** Scrolls to a discussion's words. */
  reveal(id: string): void;
  selection(): Passage | null;
}

export interface EditorProps {
  value: string;
  /** Only for what the person did; without it the text is read. */
  onChange?: (markdown: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  /** The box's name to a screen reader. */
  label?: string;
  autoFocus?: boolean;
  /** With it a heading's menu copies a link. */
  docId?: string;
  passages?: readonly Marked[];
  lit?: string | null;
  /** Which of the passages still have their words in the text. */
  onFound?: (ids: ReadonlySet<string>) => void;
  onHeadings?: (headings: { pos: number; level: number; text: string; slug: string }[]) => void;
  /** A heading's name from the address, scrolled to once. */
  heading?: string;
  onPassage?: (id: string) => void;
  onComment?: (passage: Passage) => void;
  onTask?: (from: TaskFrom) => void;
  handle?: MutableRefObject<EditorHandle | null>;
  /** The small dress of a message box: no handle, table, title or block list, and its files are the holder's. */
  box?: boolean;
  /** A box's words stay and nothing is typed, with the focus kept. */
  held?: boolean;
  /** A key the list and the bar left; true where it was taken. */
  onKeys?: (event: KeyboardEvent) => boolean;
}
