import { UserRound, UsersRound } from "lucide-react";
import type { ReactNode } from "react";
import { Dropdown, Icon, type DropdownItem } from "../../ui/bits";
import { useApp } from "../context";
import { mayStart, startBar } from "../agents/model";
import { AgentAvatar, PersonAvatar } from "../parts";
import type { Squad } from "../squads/types";
import { SquadFace } from "../squads/Face";
import { squadOfValue, squadValue } from "../squads/words";
import type { Agent, Member, Task } from "../types";

const NONE = "";
const NEW = "new";
const PERSON = "person:";

export const assigneeOf = (task: Task): string => {
  if (task.squadId != null) return squadValue(task.squadId);
  return task.personId === null ? (task.agentId ?? NONE) : `${PERSON}${task.personId}`;
};

/** What choosing one of `assigneeItems` writes. */
export function assigneePatch(value: string): { agentId: string | null } | { personId: string | null } | { squadId: string } | { agentId: null; personId: null } {
  if (value === NONE) return { agentId: null, personId: null };
  const squad = squadOfValue(value);
  if (squad !== null) return { squadId: squad };
  return value.startsWith(PERSON) ? { personId: value.slice(PERSON.length) } : { agentId: value };
}

export function assigneeItems(agents: readonly Agent[], members: readonly Member[], canCreate = true, starting = true, squads: readonly Squad[] = []): DropdownItem<string>[] {
  const [none, ...rest] = agentItems(agents, canCreate, starting);
  return [
    none!,
    ...members.map((one) => {
      const name = one.name || one.email || "Somebody";
      return { value: `${PERSON}${one.userId}`, label: name, group: "People", adornment: <PersonAvatar name={name} size={20} /> };
    }),
    ...squadItems(squads, agents, starting),
    ...rest.map((one) => ({ ...one, group: "Agents" })),
  ];
}

/** A squad is started through its leader, so it is barred where the leader is. */
export function squadItems(squads: readonly Squad[], agents: readonly Agent[], starting = true): DropdownItem<string>[] {
  return squads.map((squad) => {
    const leader = agents.find((one) => one.id === squad.leaderId);
    const barred = starting && (leader === undefined || leader.archived === true || !mayStart(leader));
    return {
      value: squadValue(squad.id),
      label: squad.name,
      group: "Squads",
      description: barred ? "You may not start its leader" : `Led by ${leader?.name ?? "an agent"}`,
      disabled: barred,
      adornment: <SquadFace squad={squad} size={16} />,
    };
  });
}

/** Where only agents and squads are offered. */
export function runnerItems(agents: readonly Agent[], squads: readonly Squad[], canCreate = false): DropdownItem<string>[] {
  const [none, ...rest] = agentItems(agents, canCreate);
  return squads.length === 0 ? [none!, ...rest] : [none!, ...squadItems(squads, agents), ...rest.map((one) => ({ ...one, group: "Agents" }))];
}

export function SquadMark({ size = 16 }: { size?: number }): ReactNode {
  return <Icon as={UsersRound} size={size} className="shrink-0 text-muted" />;
}

/** `starting`: picking one would start it, so those the person may not start are shown as such. */
export function agentItems(agents: readonly Agent[], canCreate = true, starting = true): DropdownItem<string>[] {
  return [
    { value: NONE, label: "Unassigned", adornment: <Icon as={UserRound} size={16} className="text-muted" /> },
    ...agents
      .filter((agent) => agent.archived !== true)
      // Those that cannot be started stand last.
      .sort((a, b) => Number(startBar(a) !== null) - Number(startBar(b) !== null))
      .map((agent) => {
        const why = agent.whyNot != null || starting ? startBar(agent) : null;
        return {
          value: agent.id,
          label: agent.name,
          description: why ?? (agent.online ? null : "Offline: the run waits for its machine"),
          disabled: starting && why !== null,
          adornment: <AgentAvatar agent={agent} size={20} />,
        };
      }),
    ...(canCreate ? [{ value: NEW, label: "New agent…" }] : []),
  ];
}

export function AssigneeLabel({ agent, person, squad }: { agent: Agent | undefined; person?: string | null; squad?: Squad }): ReactNode {
  if (squad !== undefined) {
    return (
      <span className="flex min-w-0 items-center gap-2" title={`${squad.name}, led by ${agent?.name ?? "an agent"}`}>
        <SquadFace squad={squad} size={16} />
        <span className="truncate">
          {squad.name}
          <span className="text-muted"> · {agent?.name ?? "an agent"}</span>
        </span>
      </span>
    );
  }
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
      items={assigneeItems(state.agents, state.members, true, true, state.squads)}
      value={assigneeOf(task)}
      onChange={onPick}
      id={id}
      labelledBy={labelledBy}
      trigger={<AssigneeLabel agent={state.agents.find((agent) => agent.id === task.agentId)} person={personName(state.members, task.personId)} squad={state.squads.find((one) => one.id === task.squadId)} />}
    />
  );
}

export function personName(members: readonly Member[], id: string | null): string | null {
  if (id === null) return null;
  const one = members.find((member) => member.userId === id);
  return one?.name || one?.email || "Somebody";
}
