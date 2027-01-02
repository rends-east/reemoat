export const TEAM_PROTOCOL = 1;
export const TEAM_LINK_PATH = "/team/v1/machine/link";
export const TEAM_STREAM_PATH = "/team/v1/machine/stream/";

export const TEAM_MAX_MESSAGE_BYTES = 4 * 1024 * 1024;
export const TEAM_CLOSE_MALFORMED = 4400;
export const TEAM_CLOSE_SUPERSEDED = 4409;
export const TEAM_CLOSE_REMOVED = 4410;

export const TEAM_PEER_HEADER = "x-reemoat-peer";
export const TEAM_PEER_SECRET_HEADER = "x-reemoat-peer-secret";
export const TEAM_PEER_SECRET = /^[A-Za-z0-9_-]{32,100}$/;
export const TEAM_PEERS_PATH = "/team/v1/machine/peers";
export const TEAM_PEER_ANSWER_HEADER = "x-reemoat-peer-answer";

export const TEAM_CLAIM_MAX = 20;
export const TEAM_EVENTS_MAX = 500;
export const TEAM_ID_MAX_CHARS = 100;
export const TEAM_SESSION_MAX_CHARS = 500;
export const TEAM_KIND_MAX_CHARS = 100;
export const TEAM_RUN_TEXT_MAX_CHARS = 512 * 1024;
export const TEAM_ERROR_CODE_MAX_CHARS = 100;
export const TEAM_ERROR_MESSAGE_MAX_CHARS = 4_000;
export const TEAM_HARNESSES_MAX = 100;
export const TEAM_HOLDING_MAX = 1_000;
export const TEAM_KEPT_MAX = 500;
export const TEAM_MODELS_MAX = 500;
export const TEAM_MODEL_CHOICE_MAX_CHARS = 200;

export interface TeamModelChoice {
  id: string;
  name: string;
}
export const TEAM_SKILLS_MAX = 200;
export const TEAM_SERVERS_MAX = 20;
export const TEAM_TOOL_ANSWER_BYTES = 1024 * 1024;
export const TEAM_TOOL_TEXT_BYTES = 60_000;
export const TEAM_SERVER_NAME = /^[A-Za-z0-9_-]{1,40}$/;
export const TEAM_PATH_MAX_CHARS = 4_096;

export const TEAM_PLAN_WINDOWS_MAX = 16;
export const TEAM_PLAN_TEXT_MAX = 64;
export const TEAM_PLAN_PERCENT_MAX = 1_000;
export const TEAM_PLAN_KINDS = ["session", "weekly", "monthly", "other"] as const;
export const TEAM_PLAN_STATUSES = ["allowed", "warning", "rejected"] as const;

export interface TeamPlanWindow {
  kind: (typeof TEAM_PLAN_KINDS)[number];
  model: string | null;
  usedPercent: number | null;
  minutes: number | null;
  resetsAt: number | null;
  status: (typeof TEAM_PLAN_STATUSES)[number] | null;
}

export interface TeamPlan {
  harness: string;
  observedAt: number;
  plan: string | null;
  windows: TeamPlanWindow[];
  credits: { unlimited: boolean; balance: string | null } | null;
}

export interface TeamHarness {
  id: string;
  name: string;
}

export interface TeamHolding {
  run: string;
  attempt: number;
}

export interface TeamEvent {
  seq: number;
  at: number;
  kind: string;
  data: unknown;
}

export interface TeamRunError {
  code: string;
  message: string;
  retryAt?: number;
}

export type TeamOutcome = "succeeded" | "failed" | "cancelled";

export type TeamMachineAccessMode = "private" | "everyone" | "people";

export interface TeamMachineAccess {
  mode: TeamMachineAccessMode;
  userIds: string[];
}

export interface TeamMachineDependents {
  agents: { id: string; name: string; ownerName: string }[];
  runs: number;
}

export type TeamAgentMode = "in_place" | "worktree";

export interface TeamHandover {
  branch: string | null;
  commits: number;
  leftovers: string | null;
  kept: string | null;
  repo?: string | null;
}

export interface TeamRunRepository {
  repository: string;
  branch: string | null;
  commits: number;
  pushed: boolean;
  uncommitted: boolean;
}

export interface TeamRecovered {
  run: string;
  attempt: number;
  handover: TeamHandover;
}

export const TEAM_RUN_REPOSITORIES_MAX = 10;
export const TEAM_CLAIM_REPOSITORIES_MAX = 100;
export const TEAM_REPOSITORY_URL_MAX_CHARS = 2_048;
export const TEAM_REPOSITORY_ABOUT_MAX_CHARS = 200;

export interface TeamClaimedRepository {
  url: string;
  ref?: string;
  folders?: string[];
  defaultBranch?: string;
  about?: string;
  told?: true;
}

export const TEAM_PLACES_MAX = 200;
export type TeamPlaceKind = "task" | "chat" | "doc" | "fire";

export interface TeamProjectPlace {
  id: string;
  machineId: string;
  machineName: string;
  label: string;
  path: string | null;
  mode: TeamAgentMode;
}

export interface TeamPlaceId {
  agent: string;
  kind: TeamPlaceKind;
  id: string;
}

