/** What was written in the New agent form and not made yet, kept on the device by workspace and person. */
import { readDraft, writeDraft } from "../../board/draft.js";
import { EMPTY_FIELDS, filledStarters, type AccessChoice, type Fields } from "../model.js";

export const agentDraftKey = (w: string, me: string): string => `reemoat.team.draft.agent.${w}.${me}`;

export interface FormDraft {
  fields: Fields;
  who: { choice: AccessChoice; people: string[] };
  skills: string[];
  bare?: boolean;
  at: number;
}

/** A picture and a runtime alone are not something somebody wrote. */
export function written(fields: Fields, skills: readonly string[]): boolean {
  return [fields.name, fields.description, fields.instructions].some((one) => one.trim() !== "") || filledStarters(fields.starters).length > 0 || skills.length > 0;
}

export function readFormDraft(key: string): FormDraft | null {
  const held = readDraft<FormDraft>(key);
  if (held === null || typeof held.fields !== "object" || held.fields === null) return null;
  const fields: Fields = { ...EMPTY_FIELDS, ...held.fields };
  if (!Array.isArray(fields.starters)) fields.starters = [];
  const skills = Array.isArray(held.skills) ? held.skills : [];
  if (!written(fields, skills)) return null;
  const who = held.who !== undefined && Array.isArray(held.who.people) ? held.who : { choice: "me" as const, people: [] };
  return { fields, who, skills, ...(held.bare === true && { bare: true }), at: typeof held.at === "number" ? held.at : 0 };
}

export function writeFormDraft(key: string, draft: Omit<FormDraft, "at"> | null): void {
  writeDraft(key, draft === null || !written(draft.fields, draft.skills) ? null : { ...draft, at: Date.now() });
}
