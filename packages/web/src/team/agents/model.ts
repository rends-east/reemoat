import { wentOnWords } from "../reasons.js";
import { maskArgs, SECRET_MASK } from "@reemoat/protocol";
import type { NewAgentInput } from "../api";
import { closedWords, MACHINE_CLOSED, WHY_NOT, type Keeper } from "../reasons.js";
import type { TeamState } from "../store.js";
import type { Agent, AgentAccess, AgentDetail, AgentMay, FolderMode, Member, Starter } from "../types";

export function filledAgent(agent: Partial<AgentDetail> & { id: string; name: string }): Agent {
  const { args: _args, ...held } = agent;
  const filled: Agent = { machineId: "", harness: "", cwd: "", instructions: "", online: true, busy: false, ...held };
  return filled.whyNot === "machine_closed" ? { ...filled, online: false } : filled;
}

export function toldAgent(before: Agent | undefined, told: Partial<AgentDetail> & { id: string; name: string }): Agent {
  return filledAgent(told.cwd === undefined || before === undefined ? told : { ...before, ...told });
}

export const mayStart = (agent: Pick<Agent, "may">): boolean => agent.may?.start ?? true;

export type Seat = Pick<TeamState, "me" | "machines">;

export const keeperOf = (agent: Partial<Pick<Agent, "machineId" | "owner">>, at: Seat): Keeper => {
  const mine = agent.owner !== undefined && agent.owner.id === at.me?.id;
  return { mine, machine: mine ? (at.machines.find((one) => one.id === agent.machineId)?.name ?? null) : null, owner: agent.owner?.name || null };
};

export const keeperOfId = (id: string | null | undefined, at: Seat & Pick<TeamState, "agents">): Keeper | undefined => {
  const agent = at.agents.find((one) => one.id === id);
  return agent === undefined ? undefined : keeperOf(agent, at);
};

export function startBar(agent: Pick<Agent, "may" | "whyNot"> & Partial<Pick<Agent, "machineId" | "owner">>, at?: Seat): string | null {
  if (agent.whyNot === "machine_closed") return closedWords(at === undefined ? undefined : keeperOf(agent, at));
  return agent.whyNot != null ? WHY_NOT[agent.whyNot] : mayStart(agent) ? null : WHY_NOT.not_admitted;
}

export const mayOf = (agent: Pick<Agent, "may">): AgentMay => agent.may ?? { start: true, edit: false, access: false, secrets: false };
export const mayWrite = (may: AgentMay): boolean => may.words ?? may.edit;

export const isMine = (agent: Agent, me: string, machines: readonly { id: string; mine: boolean }[]): boolean =>
  agent.owner !== undefined ? agent.owner.id === me : machines.some((one) => one.mine && one.id === agent.machineId);

const LOST_MS = 5 * 60_000;
const LONG_MS = 6 * 86_400_000;

export function presence(agent: Pick<Agent, "archived" | "online" | "offlineSince" | "load">, now: number): { word: string; load: string | null } {
  if (agent.archived === true) return { word: "Archived", load: null };
  const load = agent.load === undefined ? null : agent.load === "queued" ? "work queued" : agent.load;
  if (agent.online) return { word: "Online", load };
  const gone = agent.offlineSince == null ? null : now - agent.offlineSince;
  return { word: gone !== null && gone < LOST_MS ? "Connection just lost" : gone !== null && gone > LONG_MS ? "Offline for a long time" : "Offline", load };
}

const READY: Record<string, string> = {
  target_unavailable: "It is archived.",
  agent_runtime_required: "Its machine was removed. Move it to another to use it.",
  runtime_unusable: "Its machine no longer offers this runtime.",
  machine_outdated: "Its machine runs an older reemoat that cannot take these settings.",
  runtime_offline: "Its machine is offline: runs wait for it.",
  machine_access_denied: `${MACHINE_CLOSED}.`,
};

export const readyWords = (ready: Agent["ready"]): string | null => (ready === undefined || ready.reason === null ? null : (READY[ready.reason] ?? ready.reason.replaceAll("_", " ")));

export type AccessChoice = "me" | "everyone" | "people";

export function refusedPeople(cause: { code: string; detail?: unknown }): string[] | null {
  if (cause.code !== "person_lacks_machine") return null;
  const listed = (cause.detail as { userIds?: unknown } | null | undefined)?.userIds;
  return Array.isArray(listed) ? listed.filter((one): one is string => typeof one === "string") : [];
}

