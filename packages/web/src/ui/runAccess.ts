import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { MachineId, SessionRef } from "../ids";
import { store } from "../store";
import type { StoredEvent } from "../wire";
import { useRunAccessOver } from "./runAccessCore";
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
  const daemonFor = useCallback(() => store.daemonFor(machineId), [machineId]);
  return useRunAccessOver({ machineId, sessionId, daemonFor, available, events, admin, terminal, onOpenTerminal });
}
