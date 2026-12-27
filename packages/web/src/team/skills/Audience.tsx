import type { ReactNode } from "react";
import { Checkbox, FormGroup, FormRow, Stack } from "@reemoat/ui";
import { useApp } from "../context";
import type { Visibility } from "./types";

export interface Seen {
  visibility: Visibility;
  people: string[];
}

export const seenBody = (seen: Seen): { visibility: Visibility; people?: string[] } =>
  seen.visibility === "members" ? { visibility: "members", people: seen.people } : { visibility: "workspace" };

export function Audience({ value, creator, onChange }: { value: Seen; creator: string | undefined; onChange: (next: Seen) => void }): ReactNode {
  const { state } = useApp();
  const people = state.members.filter((one) => one.role !== "guest" && one.userId !== creator);
  const choice = (visibility: Visibility, words: string): ReactNode => (
    <FormRow kind="choose" chosen={value.visibility === visibility} label={words} onPress={() => onChange({ ...value, visibility })} />
  );
  return (
    <Stack gap="s">
      <FormGroup>
        {choice("workspace", "Everybody in the workspace")}
        {choice("members", "Only picked people (its creator and admins always do)")}
      </FormGroup>
      {value.visibility === "members" && (
        <FormGroup title="People who see it">
          {people.map((one) => (
            <FormRow key={one.userId} label={one.name || one.email || "Somebody"}>
              <Checkbox
                hideLabel
                label={one.name || one.email || "Somebody"}
                checked={value.people.includes(one.userId)}
                onChange={(on) => onChange({ ...value, people: on ? [...value.people, one.userId] : value.people.filter((id) => id !== one.userId) })}
              />
            </FormRow>
          ))}
          {people.length === 0 && <FormRow label="There is nobody else to pick." />}
        </FormGroup>
      )}
    </Stack>
  );
}
