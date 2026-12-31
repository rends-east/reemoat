import { createContext, type ReactNode } from "react";
import type { RunPhase, RunRecord } from "../runs";
import type { RunAttach, RunSink } from "../runSocket";

export interface MessageRun {
  fromSeq: number;
  finished: boolean;
}

export const MessageContext = createContext<MessageRun | null>(null);

export interface RunAccess {
  admin: boolean;
  available: boolean;
  latest(fromSeq: number, command: string): RunRecord | null;
  record(runId: string): RunRecord | null;
  phase(record: RunRecord): RunPhase;
  start(fromSeq: number, command: string): Promise<void>;
  stop(runId: string): Promise<void>;
  attach(runId: string, since: number, sink: RunSink): RunAttach | null;
  openTerminal(runId: string): void;
  terminal: string | null;
}

export const RunContext = createContext<RunAccess | null>(null);

export const RunLinkContext = createContext<((command: string) => ReactNode) | null>(null);

export interface AppLinks {
  takes(url: string): boolean;
  draw(url: string, children: ReactNode): ReactNode;
}

export const AppLinkContext = createContext<AppLinks | null>(null);
