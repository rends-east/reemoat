import type { TeamMachineAccess } from "@reemoat/protocol";
import type { AccessChoice } from "../agents/model.js";

export function choiceOf(access: TeamMachineAccess): { choice: AccessChoice; people: string[] } {
  if (access.mode === "everyone") return { choice: "everyone", people: [] };
  if (access.mode === "people" && access.userIds.length > 0) return { choice: "people", people: [...access.userIds] };
  return { choice: "me", people: [] };
}

export function accessBody(choice: AccessChoice, people: readonly string[]): TeamMachineAccess | null {
  if (choice === "me") return { mode: "private", userIds: [] };
  if (choice === "everyone") return { mode: "everyone", userIds: [] };
  return people.length === 0 ? null : { mode: "people", userIds: [...people] };
}

export function widens(before: TeamMachineAccess, after: TeamMachineAccess): boolean {
  if (before.mode === "everyone") return false;
  if (after.mode === "everyone") return true;
  const had = before.mode === "people" ? before.userIds : [];
  return after.userIds.some((one) => !had.includes(one));
}
