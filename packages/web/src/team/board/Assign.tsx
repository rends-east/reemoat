import { Play, UserRound } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, Dropdown, Icon, type DropdownItem } from "../../ui/bits";
import { useApp } from "../context";
import { AgentAvatar, Modal } from "../parts";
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

/** Giving a task to an agent starts a run, so it is asked first. */
export function useAssign(): { assign: (task: Task, agentId: string) => void; dialog: ReactNode } {
  const { store, ui, state } = useApp();
  const [asking, setAsking] = useState<{ task: Task; agentId: string } | null>(null);
  const agent = state.agents.find((one) => one.id === asking?.agentId);
  const assign = (task: Task, agentId: string): void => {
    if (agentId === NEW) ui.newAgent();
    else if (agentId === NONE) void store.patchTask(task.id, { agentId: null });
    else if (agentId !== task.agentId) setAsking({ task, agentId });
  };
  const dialog =
    asking === null ? null : (
      <Modal
        title="Start a run?"
        onClose={() => setAsking(null)}
        footer={
          <>
            <Button onClick={() => setAsking(null)}>Cancel</Button>
            <Button
              tone="primary"
              onClick={() => {
                setAsking(null);
                void store.patchTask(asking.task.id, { agentId: asking.agentId });
              }}
            >
              <Icon as={Play} size={14} />
              Assign and start
            </Button>
          </>
        }
      >
        <p className="text-sm">
          {agent?.name} will start working on <strong>{asking.task.title}</strong>.
        </p>
        {agent?.online === false && <p className="mt-2 text-sm text-muted">Its machine is offline, so the run waits in the queue.</p>}
      </Modal>
    );
  return { assign, dialog };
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
