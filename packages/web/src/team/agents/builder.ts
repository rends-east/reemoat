/** The conversation that writes an agent: its server calls and what a change of the draft does to the form. No React, so the checks can run it. */
import { call } from "../api.js";
import type { AgentAccess, Starter } from "../types.js";
import { accessChoice, accessOf, type AccessChoice, type Fields } from "./model.js";

export const DRAFT_KEYS = ["name", "description", "instructions", "starters", "model", "effort", "skills", "access"] as const;
export type DraftKey = (typeof DRAFT_KEYS)[number];

export interface BuilderDraft {
  fields?: Partial<{ name: string; description: string; instructions: string; starters: Starter[]; model: string | null; effort: string | null; skills: string[]; access: AgentAccess; emoji: string }>;
}

export interface BuilderSession {
  id: string;
  chatId: string;
  machineId: string;
  harness: string;
  model?: string | null;
  title: string;
  createdAt: number;
  updatedAt: number;
  last: { text: string; author: string; at: number } | null;
  draft: BuilderDraft | null;
}

export interface BuilderTold {
  sessionId: string;
  fields: NonNullable<BuilderDraft["fields"]>;
  by?: unknown;
}

export interface BuilderApi {
  list(w: string): Promise<BuilderSession[]>;
  create(w: string, input: { machineId: string; harness: string; model?: string }): Promise<BuilderSession>;
  putDraft(w: string, id: string, draft: BuilderDraft): Promise<void>;
  patch(w: string, id: string, patch: { machineId: string; harness: string }): Promise<BuilderSession>;
  remove(w: string, id: string): Promise<void>;
  /** An emoji no agent of the workspace uses. */
  suggestEmoji(w: string): Promise<string>;
}

export function realBuilder(): BuilderApi {
  const ws = (w: string): string => `/workspaces/${encodeURIComponent(w)}`;
  const at = (w: string, id?: string): string => `${ws(w)}/agent-builder/sessions${id === undefined ? "" : `/${encodeURIComponent(id)}`}`;
  return {
    list: async (w) => (await call<{ sessions: BuilderSession[] }>("GET", at(w))).sessions,
    create: (w, input) => call("POST", at(w), input),
    putDraft: async (w, id, draft) => void (await call("PUT", `${at(w, id)}/draft`, { draft })),
    patch: (w, id, patch) => call("PATCH", at(w, id), patch),
    remove: async (w, id) => void (await call("DELETE", at(w, id))),
    suggestEmoji: async (w) => (await call<{ emoji: string }>("GET", `${ws(w)}/agent-avatars/suggestion`)).emoji,
  };
}

export interface BuilderForm {
  fields: Fields;
  who: { choice: AccessChoice; people: string[] };
  skills: string[];
  /** The picture was taken off, so none is suggested again. */
  bare?: boolean;
}

export function draftOf(form: BuilderForm): BuilderDraft {
  const { name, description, instructions, starters, model, effort, emoji } = form.fields;
  return { fields: { name, description, instructions, starters, model, ...(effort !== "" && { effort }), ...((emoji !== "" || form.bare === true) && { emoji }), skills: form.skills, access: accessOf(form.who.choice, form.who.people) ?? { mode: "private" } } };
}

/** One named field put into the form; a value of the wrong kind leaves it as it was. */
export function withField(form: BuilderForm, key: DraftKey | "emoji", value: unknown): BuilderForm {
  const set = (patch: Partial<Fields>): BuilderForm => ({ ...form, fields: { ...form.fields, ...patch } });
  if (key === "starters") return Array.isArray(value) ? set({ starters: value as Starter[] }) : form;
  if (key === "skills") return Array.isArray(value) ? { ...form, skills: value.filter((one): one is string => typeof one === "string") } : form;
  if (key === "access") return typeof value === "object" && value !== null ? { ...form, who: accessChoice(value as AgentAccess) } : form;
  if ((key === "model" || key === "effort") && value === null) return set({ [key]: "" });
  return typeof value === "string" ? set({ [key]: value }) : form;
}

export function formOf(draft: BuilderDraft | null, base: Fields): BuilderForm {
  let form: BuilderForm = { fields: base, who: { choice: "me", people: [] }, skills: [] };
  for (const [key, value] of Object.entries(draft?.fields ?? {})) form = withField(form, key as DraftKey, value);
  return (draft?.fields as Record<string, unknown> | undefined)?.["emoji"] === "" ? { ...form, bare: true } : form;
}

const valueOf = (form: BuilderForm, key: DraftKey): unknown => (key === "skills" ? form.skills : key === "access" ? accessOf(form.who.choice, form.who.people) : form.fields[key]);

/** What the chat changed is written in at once, but for the field a person is writing in, which waits to be taken. */
export function heard(form: BuilderForm, told: BuilderTold["fields"], focused: DraftKey | null): { form: BuilderForm; waiting: Partial<Record<DraftKey, unknown>>; changed: DraftKey[] } {
  let next = form;
  const waiting: Partial<Record<DraftKey, unknown>> = {};
  const changed: DraftKey[] = [];
  for (const key of DRAFT_KEYS) {
    if (!(key in told)) continue;
    const taken = withField(next, key, told[key]);
    if (JSON.stringify(valueOf(taken, key)) === JSON.stringify(valueOf(next, key))) continue;
    if (key === focused) waiting[key] = told[key];
    else {
      next = taken;
      changed.push(key);
    }
  }
  return { form: next, waiting, changed };
}
