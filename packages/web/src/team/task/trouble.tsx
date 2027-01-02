import { Button, Inline, Text } from "@reemoat/ui";
import { type ReactNode } from "react";
import { useApp } from "../context";
import { useNow } from "../hooks";
import { mayStart } from "../agents/model";
import { rightsOf } from "../roles";
import { troubleOf, type Trouble } from "../reasons";
import type { Agent, Run } from "../types";

export function useTrouble(): (run: Pick<Run, "status" | "agentId" | "machineId">) => Trouble | null {
  const { state } = useApp();
  const now = useNow(state.agents.some((one) => one.online === false));
  return (run) => troubleOf(run, state.agents.find((one) => one.id === run.agentId), machineName(state.machines, run.machineId), now);
}

export const machineName = (machines: readonly { id: string; name: string }[], id: string): string => machines.find((one) => one.id === id)?.name ?? "its machine";

export function TryNow({ agent }: { agent: Agent | undefined }): ReactNode {
  const { store, state } = useApp();
  if (agent?.held == null || !mayStart(agent) || !rightsOf(state.workspace?.role).write) return null;
  return (
    <Button size="sm" kind="quiet" flush="start" onClick={() => void store.act(async (w) => store.agentSaid(await store.client.agent.release(w, agent.id)))}>
      Try now
    </Button>
  );
}

export function TroubleLine({ trouble, agent, onStop }: { trouble: Trouble; agent: Agent | undefined; onStop?: () => void }): ReactNode {
  return (
    <Inline gap="s" align="center" wrap>
      <span role="status">
        <Text role="small" tone="muted">{trouble.then === null ? trouble.words : `${trouble.words}. ${trouble.then}`}</Text>
      </span>
      {trouble.kind === "held" && <TryNow agent={agent} />}
      {onStop !== undefined && <Button size="sm" kind="quiet" flush="start" onClick={onStop}>Stop</Button>}
    </Inline>
  );
}
