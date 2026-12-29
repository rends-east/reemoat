/** The door to the editor, which loads with the first page that shows a document. */
import { Skeleton } from "@reemoat/ui";
import { lazy, Suspense, type ReactNode } from "react";
import type { EditorProps } from "./types";

export type { EditorHandle, EditorProps, Marked, Passage } from "./types";

const Loaded = lazy(() => import("./Editor"));

export function TextEditor(props: EditorProps): ReactNode {
  return (
    <Suspense fallback={<Skeleton rows={6} />}>
      <Loaded {...props} />
    </Suspense>
  );
}
