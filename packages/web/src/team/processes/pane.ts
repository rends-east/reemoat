import { createContext } from "react";

export interface ProcessPaneControl {
  /** Null is the list of steps. */
  open(step: string | null): void;
  /** Whether this person may change what a step of this project does. */
  may: boolean;
}

/** The pane of a project's process, beside its pages; null outside a project. */
export const ProcessPaneContext = createContext<ProcessPaneControl | null>(null);