export interface TeamPlace {
  open: boolean;
  since: number | null;
  gone: boolean;
}

export interface TeamFolderNotice {
  agent: string;
  task: string;
  run: string;
  files: { name: string; bytes: number }[];
  count: number;
  bytes: number;
}

export const TEAM_FOLDER_NOTICE_NAMES = 5;
export const TEAM_FOLDER_NOTICE_DAYS = 14;

export const TEAM_USAGE_MODELS_MAX = 16;
export const TEAM_MODEL_MAX_CHARS = 200;
export const TEAM_TOKENS_MAX = 1e12;
export const TEAM_COST_MAX_USD = 1e6;

export interface TeamModelUse {
  model: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cacheUnsure?: true;
}

export interface TeamRunUsage {
  models: TeamModelUse[];
  costUsd: number | null;
}

export const TEAM_LAUNCHES_MAX = 50;
export const TEAM_LAUNCH_NAME = /^[a-z0-9][a-z0-9_-]{0,39}$/;
export const TEAM_LAUNCH_NAME_MAX_CHARS = 64;
export const TEAM_LAUNCH_KEY_MAX_CHARS = 128;
export const TEAM_LAUNCH_REPO_MAX_CHARS = 200;
export const TEAM_LAUNCH_LABEL_MAX_CHARS = 120;
export const TEAM_LAUNCH_URL_MAX_CHARS = 2_048;
export const TEAM_LAUNCH_START_MAX_CHARS = 500;
export const TEAM_LAUNCH_DETAIL_MAX_CHARS = 500;
export const TEAM_LAUNCH_EXCERPT_MAX_CHARS = 600;
export const TEAM_LAUNCH_LOG_MAX_CHARS = 256 * 1024;
export const TEAM_LAUNCH_ERROR_MAX_CHARS = 500;

export type TeamLaunchState = "starting" | "running" | "exited" | "stopped";
export type TeamLaunchAction = "start" | "stop" | "restart" | "logs";

export interface TeamLaunch {
  key: string;
  runId: string;
  source: "config" | "detected";
  kind: "server" | "app";
  repo: string;
  name: string;
  label: string;
  url: string;
  port: number | null;
  state: TeamLaunchState;
  detail: string;
  startedAt: number;
  expiresAt: number | null;
  endedAt: number | null;
  excerpt: string;
}

export interface TeamDeclaredLaunch {
  repo: string;
  name: string;
  label: string;
  start: string;
  stop?: string;
}

export type TeamMachineMessage =
  | { type: "hello"; protocol: 1; version: string; harnesses: TeamHarness[]; holding: TeamHolding[]; chats?: boolean; docs?: boolean; settings?: boolean; automations?: boolean; extensions?: boolean; processes?: boolean; launches?: boolean; says?: boolean; places?: boolean; builder?: boolean; models?: boolean; peerSecret?: string; recovered?: TeamRecovered[] }
  | { type: "agents"; harnesses: TeamHarness[] }
  | { type: "plans"; id: string; snapshots: TeamPlan[] }
  | ({ type: "self_update"; id: string } & TeamSelfUpdate)
  | ({ type: "disk"; id: string } & TeamDisk)
  | { type: "claim"; id: string; max: number }
  | { type: "launches"; id: string; items: TeamLaunch[] }
  | { type: "declared"; id: string; runId: string; items: TeamDeclaredLaunch[] }
  | { type: "said"; id: string; run: string; outcome: "delivered" | "refused" | "unsupported" }
  | { type: "launch_taken"; id: string }
  | { type: "launch_result"; id: string; ok: boolean; error: string; output?: string; key?: string; code?: "launch_changed" }
  | { type: "kept"; id: string; copies: TeamKeptCopy[]; refused?: TeamKeptRefusal }
  | { type: "models"; id: string; models: TeamModelChoice[] | null }
  | { type: "run_waiting"; id: string; run: string; attempt: number; folder: string; by: string | null }
  | { type: "run_started"; id: string; run: string; attempt: number; session: string; given?: TeamRunGiven }
  | { type: "run_events"; id: string; run: string; attempt: number; events: TeamEvent[] }
  | { type: "run_finished"; id: string; run: string; attempt: number; outcome: TeamOutcome; text: string; error: TeamRunError | null; handover: TeamHandover | null; usage?: TeamRunUsage; repositories?: TeamRunRepository[] }
  | { type: "places"; id: string; ids: TeamPlaceId[] }
  | ({ type: "folder_notice"; id: string } & TeamFolderNotice);

export interface TeamRunSettings {
  model: string | null;
  effort: string | null;
  args: string[];
  env: Record<string, string>;
}

export interface TeamClaimedSkill {
  id: string;
  name: string;
  description: string;
  revision: number;
  sha256: string;
  bytes: number;
  picked: boolean;
  textOnly: boolean;
}

