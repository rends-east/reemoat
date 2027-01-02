import { createContext } from "react";

export interface ProcessPaneControl {
  open(step: string | null): void;
  may: boolean;
}

export const ProcessPaneContext = createContext<ProcessPaneControl | null>(null);
