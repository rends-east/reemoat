import { FormGroup, FormRow, type DropdownItem } from "@reemoat/ui";
import type { ReactNode } from "react";
import { AgentAvatar } from "../agents/Avatar";
import { type Seat, startBar } from "../agents/model";
import { PersonAvatar } from "../parts";
import type { Agent, Member } from "../types";
import type { Routing } from "./types";
import { ROUTING_NAME, ROUTING_WORDS } from "./words";

export const personName = (one: Member | undefined): string => one?.name || one?.email || "Somebody";

export function agentChoices(agents: readonly Agent[], at?: Seat): DropdownItem<string>[] {
  return agents
    .filter((one) => one.archived !== true)
    .sort((a, b) => Number(startBar(a) !== null) - Number(startBar(b) !== null) || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))
    .map((one) => ({
      value: one.id,
      label: one.name,
      disabled: startBar(one) !== null,
      description: startBar(one, at) ?? (one.online ? null : "Offline"),
      adornment: <AgentAvatar agent={one} size={20} />,
    }));
}

export function memberChoices(spare: { agents: readonly Agent[]; people: readonly Member[] }, at?: Seat): DropdownItem<string>[] {
  return [
    ...agentChoices(spare.agents, at).map((one) => ({ ...one, value: `agent:${one.value}`, group: "Agents" })),
    ...spare.people.map((one) => ({ value: `person:${one.userId}`, label: personName(one), group: "People", adornment: <PersonAvatar name={personName(one)} size={20} /> })),
  ];
}

export function RoutingChoice({ value, onChange }: { value: Routing; onChange?: (next: Routing) => void }): ReactNode {
  return (
    <FormGroup title="How work goes round">
      {(["leader", "direct"] as const).map((one) => {
        return <FormRow key={one} kind="choose" marker={false} chosen={value === one} label={ROUTING_NAME[one]} note={ROUTING_WORDS[one]} {...(onChange !== undefined && { onPress: () => value !== one && onChange(one) })} />;
      })}
    </FormGroup>
  );
}
