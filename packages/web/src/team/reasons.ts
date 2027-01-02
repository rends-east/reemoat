import { zoneOf, clockWords } from "./prefs.js";

const WHY: Record<string, (agent: string) => string> = {
  invocation_not_allowed: (agent) => `${agent} is no longer open to whoever asked`,
  project_access_revoked: (agent) => `${agent} no longer has access to this project`,
  project_access_blocked: (agent) => `${agent} has no access to this project`,
  owner_left: (agent) => `${agent}’s owner left the workspace`,
  agent_archived: (agent) => `${agent} was archived`,
  machine_removed: (agent) => `${agent}’s machine was removed`,
  agent_runtime_required: (agent) => `${agent}’s machine was removed`,
  machine_access_denied: (agent) => `${agent}’s machine is no longer open to its owner`,
  machine_access_revoked: (agent) => `${agent}’s machine is no longer open to its owner`,
  task_closed: () => "the task was closed",
};

export const whyWords = (reason: string | null | undefined, agent: string, keeper?: Keeper): string | null => closedWhy(reason, keeper) ?? (reason != null && Object.hasOwn(WHY, reason) ? WHY[reason]!(agent) : null);

export function droppedWords(code: string | null | undefined, agent: string, keeper?: Keeper): string | null {
  const why = whyWords(code, agent, keeper);
  return why === null ? null : `Dropped: ${why}.`;
}

const CUT: Record<string, (machine: string) => string> = {
  daemon_shutdown: () => "Cut off by a restart",
  machine_lost: (machine) => `Cut off: ${machine} was away`,
  delivery_timeout: (machine) => `Cut off: ${machine} was away`,
};
const TRIED: Record<string, string> = {
  provider_network: "The provider did not answer, tried again",
  provider_overloaded: "The provider was overloaded, tried again",
};

export const cutWords = (code: string | null | undefined, machine = "the machine"): string | null => (code != null && Object.hasOwn(CUT, code) ? CUT[code]!(machine) : null);

export function wentOn(
  run: { id: string; status: string; error?: { code: string } | null },
  runs: readonly { retryOf?: string | null; startedAt?: number | null }[],
  machine: string,
): string | null {
  const next = run.status === "failed" ? runs.find((one) => one.retryOf === run.id) : undefined;
  return next === undefined ? null : wentOnWords(run.error?.code, machine, next.startedAt != null);
}

export function wentOnWords(code: string | null | undefined, machine: string, started: boolean): string | null {
  const cut = cutWords(code, machine);
  if (cut !== null) return `${cut}, went on`;
  if (code === "provider_quota") return started ? "Reached the plan limit, went on after it reset" : "Reached the plan limit, waiting for it to reset";
  return code != null && Object.hasOwn(TRIED, code) ? TRIED[code]! : null;
}

export const wentShort = (words: string): string => (words.endsWith("tried again") ? "Tried again" : words.endsWith("to reset") ? "Waiting" : "Went on");

export function notStartedWords(reason: string, agent: string, by: string | null = null): string {
  if (reason === "invocation_not_allowed" && by !== null) return `${agent} was not started: ${by} may not start it.`;
  const why = whyWords(reason, agent);
  return why === null ? `${agent} was not started.` : `${agent} was not started: ${why}.`;
}

export function clockAt(at: number, now: number): string {
  const timeZone = zoneOf();
  const day = (one: number): string => new Date(one).toLocaleDateString("en", { month: "short", day: "numeric", timeZone });
  const time = clockWords(at);
  return day(at) === day(now) ? time : `${day(at)}, ${time}`;
}

export const AWAY_SHOWN_MS = 2 * 60_000;
export const GIVEN_SHOWN_MS = 10 * 60_000;

export function awayWords(agent: { online?: boolean; offlineSince?: number | null; givesUpAt?: number | null } | undefined, machine: string, now: number): { since: string; givenUp: string | null } | null {
  if (agent === undefined || agent.online !== false || agent.offlineSince == null || now - agent.offlineSince < AWAY_SHOWN_MS) return null;
  const long = now - agent.offlineSince >= GIVEN_SHOWN_MS && agent.givesUpAt != null;
  return { since: `${machine} has been away since ${clockAt(agent.offlineSince, now)}`, givenUp: long ? `Given up at ${clockAt(agent.givesUpAt!, now)}` : null };
}

export interface Held {
  code: "provider_quota" | "provider_auth";
  until: number;
}

export const heldWords = (held: Held, machine: string, now: number): string =>
  held.code === "provider_auth" ? `Waiting for a sign-in on ${machine}` : `Waiting for the plan limit to reset, ${clockAt(held.until, now)}`;

export interface Trouble {
  kind: "away" | "held";
  words: string;
  then: string | null;
}

export function troubleOf(run: { status: string }, agent: (Parameters<typeof awayWords>[0] & { held?: Held | null }) | undefined, machine: string, now: number): Trouble | null {
  if (run.status === "queued") return agent?.held == null ? null : { kind: "held", words: heldWords(agent.held, machine, now), then: null };
  if (run.status !== "running" && run.status !== "claimed" && run.status !== "waiting_folder") return null;
  const away = awayWords(agent, machine, now);
  return away === null ? null : { kind: "away", words: away.since, then: away.givenUp };
}

export interface Keeper {
  mine: boolean;
  machine: string | null;
  owner: string | null;
}

export const MACHINE_CLOSED = "Its machine is no longer open to its owner";

export function closedWords(keeper?: Keeper): string {
  if (keeper?.mine === true) return `${keeper.machine ?? "Its machine"} is no longer open to you`;
  return keeper?.owner != null ? `Its machine is no longer open to ${keeper.owner}` : MACHINE_CLOSED;
}

const inside = (words: string): string => (words.startsWith("Its ") ? `its ${words.slice(4)}` : words);

const CLOSED: readonly string[] = ["machine_access_denied", "machine_access_revoked"];

export const closedWhy = (reason: string | null | undefined, keeper: Keeper | undefined): string | null => (keeper !== undefined && reason != null && CLOSED.includes(reason) ? inside(closedWords(keeper)) : null);

export const WHY_NOT: Record<"archived" | "machine_removed" | "machine_closed" | "not_admitted", string> = {
  archived: "Archived",
  machine_removed: "Its machine was removed",
  machine_closed: MACHINE_CLOSED,
  not_admitted: "You may not start it",
};

export const sizeFree = (bytes: number): string => {
  const gib = bytes / 1024 ** 3;
  return gib >= 1024 ? `${(gib / 1024).toFixed(1)} TB free` : gib >= 10 ? `${Math.round(gib)} GB free` : `${gib.toFixed(1)} GB free`;
};

export const DISK_HELD = "Takes no new work: the disk is almost full";
