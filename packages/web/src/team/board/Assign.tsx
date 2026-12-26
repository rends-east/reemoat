import { UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { Dropdown, Icon, type DropdownItem } from "../../ui/bits";
import { useApp } from "../context";
import { mayStart } from "../agents/model";
import { AgentAvatar, PersonAvatar } from "../parts";
import type { Agent, Member, Task } from "../types";

const NONE = "";
const NEW = "new";
const PERSON = "person:";

export const assigneeOf = (task: Task): string => (task.personId === null ? (task.agentId ?? NONE) : `${PERSON}${task.personId}`);

/** What choosing one of `assigneeItems` writes. */
export function assigneePatch(value: string): { agentId: string | null } | { personId: string | null } | { agentId: null; personId: null } {
  if (value === NONE) return { agentId: null, personId: null };
  return value.startsWith(PERSON) ? { personId: value.slice(PERSON.length) } : { agentId: value };
}

export function assigneeItems(agents: readonly Agent[], members: readonly Member[], canCreate = true, starting = true): DropdownItem<string>[] {
  const [none, ...rest] = agentItems(agents, canCreate, starting);
  return [
    none!,
    ...members.map((one) => {
      const name = one.name || one.email || "Somebody";
      return { value: `${PERSON}${one.userId}`, label: name, group: "People", adornment: <PersonAvatar name={name} size={20} /> };
    }),
    ...rest.map((one) => ({ ...one, group: "Agents" })),
  ];
}

/** `starting`: picking one would start it, so those the person may not start are shown as such. */
export function agentItems(agents: readonly Agent[], canCreate = true, starting = true): DropdownItem<string>[] {
  return [
    { value: NONE, label: "Unassigned", adornment: <Icon as={UserRound} size={16} className="text-muted" /> },
    ...agents
      .filter((agent) => agent.archived !== true)
      .map((agent) => {
        const barred = starting && !mayStart(agent);
        return {
          value: agent.id,
          label: agent.name,
          description: barred ? "You may not start it" : agent.online ? null : "Offline: the run waits for its machine",
          disabled: barred,
          adornment: <AgentAvatar agent={agent} size={20} />,
        };
      }),
    ...(canCreate ? [{ value: NEW, label: "New agent…" }] : []),
  ];
}

export function AssigneeLabel({ agent, person }: { agent: Agent | undefined; person?: string | null }): ReactNode {
  if (person != null) {
    return (
      <span className="flex min-w-0 items-center gap-2">
        <PersonAvatar name={person} size={20} />
        <span className="truncate">{person}</span>
      </span>
    );
  }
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
  return (task, value) => {
    if (value === NEW) ui.newAgent();
    else if (value !== assigneeOf(task)) ui.change(task, assigneePatch(value));
  };
}

export function AssigneeField({ task, onPick, id, labelledBy }: { task: Task; onPick: (value: string) => void; id?: string; labelledBy?: string }): ReactNode {
  const { state } = useApp();
  return (
    <Dropdown
      items={assigneeItems(state.agents, state.members)}
      value={assigneeOf(task)}
      onChange={onPick}
      id={id}
      labelledBy={labelledBy}
      trigger={<AssigneeLabel agent={state.agents.find((agent) => agent.id === task.agentId)} person={personName(state.members, task.personId)} />}
    />
  );
}

export function personName(members: readonly Member[], id: string | null): string | null {
  if (id === null) return null;
  const one = members.find((member) => member.userId === id);
  return one?.name || one?.email || "Somebody";
}
