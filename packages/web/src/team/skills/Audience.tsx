import { useState, type ReactNode } from "react";
import { FormGroup, FormRow, SearchInput, Stack } from "@reemoat/ui";
import { useApp } from "../context";
import type { Visibility } from "./types";

export interface Seen {
  visibility: Visibility;
  people: string[];
}

export const seenBody = (seen: Seen): { visibility: Visibility; people?: string[] } =>
  seen.visibility === "members" ? { visibility: "members", people: seen.people } : { visibility: "workspace" };

export function Audience({ title, value, creator, onChange }: { title?: string; value: Seen; creator: string | undefined; onChange: (next: Seen) => void }): ReactNode {
  const { state } = useApp();
  const people = state.members.filter((one) => one.role !== "guest" && one.userId !== creator);
  const [query, setQuery] = useState("");
  const shown = people.filter((one) => (one.name || one.email || "Somebody").toLowerCase().includes(query.trim().toLowerCase()));
  const choice = (visibility: Visibility, words: string): ReactNode => (
    <FormRow kind="choose" chosen={value.visibility === visibility} label={words} onPress={() => onChange({ ...value, visibility })} />
  );
  return (
    <Stack gap="s">
      <FormGroup {...(title !== undefined && { title })}>
        {choice("workspace", "Everybody in the workspace")}
        {choice("members", "Only picked people (its creator and admins always do)")}
      </FormGroup>
      {value.visibility === "members" && people.length > 0 && <SearchInput label="Search people" placeholder="Search" value={query} onChange={setQuery} />}
      {value.visibility === "members" && (
        <FormGroup title="People who see it">
          {shown.map((one) => (
            <FormRow
              key={one.userId}
              kind="check"
              marker={false}
              label={one.name || one.email || "Somebody"}
              checked={value.people.includes(one.userId)}
              onChange={(on) => onChange({ ...value, people: on ? [...value.people, one.userId] : value.people.filter((id) => id !== one.userId) })}
            />
          ))}
          {shown.length === 0 && <FormRow label={people.length === 0 ? "There is nobody else to pick." : "No match"} />}
        </FormGroup>
      )}
    </Stack>
  );
}
