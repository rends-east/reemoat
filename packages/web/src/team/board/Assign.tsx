import { UserRound, UsersRound } from "lucide-react";
import { peopleOf } from "@reemoat/protocol";
import { Faces } from "@reemoat/ui";
import type { ReactNode } from "react";
import { Dropdown, Icon, type DropdownItem } from "../../ui/bits";
import { useApp } from "../context";
import { mayStart, startBar } from "../agents/model";
import { AgentAvatar, PersonAvatar } from "../parts";
import type { Squad } from "../squads/types";
import { SquadFace } from "../squads/Face";
import { squadOfValue, squadValue } from "../squads/words";
import type { Agent, Member, Task } from "../types";
import { personWords } from "../properties/model";

const NONE = "";
const NEW = "new";
const PERSON = "person:";

export const assigneeOf = (task: Task): string => {
  if (task.squadId != null) return squadValue(task.squadId);
  const people = peopleOf(task);
  return people.length === 0 ? (task.agentId ?? NONE) : people.map((id) => `${PERSON}${id}`).join("+");
};

export const isPersonValue = (value: string): boolean => value.startsWith(PERSON);

export const tickedPeople = (ids: readonly string[]): string[] => ids.map((id) => `${PERSON}${id}`);

export const toggledPeople = (ids: readonly string[], value: string): string[] => {
  const id = value.slice(PERSON.length);
  return ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id];
};

export const pickPatch = (task: Task, value: string): ReturnType<typeof assigneePatch> | { personIds: string[] } => (isPersonValue(value) ? { personIds: toggledPeople(peopleOf(task), value) } : assigneePatch(value));

export const assigneeTicks = (ids: readonly string[]): { ticked: string[]; tickable: (value: string) => boolean } => ({ ticked: tickedPeople(ids), tickable: isPersonValue });

export function PeopleFaces({ ids, size = 20, words = false }: { ids: readonly string[]; size?: 16 | 20 | 24; words?: boolean }): ReactNode {
  const { state } = useApp();
  if (ids.length === 0) return null;
  const named = ids.map((id) => ({ id, name: personWords(state.members, id) }));
  if (named.length > 1) return <Faces size={size} words={words} faces={named.map((one) => ({ key: one.id, name: one.name, face: <PersonAvatar id={one.id} name={one.name} size={size} /> }))} />;
  const [one] = named;
  return words ? (
    <span className="flex min-w-0 items-center gap-1">
      <PersonAvatar id={one!.id} name={one!.name} size={size} />
      <span className="truncate">{one!.name}</span>
    </span>
  ) : (
    <PersonAvatar id={one!.id} name={one!.name} size={size} />
  );
}

export function assigneePatch(value: string): { agentId: string | null } | { personId: string | null } | { squadId: string } | { agentId: null; personId: null } {
  if (value === NONE) return { agentId: null, personId: null };
  const squad = squadOfValue(value);
  if (squad !== null) return { squadId: squad };
  return value.startsWith(PERSON) ? { personId: value.slice(PERSON.length) } : { agentId: value };
}

export function assigneeItems(agents: readonly Agent[], members: readonly Member[], canCreate: boolean, starting: boolean, squads: readonly Squad[] = []): DropdownItem<string>[] {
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

export function runnerItems(agents: readonly Agent[], squads: readonly Squad[]): DropdownItem<string>[] {
  const [none, ...rest] = agentItems(agents, false);
  return squads.length === 0 ? [none!, ...rest] : [none!, ...squadItems(squads, agents), ...rest.map((one) => ({ ...one, group: "Agents" }))];
}

export function SquadMark({ size = 16 }: { size?: number }): ReactNode {
  return <Icon as={UsersRound} size={size} className="shrink-0 text-muted" />;
}

export function agentItems(agents: readonly Agent[], canCreate: boolean, starting = true): DropdownItem<string>[] {
  return [
    { value: NONE, label: "Unassigned", adornment: <Icon as={UserRound} size={16} className="text-muted" /> },
    ...agents
      .filter((agent) => agent.archived !== true)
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

export function AssigneeLabel({ agent, people = [], squad, chip = false }: { agent: Agent | undefined; people?: readonly string[]; squad?: Squad; chip?: boolean }): ReactNode {
  const gap = chip ? "gap-1" : "gap-2";
  const face = chip ? 16 : 20;
  if (squad !== undefined) {
    return (
      <span className={`flex min-w-0 items-center ${gap}`} title={`${squad.name}, led by ${agent?.name ?? "an agent"}`}>
        <SquadFace squad={squad} size={16} />
        <span className="truncate">
          {squad.name}
          <span className="text-muted"> · {agent?.name ?? "an agent"}</span>
        </span>
      </span>
    );
  }
  if (people.length > 0) return <PeopleFaces ids={people} size={face} words />;
  if (agent === undefined) {
    return (
      <span className={`flex min-w-0 items-center ${gap} text-muted`}>
        <Icon as={UserRound} size={chip ? 12 : 16} />
        <span className="truncate">Unassigned</span>
      </span>
    );
  }
  return (
    <span className={`flex min-w-0 items-center ${gap}`}>
      <AgentAvatar agent={agent} size={face} />
      <span className="truncate">{agent.name}</span>
    </span>
  );
}

export function useAssign(): (task: Task, agentId: string) => void {
  const { ui } = useApp();
  return (task, value) => {
    if (value === NEW) ui.newAgent();
    else if (isPersonValue(value) || value !== assigneeOf(task)) ui.change(task, pickPatch(task, value));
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
      trigger={<AssigneeLabel agent={state.agents.find((agent) => agent.id === task.agentId)} people={peopleOf(task)} squad={state.squads.find((one) => one.id === task.squadId)} />}
    />
  );
}

export function personName(members: readonly Member[], id: string | null): string | null {
  return id === null ? null : personWords(members, id);
}
