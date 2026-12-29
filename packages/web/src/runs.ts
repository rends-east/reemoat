import { commandRefusal, type CommandRefusal } from "@reemoat/protocol";
import { resolveLanguage } from "./ui/fenceLanguage";
import type { RunView, StoredEvent } from "./wire";

// What decides whether a code block may run and how its run is drawn, pure so webcheck can hold it (Q3.757, Q1.664).

/** One sentence per refusal, on the disabled ▷; the daemon refuses the same characters on its side (Q1.664). */
export const REFUSAL_SENTENCES: Record<CommandRefusal, string> = {
  empty: "There is nothing to run in this block.",
  too_long: "This command is too long to run from here.",
  control: "This command holds a control character the block cannot show, so it is not run.",
  bidi: "This command holds a character that reorders text, so what runs could differ from what you read.",
  invisible: "This command holds an invisible character, so what runs could differ from what you read.",
  gap: "This command has a very long run of blank space in a line, so it is not run.",
};

export type Runnable =
  | { kind: "hidden" }
  | { kind: "refused"; reason: CommandRefusal; sentence: string }
  | { kind: "ready" };

const HIDDEN: Runnable = { kind: "hidden" };

/** Only a finished agent message's shell fence, for somebody who administers the machine, while the machine runs commands. */
export function runnable(block: {
  language: string | null;
  role: "agent" | "user" | null;
  finished: boolean;
  admin: boolean;
  available: boolean;
  text: string;
}): Runnable {
  if (block.role !== "agent" || !block.finished || !block.admin || !block.available) return HIDDEN;
  if (block.language === null || resolveLanguage(block.language) !== "bash") return HIDDEN;
  const reason = commandRefusal(block.text);
  return reason === null ? { kind: "ready" } : { kind: "refused", reason, sentence: REFUSAL_SENTENCES[reason] };
}

/** The attach socket's path and query, the same over the relay and over loopback (where `token` is added). */
export function runAttachPath(runId: string, since: number): string {
  return `/runs/${encodeURIComponent(runId)}/attach?since=${String(Math.max(0, Math.floor(since)))}`;
}

export interface RunEnd {
  code: number | null;
  signal: string | null;
}

/** A run as this client knows it: from the log, and from the daemon's answer before its event has arrived. */
export interface RunRecord {
  runId: string;
  command: string;
  fromSeq: number;
  /** Where its `command_run` sits in the log; a run only the daemon's answer told of sorts after every logged one. */
  seq: number;
  exit: (RunEnd & { tail: string | null }) | null;
}

/** Every run the log holds, by id, its exit joined on. */
export function runRecords(events: readonly StoredEvent[]): Map<string, RunRecord> {
  const records = new Map<string, RunRecord>();
  for (const stored of events) {
    const event = stored.event;
    if (event.type === "command_run") {
      const held = records.get(event.runId);
      records.set(event.runId, {
        runId: event.runId,
        command: event.command,
        fromSeq: event.fromSeq,
        seq: stored.seq,
        exit: held?.exit ?? null,
      });
    } else if (event.type === "command_exit") {
      const held = records.get(event.runId);
      if (held !== undefined) held.exit = { code: event.code, signal: event.signal, tail: event.tail };
    }
  }
  return records;
}

/** Runs the daemon answered for that the log does not hold yet, merged under the log's own, which win. */
export function withViews(records: ReadonlyMap<string, RunRecord>, views: Iterable<RunView>): Map<string, RunRecord> {
  const merged = new Map(records);
  for (const view of views) {
    const logged = merged.get(view.runId);
    if (logged !== undefined) {
      if (logged.exit === null && view.exit !== null) {
        merged.set(view.runId, { ...logged, exit: { code: view.exit.code, signal: view.exit.signal, tail: null } });
      }
      continue;
    }
    merged.set(view.runId, {
      runId: view.runId,
      command: view.command,
      fromSeq: view.fromSeq,
      seq: Number.MAX_SAFE_INTEGER,
      exit: view.exit === null ? null : { code: view.exit.code, signal: view.exit.signal, tail: null },
    });
  }
  return merged;
}

/** The card under a block shows the newest run of exactly that text from exactly that message. */
export function latestRun(records: Iterable<RunRecord>, fromSeq: number, command: string): RunRecord | null {
  let newest: RunRecord | null = null;
  for (const record of records) {
    if (record.fromSeq !== fromSeq || record.command !== command) continue;
    if (newest === null || record.seq >= newest.seq) newest = record;
  }
  return newest;
}

export type RunPhase = "live" | "ended" | "interrupted";

/**
 * `live` holds the ids the daemon says are still running, or null before it has been asked: then an unended run is
 * drawn as running, and its attach finds out. A logged start with no exit and no live run is a daemon that went away.
 */
export function runPhase(record: RunRecord, live: ReadonlySet<string> | null): RunPhase {
  if (record.exit !== null) return "ended";
  if (live === null || live.has(record.runId)) return "live";
  return "interrupted";
}

/** How an exit reads on the card: a code, else the signal that ended it. */
export function exitSays(end: RunEnd): string {
  if (end.code !== null) return `exit ${String(end.code)}`;
  if (end.signal !== null) return `ended by ${end.signal}`;
  return "ended";
}

export function exitFailed(end: RunEnd): boolean {
  return end.code !== 0;
}

export type RunFrame =
  | { t: "hello"; run: RunView; start: number }
  | { t: "out"; at: number; data: string }
  | { t: "exit"; code: number | null; signal: string | null };

/** A daemon → app frame, or null for anything this client does not know; an unknown frame is never fatal. */
export function readRunFrame(data: unknown): RunFrame | null {
  if (typeof data !== "string") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const frame = parsed as Record<string, unknown>;
  switch (frame["t"]) {
    case "hello": {
      const run = frame["run"];
      const start = frame["start"];
      if (typeof run !== "object" || run === null || typeof start !== "number") return null;
      return { t: "hello", run: run as RunView, start };
    }
    case "out": {
      const at = frame["at"];
      const body = frame["data"];
      if (typeof at !== "number" || !Number.isFinite(at) || typeof body !== "string") return null;
      return { t: "out", at, data: body };
    }
    case "exit": {
      const code = frame["code"];
      const signal = frame["signal"];
      return {
        t: "exit",
        code: typeof code === "number" ? code : null,
        signal: typeof signal === "string" ? signal : null,
      };
    }
    default:
      return null;
  }
}

/** Bytes from `at`, cut to what follows `held`: an overlap (a rotation's replay) is dropped, a hole is reported as `lost`. */
export function freshBytes(held: number, at: number, bytes: Uint8Array): { bytes: Uint8Array; lost: number; end: number } {
  const end = at + bytes.length;
  if (end <= held) return { bytes: bytes.subarray(0, 0), lost: 0, end: held };
  if (at >= held) return { bytes, lost: at - held, end };
  return { bytes: bytes.subarray(held - at), lost: 0, end };
}
