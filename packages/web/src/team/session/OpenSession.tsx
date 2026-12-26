import { SquareTerminal } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "../../ui/bits";
import { useApp } from "../context";
import { href } from "../route";
import { mayOpenSession } from "./open";

export function OpenSession({ machineId, sessionId }: { machineId: string; sessionId: string }): ReactNode {
  const { state } = useApp();
  if (!mayOpenSession(state.machines, machineId)) return null;
  return (
    <a href={href.session(machineId, sessionId)} className="tap inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted hover:bg-raised hover:text-fg">
      <Icon as={SquareTerminal} size={13} />
      Open the session
    </a>
  );
}

/** A chat names its session only on its runs: the current one, else the run behind its latest answer. */
export function useRunSession(runId: string): { machineId: string; sessionId: string } | null {
  const { store, state } = useApp();
  const [at, setAt] = useState<{ machineId: string; sessionId: string } | null>(null);
  const w = state.workspace?.id;
  const run = [...state.runs.values()].flat().find((one) => one.id === runId);
  const known = run?.sessionId ?? null;
  useEffect(() => {
    let live = true;
    setAt(null);
    if (w === undefined) return;
    store.client
      .run(w, runId)
      .then((one) => live && one.sessionId !== null && setAt({ machineId: one.machineId, sessionId: one.sessionId }))
      // No link where the run cannot be read.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [store, w, runId, known]);
  return at;
}

export function OpenChatSession({ runId }: { runId: string }): ReactNode {
  const at = useRunSession(runId);
  return at === null ? null : <OpenSession {...at} />;
}
