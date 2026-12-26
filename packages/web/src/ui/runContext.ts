import { createContext, type ReactNode } from "react";
import type { RunPhase, RunRecord } from "../runs";
import type { RunAttach, RunSink } from "../runSocket";

// How a code block reaches its runs (Q3.757): one value per conversation, and one per agent message a block sits in.

/** The agent message a block is drawn in: the seq of its first text event, and whether it can still grow. */
export interface MessageRun {
  fromSeq: number;
  finished: boolean;
}

/** Provided by EventList's agent text row; absent everywhere else, so nothing outside an agent's message offers ▷. */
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
  /** The side terminal, opened only by a press on a card's terminal button. */
  openTerminal(runId: string): void;
  terminal: string | null;
}

/** Provided by SessionView beside FileAccessContext. */
export const RunContext = createContext<RunAccess | null>(null);

/** What stands in for ▷ where a block can only lead to where it runs; absent in the conversation itself. */
export const RunLinkContext = createContext<((command: string) => ReactNode) | null>(null);

/** Links the surrounding app draws itself; absent, every link is an outside one. */
export interface AppLinks {
  takes(url: string): boolean;
  draw(url: string, children: ReactNode): ReactNode;
}

export const AppLinkContext = createContext<AppLinks | null>(null);