export interface TeamClaimedServer {
  id: string;
  name: string;
  kind: "command" | "remote";
  command?: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface TeamRunGiven {
  instructions: boolean;
  skills: { id: string; revision: number }[];
  servers: string[];
  not: { name: string; why: string }[];
}

export interface TeamKeptCopy {
  name: string;
  run: string;
  task: string;
  branch: string;
  bytes: number;
  since: number;
  why: string;
}

export type TeamKeptRefusal = "not_found" | "in_use" | "failed";

export interface TeamDisk {
  free: number;
  total: number;
  held: boolean;
}

export interface TeamClaimedRun {
  run: string;
  attempt: number;
  prompt: string;
  cwd: string | null;
  mode: TeamAgentMode;
  repositories?: TeamClaimedRepository[];
  harness: string;
  instructions: string;
  resume: string | null;
  token: string;
  workspace: string;
  task: { id: string; number: number; title: string } | null;
  chat?: { id: string; number: number; title: string; channel?: boolean };
  builder?: { session: string };
  squadImport?: true;
  doc?: { id: string; number: number; title: string };
  fire?: { id: string; number: number; title: string };
  agent: { id: string; name: string };
  checkin?: { project: string };
  author?: { name?: string; email?: string };
  github?: true;
  cutOff?: true;
  settings?: TeamRunSettings;
  skills?: TeamClaimedSkill[];
  servers?: TeamClaimedServer[];
}

const SELF_UPDATE_STATES = ["current", "waiting", "updating", "failed", "off", "unsupported"] as const;
export type TeamSelfUpdateState = (typeof SELF_UPDATE_STATES)[number];
export interface TeamSelfUpdate {
  state: TeamSelfUpdateState;
  reason: string;
  wanted: string | null;
}

export type TeamRefusal = "stale" | "not_yours" | "gap" | "unknown_run";

export type TeamServerMessage =
  | { type: "welcome"; protocol: 1; machine: string; owner: string; version?: string }
  | { type: "work" }
  | { type: "claimed"; id: string; runs: TeamClaimedRun[] }
  | { type: "ack"; id: string; refused?: TeamRefusal; last?: number }
  | { type: "cancel"; run: string }
  | { type: "say"; id: string; run: string; attempt: number; text: string }
  | { type: "stream"; id: string }
  | { type: "places"; id: string; places?: (TeamPlace | null)[]; error?: string }
  | { type: "folder_notice"; id: string; stands: boolean; gone?: true }
  | { type: "kept_ask"; id: string; remove?: string }
  | { type: "models_ask"; id: string; harness: string }
  | { type: "launch_command"; id: string; action: TeamLaunchAction; runId: string; repo: string; name: string; key?: string; start?: string; stop?: string };

export type TeamParsed<T> = { ok: true; message: T } | { ok: false; reason: "unknown" | "malformed" };

class Malformed extends Error {}

type Fields = Record<string, unknown>;

function object(value: unknown): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Malformed();
  return value as Fields;
}

function string(value: unknown, max: number, min = 0): string {
  if (typeof value !== "string" || value.length < min || value.length > max) throw new Malformed();
  return value;
}

const id = (value: unknown): string => string(value, TEAM_ID_MAX_CHARS, 1);

function integer(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) throw new Malformed();
  return value;
}

function list<T>(value: unknown, max: number, each: (one: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > max) throw new Malformed();
  return value.map(each);
}

function event(value: unknown): TeamEvent {
  const one = object(value);
  return { seq: integer(one["seq"], 1, 2_147_483_647), at: integer(one["at"], 0), kind: string(one["kind"], TEAM_KIND_MAX_CHARS, 1), data: one["data"] ?? null };
}

function runError(value: unknown): TeamRunError | null {
  if (value === null || value === undefined) return null;
  const one = object(value);
  const retryAt = one["retryAt"] === undefined ? {} : { retryAt: integer(one["retryAt"], 0) };
  return { code: string(one["code"], TEAM_ERROR_CODE_MAX_CHARS, 1), message: string(one["message"], TEAM_ERROR_MESSAGE_MAX_CHARS), ...retryAt };
}

function outcome(value: unknown): TeamOutcome {
  if (value !== "succeeded" && value !== "failed" && value !== "cancelled") throw new Malformed();
  return value;
}

function handover(value: unknown): TeamHandover | null {
  if (value === null || value === undefined) return null;
  const one = object(value);
  const optional = (field: unknown): string | null => (field === null ? null : string(field, TEAM_PATH_MAX_CHARS));
  const repo = one["repo"] === undefined ? null : optional(one["repo"]);
  return { branch: optional(one["branch"]), commits: integer(one["commits"], 0), leftovers: optional(one["leftovers"]), kept: optional(one["kept"]), ...(repo === null ? {} : { repo }) };
}

function recovered(value: unknown): TeamRecovered {
  const one = object(value);
  const saved = handover(one["handover"]);
  if (saved === null) throw new Malformed();
  return { run: id(one["run"]), attempt: attempt(one["attempt"]), handover: saved };
}

function runRepository(value: unknown): TeamRunRepository {
  const one = object(value);
  const text = (field: unknown): string => string(field, TEAM_PATH_MAX_CHARS, 1);
  return { repository: text(one["repository"]), branch: one["branch"] === null ? null : text(one["branch"]), commits: integer(one["commits"], 0), pushed: flag(one["pushed"]), uncommitted: flag(one["uncommitted"]) };
}

