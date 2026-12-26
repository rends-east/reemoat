import type { InvitationState } from "../types";

/** Why an invitation or a link cannot be taken, in words; null for what has no words of its own. */
export function refusalWords(kind: "invite" | "join", code: string): string | null {
  switch (code) {
    case "expired":
      return "This invitation has expired. Ask for a new one.";
    case "forbidden":
      return "This invitation is for another address, or your address is not verified yet.";
    case "already_member":
      return "You are already a member of this workspace.";
    case "not_pending":
      return "This invitation was already answered.";
    case "not_found":
      return kind === "join" ? "This link no longer works. It may have expired, been used up or been revoked." : "This invitation does not exist. It may have been withdrawn.";
    default:
      return null;
  }
}

export type WorkspaceField = "name" | "slug" | "prefix";

/** Which field of a new workspace a refusal belongs beside. */
export function workspaceField(code: string): WorkspaceField {
  return code === "slug_taken" || code === "bad_slug" ? "slug" : code === "bad_prefix" ? "prefix" : "name";
}

export function stateWords(state: InvitationState): string | null {
  if (state === "pending") return null;
  if (state === "expired") return refusalWords("invite", "expired");
  return state === "accepted" ? "This invitation was already accepted." : "This invitation was declined.";
}

const CREATION: Record<string, string> = {
  workspace_creation_disabled: "This server does not let new workspaces be made here.",
  too_many_workspaces: "You have as many workspaces as one person may have.",
};

export const creationWords = (code: string): string | null => CREATION[code] ?? null;