export function accessChoice(access: AgentAccess | undefined): { choice: AccessChoice; people: string[] } {
  if (access === undefined || access.mode === "private") return { choice: "me", people: [] };
  const people = access.targets.flatMap((one) => (one.type === "member" ? [one.id] : []));
  const everyone = access.targets.length === 0 || access.targets.some((one) => one.type === "workspace");
  return everyone ? { choice: "everyone", people: [] } : { choice: "people", people };
}

export function accessOf(choice: AccessChoice, people: readonly string[]): AgentAccess | null {
  if (choice === "me") return { mode: "private" };
  if (choice === "everyone") return { mode: "public_to", targets: [{ type: "workspace" }] };
  return people.length === 0 ? null : { mode: "public_to", targets: people.map((id) => ({ type: "member", id })) };
}

export function accessWords(access: AgentAccess | undefined, members: readonly Member[]): string {
  const { choice, people } = accessChoice(access);
  if (choice === "me") return "Only its owner may start it.";
  if (choice === "everyone") return "Everyone here may start it.";
  const names = people.map((id) => members.find((one) => one.userId === id)?.name || "somebody who left");
  return `Its owner and ${names.join(", ")} may start it.`;
}

export const AGENT_REFUSALS: Record<string, string> = {
  name_taken: "Another agent here has that name.",
  machine_not_yours: "That machine is not open to you.",
  person_lacks_machine: "Somebody you chose may not use the machine.",
  folder_not_yours: "Only the machine's owner may pick a folder on it.",
  machine_access_denied: "That machine is not open to this agent's owner.",
  machine_not_found: "That machine has not connected here.",
  already_archived: "That agent was already archived.",
  not_archived: "That agent is not archived.",
  invocation_not_allowed: "You may not start that agent.",
  agent_runtime_required: "Its machine was removed. Move it to another to use it.",
};

export const WHY_OWNER = "Only the owner changes this: it decides what runs on their computer.";

export interface Fields {
  name: string;
  description: string;
  emoji: string;
  machineId: string;
  harness: string;
  cwd: string;
  mode: FolderMode;
  instructions: string;
  model: string;
  effort: string;
  maxRuns: number;
  toolDetails: "everyone" | "restricted";
  starters: Starter[];
  waitLimit?: boolean;
}

export const EMPTY_FIELDS: Fields = {
  name: "", description: "", emoji: "", machineId: "", harness: "", cwd: "", mode: "in_place", instructions: "", model: "", effort: "", maxRuns: 6, toolDetails: "everyone", starters: [],
};

export const fieldsOf = (agent: Agent): Fields => ({
  name: agent.name,
  description: agent.description ?? "",
  emoji: agent.avatar != null && "emoji" in agent.avatar ? agent.avatar.emoji : "",
  machineId: agent.machineId,
  harness: agent.harness,
  cwd: agent.cwd ?? "",
  mode: agent.mode ?? "in_place",
  instructions: agent.instructions,
  model: agent.model ?? "",
  effort: agent.effort ?? "",
  maxRuns: agent.maxRuns ?? 6,
  toolDetails: agent.toolDetails ?? "everyone",
  starters: agent.starters ?? [],
  ...(agent.waitLimit !== undefined && { waitLimit: agent.waitLimit }),
});

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export const filledStarters = (starters: readonly Starter[]): Starter[] => starters.filter((one) => one.label.trim() !== "" || one.text.trim() !== "");

export function changedOf(saved: Fields, edits: Partial<Fields>): (keyof Fields)[] {
  return (Object.keys(edits) as (keyof Fields)[]).filter((key) => !same(edits[key], saved[key]));
}

export function patchOf(saved: Fields, edits: Partial<Fields>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const key of changedOf(saved, edits)) {
    const value = edits[key];
    if (key === "emoji") patch.avatarEmoji = (value as string).trim() || null;
    else if (key === "model" || key === "effort") patch[key] = (value as string).trim() || null;
    else if (key === "cwd") patch.cwd = (value as string).trim() || null;
    else if (key === "starters") patch.starters = filledStarters(value as Starter[]);
    else patch[key] = value;
  }
  return patch;
}