function placeId(value: unknown): TeamPlaceId {
  const one = object(value);
  const kind = one["kind"];
  if (kind !== "task" && kind !== "chat" && kind !== "doc" && kind !== "fire") throw new Malformed();
  return { agent: id(one["agent"]), kind, id: id(one["id"]) };
}

function place(value: unknown): TeamPlace {
  const one = object(value);
  return { open: flag(one["open"]), since: one["since"] === null ? null : integer(one["since"], 0), gone: flag(one["gone"]) };
}

function claimedRepository(value: unknown): TeamClaimedRepository {
  const one = object(value);
  return {
    url: string(one["url"], TEAM_REPOSITORY_URL_MAX_CHARS, 1),
    ...(one["ref"] === undefined ? {} : { ref: string(one["ref"], 255, 1) }),
    ...(one["folders"] === undefined ? {} : { folders: list(one["folders"], 100, (folder) => string(folder, TEAM_PATH_MAX_CHARS, 1)) }),
    ...(one["defaultBranch"] === undefined ? {} : { defaultBranch: string(one["defaultBranch"], 255, 1) }),
    ...(one["about"] === undefined ? {} : { about: string(one["about"], 2 * TEAM_REPOSITORY_ABOUT_MAX_CHARS, 1) }),
    ...(one["told"] === true ? { told: true as const } : {}),
  };
}

function runUsage(value: unknown): TeamRunUsage {
  const one = object(value);
  const cost = one["costUsd"];
  if (cost !== null && (typeof cost !== "number" || !(cost >= 0 && cost <= TEAM_COST_MAX_USD))) throw new Malformed();
  const models = list(one["models"], TEAM_USAGE_MODELS_MAX, (value) => {
    const used = object(value);
    const tokens = (field: string): number => integer(used[field], 0, TEAM_TOKENS_MAX);
    return { model: string(used["model"], TEAM_MODEL_MAX_CHARS), input: tokens("input"), output: tokens("output"), cacheRead: tokens("cacheRead"), cacheWrite: tokens("cacheWrite"), ...(used["cacheUnsure"] === true && { cacheUnsure: true as const }) };
  });
  return { models, costUsd: cost };
}

function mode(value: unknown): TeamAgentMode {
  if (value !== "in_place" && value !== "worktree") throw new Malformed();
  return value;
}

const attempt = (value: unknown): number => integer(value, 1, 2_147_483_647);

const flag = (value: unknown): boolean => {
  if (typeof value !== "boolean") throw new Malformed();
  return value;
};

function runGiven(value: unknown): TeamRunGiven {
  const one = object(value);
  return {
    instructions: flag(one["instructions"]),
    skills: list(one["skills"], TEAM_SKILLS_MAX, (value) => {
      const skill = object(value);
      return { id: id(skill["id"]), revision: integer(skill["revision"], 1) };
    }),
    servers: one["servers"] === undefined ? [] : list(one["servers"], TEAM_SERVERS_MAX, (value) => string(value, TEAM_ID_MAX_CHARS)),
    not: list(one["not"], TEAM_SKILLS_MAX, (value) => {
      const left = object(value);
      return { name: string(left["name"], TEAM_SESSION_MAX_CHARS), why: string(left["why"], TEAM_KIND_MAX_CHARS) };
    }),
  };
}

function claimedSkill(value: unknown): TeamClaimedSkill {
  const one = object(value);
  return {
    id: id(one["id"]),
    name: string(one["name"], TEAM_SESSION_MAX_CHARS),
    description: string(one["description"], TEAM_PATH_MAX_CHARS),
    revision: integer(one["revision"], 1),
    sha256: string(one["sha256"], TEAM_ID_MAX_CHARS),
    bytes: integer(one["bytes"], 0),
    picked: flag(one["picked"]),
    textOnly: flag(one["textOnly"]),
  };
}

function planText(value: unknown): string | null {
  return value === null ? null : string(value, TEAM_PLAN_TEXT_MAX);
}

function planWindow(value: unknown): TeamPlanWindow | null {
  const one = object(value);
  const kind = TEAM_PLAN_KINDS.find((known) => known === one["kind"]);
  if (kind === undefined) return null;
  const { usedPercent } = one;
  if (usedPercent !== null && (typeof usedPercent !== "number" || !(usedPercent >= 0 && usedPercent <= TEAM_PLAN_PERCENT_MAX))) throw new Malformed();
  const status = one["status"] === null ? null : TEAM_PLAN_STATUSES.find((known) => known === one["status"]);
  if (status === undefined) throw new Malformed();
  const count = (field: unknown): number | null => (field === null ? null : integer(field, 0));
  return { kind, model: planText(one["model"]), usedPercent, minutes: count(one["minutes"]), resetsAt: count(one["resetsAt"]), status };
}

export function parseTeamPlan(value: unknown): TeamPlan | null {
  try {
    const one = object(value);
    const credits = one["credits"] === null ? null : object(one["credits"]);
    return {
      harness: id(one["harness"]),
      observedAt: integer(one["observedAt"], 0),
      plan: planText(one["plan"]),
      windows: list(one["windows"], TEAM_PLAN_WINDOWS_MAX, planWindow).filter((window) => window !== null),
      credits: credits === null ? null : { unlimited: flag(credits["unlimited"]), balance: planText(credits["balance"]) },
    };
  } catch (error) {
    if (error instanceof Malformed) return null;
    throw error;
  }
}

