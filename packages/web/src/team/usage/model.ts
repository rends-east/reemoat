import { type Keeper, cutWords, droppedWords } from "../reasons.js";
import { estimateUsd, PRICES_READ, type TeamRunUsage } from "@reemoat/protocol";
import { formatBytes } from "../../paths.js";

export type RunUsage = TeamRunUsage;

export interface Tokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface Numbers {
  runs: number;
  succeeded: number;
  failed: number;
  cancelled: number;
  seconds: number;
  reported: number;
  priced: number;
  tokens: Tokens | null;
  costUsd: number | null;
  estimated?: number;
  estimatedUsd?: number | null;
}

export interface ModelRow extends Tokens {
  harness: string;
  model: string;
}

export type DayNumbers = Numbers & { date: string };

export interface Analytics {
  days: number;
  tz: string;
  totals: Numbers;
  series: DayNumbers[];
  agents: (Numbers & { agentId: string | null })[];
  models: ModelRow[];
  failures: { code: string; runs: number }[];
  hours: number[];
}

export interface TaskUsage {
  runs: number;
  finished: number;
  reported: number;
  priced: number;
  seconds: number;
  tokens: Tokens | null;
  costUsd: number | null;
  estimated?: number;
  estimatedUsd?: number | null;
}

export interface Limits {
  atOnce: number | null;
  perDay: number | null;
  storageBytes: number | null;
}

export type LimitsRead = Limits & { used: { atOnce: number; perDay: number; storageBytes: number } };

export const PERIODS = [1, 7, 30, 90, 180, 365] as const;
export const periodName = (days: number): string => (days === 1 ? "Today" : days === 365 ? "A year" : `${days} days`);

export const TOKEN_KINDS = [
  { key: "input", name: "Input" },
  { key: "output", name: "Output" },
  { key: "cacheRead", name: "Cache read" },
  { key: "cacheWrite", name: "Cache write" },
] as const;

export const NO_PRICE = "No price";
export const NOT_REPORTED = "Not reported";

export const totalTokens = (tokens: Tokens): number => tokens.input + tokens.output + tokens.cacheRead + tokens.cacheWrite;

export function countWords(n: number): string {
  if (n < 1000) return String(n);
  const [size, unit] = n < 999_950 ? [1e3, "k"] : n < 999_950_000 ? [1e6, "M"] : [1e9, "B"];
  return `${(n / (size as number)).toFixed(1).replace(/\.0$/, "")}${unit}`;
}

export const tokenWords = (tokens: Tokens | null): string => (tokens === null ? NOT_REPORTED : countWords(totalTokens(tokens)));

export function money(usd: number): string {
  if (usd < 0.01) return "under $0.01";
  return `$${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(usd)}`;
}

