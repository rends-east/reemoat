import { useState, type ReactNode } from "react";
import { FormGroup, FormRow, SearchInput, Stack, Text } from "@reemoat/ui";
import { useApp } from "../context";
import type { Machine } from "../types";
import type { AccessChoice } from "./model";

export const CHOICES: { value: AccessChoice; name: string }[] = [
  { value: "me", name: "Only me" },
  { value: "everyone", name: "Everyone here" },
  { value: "people", name: "People I pick" },
];

export const choicesFor = (machine: Machine | undefined): readonly { value: AccessChoice; name: string }[] =>
  machine?.chosenOnly === true && !machine.mine ? CHOICES.map((one) => (one.value === "everyone" ? { ...one, name: `Everybody who may use ${machine.name}` } : one)) : CHOICES;

export interface Lacking {
  machine: string;
  ids: readonly string[];
}

const START = "People who may start it";

export function AccessPick({
  choice,
  people,
  onChange,
  title,
  names = CHOICES,
  listed = START,
  lacking,
}: {
  choice: AccessChoice;
  people: readonly string[];
  onChange: (choice: AccessChoice, people: string[]) => void;
  title?: string;
  names?: readonly { value: AccessChoice; name: string }[];
  listed?: string;
  lacking?: Lacking;
}): ReactNode {
  return (
    <Stack gap="s">
      <FormGroup {...(title !== undefined && { title })}>
        {names.map((one) => (
          <FormRow key={one.value} kind="choose" chosen={choice === one.value} label={one.name} onPress={() => onChange(one.value, [...people])} />
        ))}
      </FormGroup>
      {choice === "people" && <PeoplePick title={listed} people={people} {...(lacking !== undefined && { lacking })} onChange={(next) => onChange(choice, next)} />}
    </Stack>
  );
}

export function PeoplePick({ people, onChange, invalid = false, title = START, lacking }: { people: readonly string[]; onChange: (people: string[]) => void; invalid?: boolean; title?: string; lacking?: Lacking }): ReactNode {
  const { state } = useApp();
  const listed = state.members.filter((one) => one.role !== "guest" && one.userId !== state.me?.id);
  const [query, setQuery] = useState("");
  const shown = listed.filter((one) => (one.name || one.email || "Somebody").toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div role="group" aria-label={title} aria-invalid={invalid} tabIndex={-1}>
      <Stack gap="xs">
        {listed.length > 0 && <SearchInput label="Search people" placeholder="Search" value={query} onChange={setQuery} />}
        <FormGroup title={title}>
          {shown.map((one) => {
            const name = one.name || one.email || "Somebody";
            return (
              <FormRow
                key={one.userId}
                kind="check"
                marker={false}
                label={
                  lacking?.ids.includes(one.userId) !== true ? (
                    name
                  ) : (
                    <span className="flex flex-col">
                      <Text tone="faint">{name}</Text>
                      <Text role="small" tone="muted">{`${name} may not use ${lacking.machine}`}</Text>
                    </span>
                  )
                }
                checked={people.includes(one.userId)}
                onChange={(on) => onChange(on ? [...people, one.userId] : people.filter((id) => id !== one.userId))}
              />
            );
          })}
          {shown.length === 0 && <FormRow label={<Text tone="muted">{listed.length === 0 ? "There is nobody else to pick." : "No match"}</Text>} />}
        </FormGroup>
        {listed.length > 0 && people.length === 0 && <Text role="small" tone="danger" as="p">Pick at least one person.</Text>}
      </Stack>
    </div>
  );
}