function harnessList(value: unknown): TeamHarness[] {
  return list(value, TEAM_HARNESSES_MAX, (entry) => {
    const one = object(entry);
    return { id: id(one["id"]), name: string(one["name"], TEAM_SESSION_MAX_CHARS) };
  });
}

function claimedServer(value: unknown): TeamClaimedServer {
  const one = object(value);
  const kind = one["kind"];
  if (kind !== "command" && kind !== "remote") throw new Malformed();
  const name = string(one["name"], 40, 1);
  if (!TEAM_SERVER_NAME.test(name)) throw new Malformed();
  if (kind === "remote") return { id: id(one["id"]), name, kind };
  const text = (field: unknown): string => string(field, TEAM_MAX_MESSAGE_BYTES);
  return {
    id: id(one["id"]),
    name,
    kind,
    command: string(one["command"], TEAM_PATH_MAX_CHARS, 1),
    args: list(one["args"], 1_000, text),
    env: Object.fromEntries(Object.entries(object(one["env"])).map(([key, held]) => [key, text(held)])),
  };
}

function keptCopy(value: unknown): TeamKeptCopy {
  const one = object(value);
  const text = (field: unknown): string => string(field, TEAM_PATH_MAX_CHARS);
  return { name: id(one["name"]), run: id(one["run"]), task: text(one["task"]), branch: text(one["branch"]), bytes: integer(one["bytes"], 0), since: integer(one["since"], 0), why: text(one["why"]) };
}

function launch(value: unknown): TeamLaunch {
  const one = object(value);
  const { source, kind, state } = one;
  if ((source !== "config" && source !== "detected") || (kind !== "server" && kind !== "app")) throw new Malformed();
  if (state !== "starting" && state !== "running" && state !== "exited" && state !== "stopped") throw new Malformed();
  const time = (at: unknown): number | null => (at === null ? null : integer(at, 0));
  return {
    key: string(one["key"], TEAM_LAUNCH_KEY_MAX_CHARS, 1),
    runId: id(one["runId"]),
    source,
    kind,
    repo: string(one["repo"], TEAM_LAUNCH_REPO_MAX_CHARS),
    name: string(one["name"], TEAM_LAUNCH_NAME_MAX_CHARS, 1),
    label: string(one["label"], TEAM_LAUNCH_LABEL_MAX_CHARS),
    url: string(one["url"], TEAM_LAUNCH_URL_MAX_CHARS),
    port: one["port"] === null ? null : integer(one["port"], 1, 65_535),
    state,
    detail: string(one["detail"], TEAM_LAUNCH_DETAIL_MAX_CHARS),
    startedAt: integer(one["startedAt"], 0),
    expiresAt: time(one["expiresAt"]),
    endedAt: time(one["endedAt"]),
    excerpt: string(one["excerpt"], TEAM_LAUNCH_EXCERPT_MAX_CHARS),
  };
}

function declaredLaunch(value: unknown): TeamDeclaredLaunch {
  const one = object(value);
  const name = string(one["name"], TEAM_LAUNCH_NAME_MAX_CHARS, 1);
  if (!TEAM_LAUNCH_NAME.test(name)) throw new Malformed();
  const stop = one["stop"] === undefined ? {} : { stop: string(one["stop"], TEAM_LAUNCH_START_MAX_CHARS, 1) };
  return { repo: string(one["repo"], TEAM_LAUNCH_REPO_MAX_CHARS), name, label: string(one["label"], TEAM_LAUNCH_LABEL_MAX_CHARS), start: string(one["start"], TEAM_LAUNCH_START_MAX_CHARS, 1), ...stop };
}

function modelChoice(value: unknown): TeamModelChoice {
  const one = object(value);
  return { id: string(one["id"], TEAM_MODEL_CHOICE_MAX_CHARS, 1), name: string(one["name"], TEAM_MODEL_CHOICE_MAX_CHARS) };
}

function keptAnswer(m: Fields): TeamMachineMessage {
  const refused = m["refused"];
  if (refused !== undefined && refused !== "not_found" && refused !== "in_use" && refused !== "failed") throw new Malformed();
  return { type: "kept", id: id(m["id"]), copies: list(m["copies"], TEAM_KEPT_MAX, keptCopy), ...(refused === undefined ? {} : { refused }) };
}

