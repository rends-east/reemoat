import type { ReactNode } from "react";
import { CHECKBOX } from "../../ui/kit/Field";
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
    <label className="flex min-h-9 items-center gap-2 text-sm">
      <input type="radio" name="skill-visibility" className={CHECKBOX} checked={value.visibility === visibility} onChange={() => onChange({ ...value, visibility })} />
      {words}
    </label>
  );
  return (
    <fieldset>
      <legend className="sr-only">Who sees it</legend>
      {choice("workspace", "Everybody in the workspace")}
      {choice("members", "Only picked people (its creator and admins always do)")}
      {value.visibility === "members" && (
        <div role="group" aria-label="People who see it" className="ml-6 max-h-48 overflow-y-auto">
          {people.map((one) => (
            <label key={one.userId} className="flex min-h-9 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className={CHECKBOX}
                checked={value.people.includes(one.userId)}
                onChange={(event) => onChange({ ...value, people: event.target.checked ? [...value.people, one.userId] : value.people.filter((id) => id !== one.userId) })}
              />
              <span className="min-w-0 truncate">{one.name || one.email || "Somebody"}</span>
            </label>
          ))}
          {people.length === 0 && <p className="text-xs text-muted">There is nobody else to pick.</p>}
        </div>
      )}
    </fieldset>
  );
}
