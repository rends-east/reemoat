import { UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { Dropdown, Icon, type DropdownItem } from "../../ui/bits";
import { useApp } from "../context";
import { AgentAvatar } from "../parts";
import type { Agent, Task } from "../types";

const NONE = "";
const NEW = "new";

export function agentItems(agents: readonly Agent[], canCreate = true): DropdownItem<string>[] {
  return [
    { value: NONE, label: "Unassigned", adornment: <Icon as={UserRound} size={16} className="text-muted" /> },
    ...agents.map((agent) => ({
      value: agent.id,
      label: agent.name,
      description: agent.online ? null : "Offline: the run waits for its machine",
      adornment: <AgentAvatar agent={agent} size={20} />,
    })),
    ...(canCreate ? [{ value: NEW, label: "New agent…" }] : []),
  ];
}

export function AssigneeLabel({ agent }: { agent: Agent | undefined }): ReactNode {
  if (agent === undefined) {
    return (
      <span className="flex min-w-0 items-center gap-2 text-muted">
        <Icon as={UserRound} size={16} />
        <span className="truncate">Unassigned</span>
      </span>
    );
  }
  return (
    <span className="flex min-w-0 items-center gap-2">
      <AgentAvatar agent={agent} size={20} />
      <span className="truncate">{agent.name}</span>
    </span>
  );
}

/** Giving a task to an agent may start a run, which `ui.change` asks about first. */
export function useAssign(): (task: Task, agentId: string) => void {
  const { ui } = useApp();
  return (task, agentId) => {
    if (agentId === NEW) ui.newAgent();
    else if (agentId !== (task.agentId ?? NONE)) ui.change(task, { agentId: agentId === NONE ? null : agentId });
  };
}

export function AssigneeField({ task, onPick, id, labelledBy }: { task: Task; onPick: (agentId: string) => void; id?: string; labelledBy?: string }): ReactNode {
  const { state } = useApp();
  return (
    <Dropdown
      items={agentItems(state.agents)}
      value={task.agentId ?? NONE}
      onChange={onPick}
      id={id}
      labelledBy={labelledBy}
      trigger={<AssigneeLabel agent={state.agents.find((agent) => agent.id === task.agentId)} />}
    />
  );
}