function fromMachine(type: string, m: Fields): TeamMachineMessage | null {
  switch (type) {
    case "hello": {
      if (m["protocol"] !== TEAM_PROTOCOL) throw new Malformed();
      const chats = m["chats"];
      if (chats !== undefined && typeof chats !== "boolean") throw new Malformed();
      const docs = m["docs"];
      if (docs !== undefined && typeof docs !== "boolean") throw new Malformed();
      const settings = m["settings"];
      const automations = m["automations"];
      const extensions = m["extensions"] === undefined ? undefined : flag(m["extensions"]);
      const processes = m["processes"] === undefined ? undefined : flag(m["processes"]);
      if (automations !== undefined && typeof automations !== "boolean") throw new Malformed();
      if (settings !== undefined && typeof settings !== "boolean") throw new Malformed();
      const launches = m["launches"] === undefined ? undefined : flag(m["launches"]);
      const says = m["says"] === undefined ? undefined : flag(m["says"]);
      const places = m["places"] === undefined ? undefined : flag(m["places"]);
      const builder = m["builder"] === undefined ? undefined : flag(m["builder"]);
      const models = m["models"] === undefined ? undefined : flag(m["models"]);
      const peerSecret = m["peerSecret"];
      if (peerSecret !== undefined && (typeof peerSecret !== "string" || !TEAM_PEER_SECRET.test(peerSecret))) throw new Malformed();
      return {
        type,
        protocol: TEAM_PROTOCOL,
        version: string(m["version"], TEAM_ID_MAX_CHARS),
        harnesses: harnessList(m["harnesses"]),
        holding: list(m["holding"], TEAM_HOLDING_MAX, (value) => {
          const one = object(value);
          return { run: id(one["run"]), attempt: attempt(one["attempt"]) };
        }),
        ...(chats === undefined ? {} : { chats }),
        ...(docs === undefined ? {} : { docs }),
        ...(settings === undefined ? {} : { settings }),
        ...(automations === undefined ? {} : { automations }),
        ...(extensions === undefined ? {} : { extensions }),
        ...(processes === undefined ? {} : { processes }),
        ...(launches === undefined ? {} : { launches }),
        ...(says === undefined ? {} : { says }),
        ...(places === undefined ? {} : { places }),
        ...(builder === undefined ? {} : { builder }),
        ...(models === undefined ? {} : { models }),
        ...(peerSecret === undefined ? {} : { peerSecret }),
        ...(m["recovered"] === undefined ? {} : { recovered: list(m["recovered"], TEAM_HOLDING_MAX, recovered) }),
      };
    }
    case "plans":
      return { type, id: id(m["id"]), snapshots: list(m["snapshots"], TEAM_HARNESSES_MAX, parseTeamPlan).filter((one) => one !== null) };
    case "agents":
      return { type, harnesses: harnessList(m["harnesses"]) };
    case "self_update": {
      const state = SELF_UPDATE_STATES.find((one) => one === m["state"]);
      if (state === undefined) throw new Malformed();
      return { type, id: id(m["id"]), state, reason: string(m["reason"], TEAM_ID_MAX_CHARS * 2), wanted: m["wanted"] === null ? null : string(m["wanted"], TEAM_ID_MAX_CHARS) };
    }
    case "disk":
      return { type, id: id(m["id"]), free: integer(m["free"], 0), total: integer(m["total"], 0), held: flag(m["held"]) };
    case "kept":
      return keptAnswer(m);
    case "models":
      return { type, id: id(m["id"]), models: m["models"] === null ? null : list(m["models"], TEAM_MODELS_MAX, modelChoice) };
    case "launches":
      return { type, id: id(m["id"]), items: list(m["items"], TEAM_LAUNCHES_MAX, launch) };
    case "declared":
      return { type, id: id(m["id"]), runId: id(m["runId"]), items: list(m["items"], TEAM_LAUNCHES_MAX, declaredLaunch) };
    case "said": {
      const outcome = m["outcome"];
      if (outcome !== "delivered" && outcome !== "refused" && outcome !== "unsupported") throw new Malformed();
      return { type, id: id(m["id"]), run: id(m["run"]), outcome };
    }
    case "launch_taken":
      return { type, id: id(m["id"]) };
    case "launch_result":
      return {
        type,
        id: id(m["id"]),
        ok: flag(m["ok"]),
        error: string(m["error"], TEAM_LAUNCH_ERROR_MAX_CHARS),
        ...(m["output"] === undefined ? {} : { output: string(m["output"], TEAM_LAUNCH_LOG_MAX_CHARS) }),
        ...(m["key"] === undefined ? {} : { key: string(m["key"], TEAM_LAUNCH_KEY_MAX_CHARS, 1) }),
        ...(m["code"] === "launch_changed" ? { code: "launch_changed" as const } : {}),
      };
    case "claim":
      return { type, id: id(m["id"]), max: integer(m["max"], 1, TEAM_CLAIM_MAX) };
    case "run_waiting":
      return {
        type,
        id: id(m["id"]),
        run: id(m["run"]),
        attempt: attempt(m["attempt"]),
        folder: string(m["folder"], TEAM_PATH_MAX_CHARS),
        by: m["by"] === null ? null : string(m["by"], TEAM_SESSION_MAX_CHARS),
      };
    case "run_started":
      return { type, id: id(m["id"]), run: id(m["run"]), attempt: attempt(m["attempt"]), session: string(m["session"], TEAM_SESSION_MAX_CHARS), ...(m["given"] === undefined ? {} : { given: runGiven(m["given"]) }) };
    case "run_events":
      return { type, id: id(m["id"]), run: id(m["run"]), attempt: attempt(m["attempt"]), events: list(m["events"], TEAM_EVENTS_MAX, event) };
    case "run_finished":
      return {
        type,
        id: id(m["id"]),
        run: id(m["run"]),
        attempt: attempt(m["attempt"]),
        outcome: outcome(m["outcome"]),
        text: string(m["text"], TEAM_RUN_TEXT_MAX_CHARS),
        error: runError(m["error"]),
        handover: handover(m["handover"]),
        ...(m["usage"] === undefined || m["usage"] === null ? {} : { usage: runUsage(m["usage"]) }),
        ...(m["repositories"] === undefined ? {} : { repositories: list(m["repositories"], TEAM_RUN_REPOSITORIES_MAX, runRepository) }),
      };
    case "places":
      return { type, id: id(m["id"]), ids: list(m["ids"], TEAM_PLACES_MAX, placeId) };
    case "folder_notice": {
      const file = (value: unknown): { name: string; bytes: number } => {
        const one = object(value);
        return { name: string(one["name"], TEAM_PATH_MAX_CHARS, 1), bytes: integer(one["bytes"], 0) };
      };
      return { type, id: id(m["id"]), agent: id(m["agent"]), task: id(m["task"]), run: id(m["run"]), files: list(m["files"], TEAM_FOLDER_NOTICE_NAMES, file), count: integer(m["count"], 0), bytes: integer(m["bytes"], 0) };
    }
    default:
      return null;
  }
}

