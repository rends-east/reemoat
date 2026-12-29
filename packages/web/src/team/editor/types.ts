import type { MutableRefObject } from "react";
import type { TaskFrom } from "../docs/MakeTask";
import type { Marked } from "./behaviour";
import type { Passage } from "./textView";

export type { Marked, Passage };

export interface EditorHandle {
  focus(where: "start" | "end"): void;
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
}
