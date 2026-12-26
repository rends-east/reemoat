import { SquareTerminal } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "../../ui/bits";
import { RunLinkContext } from "../../ui/runContext";
import { useApp } from "../context";
import { runHref } from "./aim";
import { mayOpenSession } from "./open";
import { useRunSession } from "./OpenSession";

function RunInSession({ machineId, sessionId, command }: { machineId: string; sessionId: string; command: string }): ReactNode {
  const { state } = useApp();
  if (!mayOpenSession(state.machines, machineId)) return null;
  return (
    <a href={runHref(machineId, sessionId, command)} className="tap press flex h-6 items-center gap-1 rounded-sm px-1.5 text-2xs text-muted hover:bg-surface hover:text-fg">
      <Icon as={SquareTerminal} size={11} />
      Run in the session
    </a>
  );
}

/** An agent's words whose session is known; its runnable blocks lead there. */
export function InSession({ machineId, sessionId, children }: { machineId: string; sessionId: string | null; children: ReactNode }): ReactNode {
  const link = sessionId === null ? null : (command: string): ReactNode => <RunInSession machineId={machineId} sessionId={sessionId} command={command} />;
  return <RunLinkContext.Provider value={link}>{children}</RunLinkContext.Provider>;
}

function RunsLink({ runId, command }: { runId: string; command: string }): ReactNode {
  const at = useRunSession(runId);
  return at === null ? null : <RunInSession {...at} command={command} />;
}

/** A chat's answer names only its run, which is read once there is a block to link from. */
export function InRunsSession({ runId, children }: { runId: string | null; children: ReactNode }): ReactNode {
  const link = runId === null ? null : (command: string): ReactNode => <RunsLink runId={runId} command={command} />;
  return <RunLinkContext.Provider value={link}>{children}</RunLinkContext.Provider>;
}