function runSettings(value: unknown): TeamRunSettings {
  const one = object(value);
  const text = (field: unknown): string => string(field, TEAM_MAX_MESSAGE_BYTES);
  const optional = (field: unknown): string | null => (field === null ? null : text(field));
  return {
    model: optional(one["model"]),
    effort: optional(one["effort"]),
    args: list(one["args"], 1_000, text),
    env: Object.fromEntries(Object.entries(object(one["env"])).map(([key, held]) => [key, text(held)])),
  };
}

function runAuthor(value: unknown): NonNullable<TeamClaimedRun["author"]> {
  const one = object(value);
  const text = (field: unknown): string => string(field, 320, 1);
  return { ...(one["name"] === undefined ? {} : { name: text(one["name"]) }), ...(one["email"] === undefined ? {} : { email: text(one["email"]) }) };
}

function claimedRun(value: unknown): TeamClaimedRun {
  const one = object(value);
  const named = (value: unknown): { id: string; number: number; title: string } => {
    const work = object(value);
    return { id: id(work["id"]), number: integer(work["number"], 1), title: string(work["title"], TEAM_MAX_MESSAGE_BYTES) };
  };
  const task = one["task"] === null ? null : named(one["task"]);
  const chat = one["chat"] === undefined ? undefined : { ...named(one["chat"]), ...(object(one["chat"])["channel"] === true ? { channel: true } : {}) };
  const doc = one["doc"] === undefined ? undefined : named(one["doc"]);
  const fire = one["fire"] === undefined ? undefined : named(one["fire"]);
  if ([task !== null, chat !== undefined, doc !== undefined, fire !== undefined].filter(Boolean).length !== 1) throw new Malformed();
  const agent = object(one["agent"]);
  const text = (field: unknown): string => string(field, TEAM_MAX_MESSAGE_BYTES);
  return {
    run: id(one["run"]),
    attempt: attempt(one["attempt"]),
    prompt: text(one["prompt"]),
    cwd: one["cwd"] === null ? null : text(one["cwd"]),
    ...(one["repositories"] === undefined ? {} : { repositories: list(one["repositories"], TEAM_CLAIM_REPOSITORIES_MAX, claimedRepository) }),
    mode: mode(one["mode"]),
    harness: id(one["harness"]),
    instructions: text(one["instructions"]),
    resume: one["resume"] === null ? null : string(one["resume"], TEAM_SESSION_MAX_CHARS),
    token: string(one["token"], TEAM_SESSION_MAX_CHARS, 1),
    workspace: id(one["workspace"]),
    task,
    ...(chat === undefined ? {} : { chat }),
    ...(doc === undefined ? {} : { doc }),
    ...(fire === undefined ? {} : { fire }),
    ...(one["checkin"] === undefined ? {} : { checkin: { project: id(object(one["checkin"])["project"]) } }),
    agent: { id: id(agent["id"]), name: text(agent["name"]) },
    ...(one["author"] === undefined ? {} : { author: runAuthor(one["author"]) }),
    ...(one["github"] === true ? { github: true as const } : {}),
    ...(one["cutOff"] === true ? { cutOff: true as const } : {}),
    ...(one["squadImport"] === true ? { squadImport: true as const } : {}),
    ...(one["builder"] === undefined ? {} : { builder: { session: id(object(one["builder"])["session"]) } }),
    ...(one["settings"] === undefined ? {} : { settings: runSettings(one["settings"]) }),
    ...(one["skills"] === undefined ? {} : { skills: list(one["skills"], TEAM_SKILLS_MAX, claimedSkill) }),
    ...(one["servers"] === undefined ? {} : { servers: list(one["servers"], TEAM_SERVERS_MAX, claimedServer) }),
  };
}

const REFUSALS: readonly string[] = ["stale", "not_yours", "gap", "unknown_run"];

