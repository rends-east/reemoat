import { FormGroup, FormRow, Icon, Stack, Text, type DropdownItem } from "@reemoat/ui";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { AgentAvatar } from "../agents/Avatar";
import { startBar } from "../agents/model";
import { PersonAvatar } from "../parts";
import type { Agent, Member } from "../types";
import type { Routing } from "./types";
import { ROUTING_NAME, ROUTING_WORDS } from "./words";

export const personName = (one: Member | undefined): string => one?.name || one?.email || "Somebody";

/** On-line ones first; `leading` bars whoever one may not start. */
export function agentChoices(agents: readonly Agent[], leading = true): DropdownItem<string>[] {
  return agents
    .filter((one) => one.archived !== true)
    .sort((a, b) => Number(startBar(a) !== null) - Number(startBar(b) !== null) || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))
    .map((one) => ({
      value: one.id,
      label: one.name,
      disabled: leading && startBar(one) !== null,
      description: (leading ? startBar(one) : null) ?? (one.online ? null : "Offline"),
      adornment: <AgentAvatar agent={one} size={20} />,
    }));
}

export function memberChoices(spare: { agents: readonly Agent[]; people: readonly Member[] }): DropdownItem<string>[] {
  return [
    ...agentChoices(spare.agents).map((one) => ({ ...one, value: `agent:${one.value}`, group: "Agents" })),
    ...spare.people.map((one) => ({ value: `person:${one.userId}`, label: personName(one), group: "People", adornment: <PersonAvatar name={personName(one)} size={20} /> })),
  ];
}

/** Both ways in sight, each with its sentence; without `onChange` the chosen one is only marked. */
export function RoutingChoice({ value, onChange }: { value: Routing; onChange?: (next: Routing) => void }): ReactNode {
  return (
    <FormGroup title="How work goes round">
      {(["leader", "direct"] as const).map((one) => {
        const words = (
          <Stack gap="2xs">
            <Text>{ROUTING_NAME[one]}</Text>
            <Text role="small" tone="muted">{ROUTING_WORDS[one]}</Text>
          </Stack>
        );
        return onChange === undefined ? (
          <FormRow key={one} marker={false} label={words}>
            {value === one && (
              <>
                <Icon as={Check} size={16} />
                <span className="sr-only">Chosen</span>
              </>
            )}
          </FormRow>
        ) : (
          <FormRow key={one} kind="choose" chosen={value === one} label={words} onPress={() => value !== one && onChange(one)} />
        );
      })}
    </FormGroup>
  );
}
