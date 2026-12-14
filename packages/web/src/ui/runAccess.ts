import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { MachineId, SessionRef } from "../ids";
import { latestRun, runPhase, runRecords, withViews } from "../runs";
import { store } from "../store";
import type { RunView, StoredEvent } from "../wire";
import type { RunAccess } from "./runContext";

// The conversation's RunContext value, and whether a machine runs commands at all (Q3.757).


// Per machine and asked again after a minute: the switch can move under a conversation left open.
const AVAILABLE_FOR_MS = 60_000;
const availability = new Map<MachineId, { available: boolean; at: number } | "asking">();
let availabilityVersion = 0;
const listeners = new Set<() => void>();

function announce(): void {
  availabilityVersion += 1;
  for (const listener of [...listeners]) listener();
}

function subscribeAvailability(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Called where the switch is turned, so the next block asks again rather than drawing the old answer for a minute. */
export function forgetRunsAvailable(machineId: MachineId): void {
  availability.delete(machineId);
  announce();
}

function useRunsAvailable(machineId: MachineId, admin: boolean): boolean {
  useSyncExternalStore(subscribeAvailability, () => availabilityVersion);
  const held = availability.get(machineId);
  useEffect(() => {
    if (!admin) return;
    if (held === "asking" || (held !== undefined && Date.now() - held.at < AVAILABLE_FOR_MS)) return;
    const daemon = store.daemonFor(machineId);
    if (daemon === undefined) return;
    availability.set(machineId, "asking");
    void daemon.runsAvailable().then(
      (answer) => {
        availability.set(machineId, { available: answer.available, at: Date.now() });
        announce();
      },
      () => {
        // A refusal or a dead link offers nothing; asked again after the same minute.
        availability.set(machineId, { available: false, at: Date.now() });
        announce();
      },
    );
  }, [machineId, admin, held]);
  return admin && held !== undefined && held !== "asking" && held.available;
}

const NO_VIEWS: ReadonlyMap<string, RunView> = new Map();

export function useRunAccess({
  sessionRef,
  events,
  admin,
  terminal,
  onOpenTerminal,
}: {
  sessionRef: SessionRef;
  events: readonly StoredEvent[];
  admin: boolean;
  terminal: string | null;
  onOpenTerminal: (runId: string) => void;
}): RunAccess {
  const { machineId, sessionId } = sessionRef;
  const available = useRunsAvailable(machineId, admin);
  // What the daemon answered of this session's runs: a start's own answer, a stop's, and the listing.
  const [views, setViews] = useState<ReadonlyMap<string, RunView>>(NO_VIEWS);
  // Whether the listing has been read for this session: until then an unended run is drawn as running.
  const [listed, setListed] = useState(false);
  useEffect(() => {
    setViews(NO_VIEWS);
    setListed(false);
  }, [machineId, sessionId]);

  // Keyed on the run events alone: `events` is new on every token, and this value feeds every code block's context.
  const runEvents = events.filter((stored) => stored.event.type === "command_run" || stored.event.type === "command_exit");
  const runKey = runEvents.map((stored) => stored.seq).join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  const logged = useMemo(() => runRecords(runEvents), [runKey]);
  const records = useMemo(() => withViews(logged, views.values()), [logged, views]);
  const adopt = useCallback((answered: readonly RunView[]) => {
    setViews((held) => {
      const next = new Map(held);
      for (const view of answered) next.set(view.runId, view);
      return next;
    });
  }, []);

  // Asked only for a logged start with no exit that this client did not start: the one thing the log alone cannot say.
  const unended = [...logged.values()].filter((record) => record.exit === null && !views.has(record.runId));
  const unendedKey = unended.map((record) => record.runId).join(",");
  useEffect(() => {
    if (!admin || unendedKey === "") return;
    const daemon = store.daemonFor(machineId);
    if (daemon === undefined) return;
    let cancelled = false;
    void daemon.listRuns(sessionId).then(
      (answer) => {
        if (cancelled) return;
        adopt(answer.runs);
        setListed(true);
      },
      () => {
        // Unanswered: those runs stay drawn as running, and their attach finds out.
      },
    );
    return () => {
      cancelled = true;
    };
  }, [admin, machineId, sessionId, unendedKey, adopt]);

  const live = useMemo(() => {
    if (!listed) return null;
    const ids = new Set<string>();
    for (const view of views.values()) if (view.exit === null) ids.add(view.runId);
    return ids;
  }, [listed, views]);

  return useMemo<RunAccess>(
    () => ({
      admin,
      available,
      latest: (fromSeq, command) => latestRun(records.values(), fromSeq, command),
      record: (runId) => records.get(runId) ?? null,
      phase: (record) => {
        const view = views.get(record.runId);
        if (record.exit === null && view !== undefined) return view.exit === null ? "live" : "ended";
        return runPhase(record, live);
      },
      start: async (fromSeq, command) => {
        const daemon = store.daemonFor(machineId);
        if (daemon === undefined) throw new Error("This machine is not reachable right now.");
        const answer = await daemon.startRun(sessionId, { command, fromSeq });
        adopt([answer.run]);
        // A terminal open on this block's previous run moves to the new one, as the card does.
        const shown = terminal === null ? undefined : records.get(terminal);
        if (shown !== undefined && shown.fromSeq === fromSeq && shown.command === command) onOpenTerminal(answer.run.runId);
      },
      stop: async (runId) => {
        const daemon = store.daemonFor(machineId);
        if (daemon === undefined) throw new Error("This machine is not reachable right now.");
        const answer = await daemon.stopRun(runId);
        adopt([answer.run]);
      },
      attach: (runId, since, sink) => store.daemonFor(machineId)?.attachRun(runId, since, sink) ?? null,
      openTerminal: onOpenTerminal,
      terminal,
    }),
    [admin, available, records, views, live, machineId, sessionId, adopt, onOpenTerminal, terminal],
  );
}