export const ESTIMATE_HINT = `Estimated from list prices of ${new Date(`${PRICES_READ}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}. A plan may cost you nothing more.`;

export const aboutMoney = (usd: number): string => `about ${usd < 0.01 ? "<$0.01" : money(usd)}`;

export function costOf(usage: RunUsage | null | undefined): { usd: number; estimated: boolean } | null {
  if (usage === null || usage === undefined) return null;
  if (usage.costUsd !== null) return { usd: usage.costUsd, estimated: false };
  const usd = estimateUsd(usage.models);
  return usd === null ? null : { usd, estimated: true };
}

type Priced = Pick<Numbers, "costUsd" | "priced" | "runs" | "estimatedUsd">;

export const partlyPriced = (of: Priced): boolean => of.costUsd !== null && of.priced < of.runs;

const estimates = (of: Pick<Numbers, "estimatedUsd">): boolean => (of.estimatedUsd ?? 0) > 0;

export const sumMoney = (usd: number, of: Pick<Numbers, "estimatedUsd">): string => (estimates(of) ? aboutMoney(usd) : money(usd));

export const estimatedWords = (of: Pick<Numbers, "costUsd" | "estimatedUsd">): string | null =>
  !estimates(of) ? null : of.costUsd !== null && of.costUsd - of.estimatedUsd! < 1e-6 ? "all of it estimated" : `${money(of.estimatedUsd!)} of it estimated`;

export const estimatedLine = (of: Pick<Numbers, "estimatedUsd">): string | null => (estimates(of) ? `${money(of.estimatedUsd!)} estimated` : null);

export function costHint(of: Priced): string | undefined {
  const estimate = estimatedWords(of);
  const lines = [partlyPriced(of) ? `Price known for ${of.priced} of ${of.runs} runs.` : null, estimate === null ? null : `${estimate.charAt(0).toUpperCase()}${estimate.slice(1)}.`, estimate === null ? null : ESTIMATE_HINT];
  return lines.filter((one) => one !== null).join(" ") || undefined;
}

export const costShort = (of: Priced): string => (of.costUsd === null ? NO_PRICE : sumMoney(of.costUsd, of));

export function costWords(of: Priced): string {
  if (of.costUsd === null) return NO_PRICE;
  const partly = partlyPriced(of);
  const all = partly ? `at least ${sumMoney(of.costUsd, of)} · price known for ${of.priced} of ${of.runs} runs` : sumMoney(of.costUsd, of);
  return [all, estimatedWords(of)].filter((one) => one !== null).join(" · ");
}

export function timeWords(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export const coverageWords = (reported: number, runs: number): string => `${reported} of ${runs} ${runs === 1 ? "run" : "runs"} reported tokens`;

export function runUsageWords(usage: RunUsage | null | undefined): string {
  if (usage === null || usage === undefined) return "Usage not reported";
  const tokens = usage.models.length === 0 ? "Tokens not reported" : `${countWords(usage.models.reduce((sum, one) => sum + totalTokens(one), 0))} tokens`;
  const cost = costOf(usage);
  return `${tokens} · ${cost === null ? NO_PRICE : cost.estimated ? aboutMoney(cost.usd) : money(cost.usd)}`;
}

export function addNumbers(all: readonly Numbers[]): Numbers {
  const sum: Numbers = { runs: 0, succeeded: 0, failed: 0, cancelled: 0, seconds: 0, reported: 0, priced: 0, tokens: null, costUsd: null };
  for (const one of all) {
    sum.runs += one.runs;
    sum.succeeded += one.succeeded;
    sum.failed += one.failed;
    sum.cancelled += one.cancelled;
    sum.seconds += one.seconds;
    sum.reported += one.reported;
    sum.priced += one.priced;
    if (one.costUsd !== null) sum.costUsd = Math.round(((sum.costUsd ?? 0) + one.costUsd) * 1e6) / 1e6;
    if (one.estimated) sum.estimated = (sum.estimated ?? 0) + one.estimated;
    if (one.estimatedUsd) sum.estimatedUsd = Math.round(((sum.estimatedUsd ?? 0) + one.estimatedUsd) * 1e6) / 1e6;
    if (one.tokens !== null) {
      const tokens = (sum.tokens ??= { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
      for (const { key } of TOKEN_KINDS) tokens[key] += one.tokens[key];
    }
  }
  return sum;
}

const DAY_MS = 86_400_000;
const utc = (date: string): number => Date.parse(`${date}T00:00:00Z`);
const iso = (at: number): string => new Date(at).toISOString().slice(0, 10);

export const dayIn = (tz: string, at: number): string => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

export function periodDates(days: number, today: string): string[] {
  return Array.from({ length: days }, (_, at) => iso(utc(today) - (days - 1 - at) * DAY_MS));
}

export const weekOf = (date: string): string => iso(utc(date) - ((new Date(utc(date)).getUTCDay() + 6) % 7) * DAY_MS);

export const dateWords = (date: string): string => new Date(utc(date)).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

export interface Bucket {
  key: string;
  label: string;
  title: string;
  numbers: Numbers | null;
}

export function buckets(series: readonly DayNumbers[], days: number, today: string): Bucket[] {
  const weekly = days >= 90;
  const held = new Map<string, DayNumbers[]>();
  for (const date of periodDates(days, today)) {
    const key = weekly ? weekOf(date) : date;
    if (!held.has(key)) held.set(key, []);
  }
  for (const one of series) held.get(weekly ? weekOf(one.date) : one.date)?.push(one);
  return [...held].map(([key, list]) => ({
    key,
    label: dateWords(key),
    title: weekly ? `Week of ${dateWords(key)}` : dateWords(key),
    numbers: list.length === 0 ? null : addNumbers(list),
  }));
}

export function failureShare(of: Pick<Numbers, "succeeded" | "failed">): string {
  const ended = of.succeeded + of.failed;
  if (ended === 0) return "No finished runs";
  const share = (of.failed / ended) * 100;
  return `${share > 0 && share < 1 ? "under 1" : Math.round(share)}%`;
}

const REASONS: Record<string, string> = {
  unclassified: "No reason recorded",
  agent_error: "The agent reported an error",
  agent_exited: "The agent's process exited",
  context_overflow: "The conversation grew too long for the model",
  iteration_limit: "The agent reached its step limit",
  api_invalid_request: "The provider refused the request",
  provider_network: "The provider could not be reached",
  refusal: "The model refused",
  max_tokens: "The answer reached its length limit",
  timed_out: "The agent did not finish in time",
  not_accepted: "The agent did not take the message",
  start_failed: "The agent could not be started",
  model_not_pinned: "The chosen model could not be set",
  effort_unavailable: "The chosen effort is not offered",
  skill_bundle_unavailable: "Skills could not be fetched",
  skills_too_large: "The agent's skills are too large",
  daemon_shutdown: "The machine's daemon was shutting down",
  handover_failed: "The work could not be handed over",
  machine_lost: "The machine was lost",
  delivery_timeout: "The machine did not take the run in time",
  machine_outdated: "The machine needs an update",
  secret_unreadable: "A stored secret could not be opened",
  invocation_not_allowed: "Its starter may not start the agent",
  access_revoked: "Access was taken away",
  project_access_revoked: "Project access was taken away",
  wakeup_deleted: "Its wake-up was deleted",
  wakeup_disabled: "Its wake-up was disabled",
  daily_limit: "The workspace's runs for the day were used up",
  storage_full: "The workspace's file storage is full",
};

export const reasonName = (code: string): string => REASONS[code] ?? code;

export const runErrorWords = (error: { code: string; message: string }, agent = "The agent", machine?: string, keeper?: Keeper): string =>
  error.code === "daily_limit" ? "Not started: this workspace has started its runs for the last 24 hours. The limit is in Settings." : (droppedWords(error.code, agent, keeper) ?? cutWords(error.code, machine) ?? failureWords(error.code) ?? error.message);

const FAILURES: Record<string, string> = {
  provider_auth: "The agent's sign-in on the machine was refused. Sign in again there.",
  provider_quota: "The provider's limit for this account is used up",
  provider_overloaded: "The provider is overloaded. Try again later.",
  provider_network: "The provider could not be reached from the machine",
  context_overflow: "The conversation grew past what the model can hold",
  model_unavailable: "The chosen model is not available to this account",
  agent_error: "The agent stopped with an error",
  idle_watchdog: "It said nothing for too long and was stopped",
  iteration_limit: "It reached its limit of steps",
  api_invalid_request: "The provider refused the request as not valid",
  agent_exited: "The agent's program ended before it finished",
};

export const failureWords = (code: string): string | null => FAILURES[code] ?? null;

export const WAITING_PLACE = "Waiting for a free place";
export const STORAGE_FULL = "This workspace's file storage is full. Delete files, or ask the owner to raise the limit in Settings.";

export const waitsForPlace = (limits: LimitsRead | null): boolean => limits !== null && limits.atOnce !== null && limits.used.atOnce >= limits.atOnce;

const GIB = 1024 ** 3;

export interface LimitsDraft {
  atOnce: string;
  perDay: string;
  storage: string;
}

export const limitsDraft = (limits: Limits): LimitsDraft => ({
  atOnce: limits.atOnce === null ? "" : String(limits.atOnce),
  perDay: limits.perDay === null ? "" : String(limits.perDay),
  storage: limits.storageBytes === null ? "" : String(Math.round((limits.storageBytes / GIB) * 1000) / 1000),
});

export function limitsInput(draft: LimitsDraft, held: Limits): Limits | { error: string } {
  const whole = (text: string, max: number): number | null | undefined => {
    if (text.trim() === "") return null;
    const n = Number(text);
    return Number.isInteger(n) && n >= 1 && n <= max ? n : undefined;
  };
  const atOnce = whole(draft.atOnce, 1000);
  if (atOnce === undefined) return { error: "Runs at once: a whole number from 1 to 1000, or empty." };
  const perDay = whole(draft.perDay, 100_000);
  if (perDay === undefined) return { error: "Runs a day: a whole number from 1 to 100000, or empty." };
  if (draft.storage === limitsDraft(held).storage) return { atOnce, perDay, storageBytes: held.storageBytes };
  if (draft.storage.trim() === "") return { atOnce, perDay, storageBytes: null };
  const storageBytes = Math.round(Number(draft.storage) * GIB);
  if (!Number.isFinite(storageBytes) || storageBytes < 1024 ** 2 || storageBytes > 1024 ** 4) return { error: "File storage: from 0.001 to 1024 GB, or empty." };
  return { atOnce, perDay, storageBytes };
}

export const bytesWords = (bytes: number): string => (bytes === 0 ? "nothing" : formatBytes(bytes));
