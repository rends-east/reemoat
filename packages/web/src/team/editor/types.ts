import type { MutableRefObject } from "react";
import type { TaskFrom } from "../docs/MakeTask";
import type { Marked } from "./behaviour";
import type { Passage } from "./textView";

export type { Marked, Passage };

export interface EditorHandle {
  focus(where: "start" | "end" | "line" | "below"): void;
  headings(): { pos: number; level: number; text: string; slug: string }[];
  show(pos: number): void;
  reveal(id: string): void;
  selection(): Passage | null;
}

export interface Pictures {
  keep(file: File): Promise<{ id: string; type: string; name: string }>;
  rest(files: File[]): void;
}

export interface EditorProps {
  rich?: boolean;
  pictures?: Pictures;
  caret?: { x: number; y: number } | null;
  value: string;
  onChange?: (markdown: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  label?: string;
  autoFocus?: boolean;
  docId?: string;
  passages?: readonly Marked[];
  lit?: string | null;
  onFound?: (ids: ReadonlySet<string>) => void;
  onHeadings?: (headings: { pos: number; level: number; text: string; slug: string }[]) => void;
  heading?: string;
  onPassage?: (id: string) => void;
  onComment?: (passage: Passage) => void;
  onTask?: (from: TaskFrom) => void;
  handle?: MutableRefObject<EditorHandle | null>;
  box?: boolean;
  held?: boolean;
  onKeys?: (event: KeyboardEvent) => boolean;
  dock?: HTMLElement | null;
}