function fromServer(type: string, m: Fields): TeamServerMessage | null {
  switch (type) {
    case "welcome":
      if (m["protocol"] !== TEAM_PROTOCOL) throw new Malformed();
      const version = typeof m["version"] === "string" && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(m["version"]) ? m["version"] : null;
      return { type, protocol: TEAM_PROTOCOL, machine: id(m["machine"]), owner: id(m["owner"]), ...(version === null ? {} : { version }) };
    case "work":
      return { type };
    case "claimed":
      return { type, id: id(m["id"]), runs: list(m["runs"], TEAM_CLAIM_MAX, claimedRun) };
    case "ack": {
      const message: TeamServerMessage = { type, id: id(m["id"]) };
      const refused = m["refused"];
      if (refused !== undefined) {
        if (typeof refused !== "string" || !REFUSALS.includes(refused)) throw new Malformed();
        message.refused = refused as TeamRefusal;
      }
      if (m["last"] !== undefined) message.last = integer(m["last"], 0);
      return message;
    }
    case "cancel":
      return { type, run: id(m["run"]) };
    case "say":
      return { type, id: id(m["id"]), run: id(m["run"]), attempt: attempt(m["attempt"]), text: string(m["text"], TEAM_MAX_MESSAGE_BYTES) };
    case "stream":
      return { type, id: id(m["id"]) };
    case "launch_command": {
      const action = m["action"];
      if (action !== "start" && action !== "stop" && action !== "restart" && action !== "logs") throw new Malformed();
      return {
        type,
        id: id(m["id"]),
        action,
        runId: id(m["runId"]),
        repo: string(m["repo"], TEAM_LAUNCH_REPO_MAX_CHARS),
        name: string(m["name"], TEAM_LAUNCH_NAME_MAX_CHARS, 1),
        ...(m["key"] === undefined ? {} : { key: string(m["key"], TEAM_LAUNCH_KEY_MAX_CHARS, 1) }),
        ...(m["start"] === undefined ? {} : { start: string(m["start"], TEAM_LAUNCH_START_MAX_CHARS) }),
        ...(m["stop"] === undefined ? {} : { stop: string(m["stop"], TEAM_LAUNCH_START_MAX_CHARS) }),
      };
    }
    case "places":
      return { type, id: id(m["id"]), ...(m["places"] === undefined ? {} : { places: list(m["places"], TEAM_PLACES_MAX, (one) => (one === null ? null : place(one))) }), ...(m["error"] === undefined ? {} : { error: string(m["error"], TEAM_ERROR_MESSAGE_MAX_CHARS) }) };
    case "folder_notice":
      return { type, id: id(m["id"]), stands: flag(m["stands"]), ...(m["gone"] === true ? { gone: true as const } : {}) };
    case "kept_ask":
      return { type, id: id(m["id"]), ...(m["remove"] === undefined ? {} : { remove: id(m["remove"]) }) };
    case "models_ask":
      return { type, id: id(m["id"]), harness: string(m["harness"], TEAM_ID_MAX_CHARS, 1) };
    default:
      return null;
  }
}

function parse<T>(text: string, read: (type: string, fields: Fields) => T | null): TeamParsed<T> {
  try {
    const fields = object(JSON.parse(text));
    const type = fields["type"];
    if (typeof type !== "string") return { ok: false, reason: "malformed" };
    const message = read(type, fields);
    return message === null ? { ok: false, reason: "unknown" } : { ok: true, message };
  } catch {
    return { ok: false, reason: "malformed" };
  }
}

export const parseMachineMessage = (text: string): TeamParsed<TeamMachineMessage> => parse(text, fromMachine);
export const parseServerMessage = (text: string): TeamParsed<TeamServerMessage> => parse(text, fromServer);

const HIDDEN_VALUE = "***";

export function scrubbed<T>(value: T, secrets: readonly string[], depth = 0): T {
  if (typeof value === "string") return secrets.reduce((out: string, secret) => out.replaceAll(secret, HIDDEN_VALUE), value as string) as T;
  if (typeof value !== "object" || value === null) return value;
  if (depth > 64) return null as T;
  if (Array.isArray(value)) return value.map((one: unknown) => scrubbed(one, secrets, depth + 1)) as T;
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [scrubbed(key, secrets), scrubbed(one, secrets, depth + 1)])) as T;
}

export function cutToolResult(result: unknown): unknown {
  if (typeof result !== "object" || result === null || Array.isArray(result)) return result;
  const bytes = new TextEncoder();
  const out: Record<string, unknown> = { ...(result as Record<string, unknown>) };
  let left = TEAM_TOOL_TEXT_BYTES;
  if (Array.isArray(out["content"])) {
    out["content"] = out["content"].map((one: unknown) => {
      const part = one as { type?: unknown; text?: unknown } | null;
      if (part?.type !== "text" || typeof part.text !== "string") return one;
      const read = bytes.encode(part.text);
      if (read.length <= left) {
        left -= read.length;
        return one;
      }
      const text = new TextDecoder().decode(read.subarray(0, left), { stream: true });
      left = 0;
      return { ...part, text };
    });
  }
  if (out["structuredContent"] !== undefined && bytes.encode(JSON.stringify(out["structuredContent"])).length > TEAM_TOOL_TEXT_BYTES) delete out["structuredContent"];
  return out;
}

export const TEAM_STATUS_ICONS = ["dotted", "circle", "half", "quarter", "check", "slash", "cross"] as const;
export type TeamStatusIcon = (typeof TEAM_STATUS_ICONS)[number];