export const homeLike = (cwd: string): boolean => /^(~\/*|\/+|\/root\/*|\/(home|Users)\/[^/]+\/*)$/.test(cwd.trim());

export function fieldsProblem(fields: Fields): string | null {
  if (fields.name.trim() === "") return "Give it a name.";
  if (fields.harness === "") return "Choose a runtime.";
  if (homeLike(fields.cwd)) return "That is a home or system folder. Name a project's folder.";
  if (filledStarters(fields.starters).some((one) => one.label.trim() === "" || one.text.trim() === "")) return "A starter needs both a label and a message.";
  return null;
}

export function createInput(fields: Fields, access: AgentAccess, args: string[] = []): NewAgentInput {
  const starters = filledStarters(fields.starters);
  return {
    name: fields.name.trim(),
    machineId: fields.machineId,
    harness: fields.harness,
    ...(fields.cwd.trim() !== "" && { cwd: fields.cwd.trim(), mode: fields.mode }),
    access,
    ...(fields.instructions !== "" && { instructions: fields.instructions }),
    ...(fields.description.trim() !== "" && { description: fields.description.trim() }),
    ...(fields.emoji.trim() !== "" && { avatarEmoji: fields.emoji.trim() }),
    ...(fields.model.trim() !== "" && { model: fields.model.trim() }),
    ...(fields.effort.trim() !== "" && { effort: fields.effort.trim() }),
    ...(fields.maxRuns !== 6 && { maxRuns: fields.maxRuns }),
    ...(fields.toolDetails !== "everyone" && { toolDetails: fields.toolDetails }),
    ...(starters.length > 0 && { starters }),
    ...(args.length > 0 && { args }),
  };
}

export const masked = (args: readonly string[]): boolean => args.some((one) => one.includes(SECRET_MASK));

export function copyName(name: string, taken: readonly string[]): string {
  const base = `${name.slice(0, 70)} copy`;
  let next = base;
  for (let n = 2; taken.includes(next); n += 1) next = `${base} ${n}`;
  return next;
}

export interface Copy {
  fields: Fields;
  args: string[];
  argsLeft: boolean;
}

export function copyOf(agent: AgentDetail, taken: readonly string[], machines: readonly { id: string; mine?: boolean; harnesses: { id: string }[] }[]): Copy {
  const fields = { ...fieldsOf(agent), name: copyName(agent.name, taken) };
  const own = machines.find((one) => one.id === agent.machineId);
  const stays = own !== undefined && own.harnesses.some((one) => one.id === agent.harness);
  const machine = stays ? own : (own ?? machines[0]);
  const args = agent.args ?? [];
  return {
    fields: { ...(stays ? fields : { ...fields, machineId: machine?.id ?? "", harness: machine?.harnesses[0]?.id ?? "", model: "", effort: "", cwd: own === undefined ? "" : fields.cwd }), ...(machine?.mine === false && { cwd: "" }) },
    args: masked(args) ? [] : args,
    argsLeft: masked(args),
  };
}

export const shownArgs = (args: readonly string[]): string[] => maskArgs(args);

export interface EnvRow {
  key: string;
  value: string;
  kept: boolean;
  typed: boolean;
}

export const envRows = (env: Record<string, string>): EnvRow[] => Object.entries(env).map(([key, value]) => ({ key, value, kept: true, typed: false }));

export const leftEnv = (rows: readonly EnvRow[]): EnvRow[] => rows.map((row) => (row.kept && !row.typed && row.value !== SECRET_MASK ? { ...row, value: SECRET_MASK } : row));

export const envBody = (rows: readonly EnvRow[]): Record<string, string> => Object.fromEntries(rows.map((row) => [row.key, row.value]));

export function envProblem(rows: readonly EnvRow[]): string | null {
  const keys = rows.map((row) => row.key);
  if (keys.some((key) => !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(key))) return "A name is letters, digits and underscores, not starting with a digit.";
  if (new Set(keys).size !== keys.length) return "Each name once.";
  if (rows.some((row) => !row.kept && row.value === SECRET_MASK)) return `A new variable cannot be ${SECRET_MASK}.`;
  if (rows.some((row) => row.value.length > 8192)) return "A value is at most 8192 characters.";
  return null;
}

export function mergeEnv(theirs: Record<string, string>, mine: readonly EnvRow[], removed: readonly string[]): EnvRow[] {
  const typed = new Map(mine.filter((row) => row.typed || !row.kept).map((row) => [row.key, row]));
  const rows = envRows(theirs)
    .filter((row) => !removed.includes(row.key))
    .map((row) => {
      const own = typed.get(row.key);
      return own === undefined ? row : { ...row, value: own.value, typed: true };
    });
  return [...rows, ...[...typed.values()].filter((row) => !Object.hasOwn(theirs, row.key)).map((row) => ({ ...row, kept: false }))];
}

export function wentAlong(
  run: { id: string; status: string; error: { code: string } | null; about: { id: string } | null; queuedAt: number },
  runs: readonly { cause: string | null; about: { id: string } | null; queuedAt: number; startedAt: number | null }[],
  machine: string,
): string | null {
  if (run.status !== "failed" || run.about === null) return null;
  const next = runs.findLast((one) => one.cause === "retry" && one.about?.id === run.about!.id && one.queuedAt > run.queuedAt);
  return next === undefined ? null : wentOnWords(run.error?.code, machine, next.startedAt !== null);
}
