import { droppedWords, wentOn } from "../reasons.js";
import { closed, dayWords, localDay } from "../ties";
import { clockWords } from "../prefs";
import type { Category } from "../statuses";
import { shielded } from "../plainLine.js";
import { shownText } from "../talk";
import { aboutMoney, costOf, countWords, money, runErrorWords, TOKEN_KINDS, totalTokens, type Tokens } from "../usage/model";
import { stripFence, toolSummary, type TailNode } from "../../ui/tail";
import { wakeState } from "../automation/words";
import { commandWords, onlyThere, openable } from "../launches/model";
import { verdict, staleWords, sizeWords } from "../git/model";
import type { Wakeup } from "../automation/types";
import type { Launch, LaunchCommand } from "../launches/api";
import type { Pull } from "../git/types";
import type { Run } from "../types";

const WORDS = 7;

export const plainWords = (text: string): string =>
  shielded(text, (part) =>
    part
      .replace(/```[\s\S]*?(```|$)/g, " ")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\*\*|`|^#+\s|^>\s/gm, "")
      .replace(/\s+/g, " ")
      .trim(),
  );

export function firstWords(text: string): string {
  const plain = plainWords(shownText(text).replace(/\*\*@[^*]+\*\*/g, " ")).replace(/^[,:;.\s-]+/, "");
  const words = plain.split(" ");
  const first = words.length > WORDS ? `${words.slice(0, WORDS).join(" ")}…` : plain;
  return first.charAt(0).toUpperCase() + first.slice(1);
}

const ONE_LINE = 60;

const CAUSE: Record<string, string> = {
  assign: "Assigned",
  status: "Moved out of the backlog",
  retry: "Retry",
  blockers_done: "Blocker done",
  child_done: "Subtasks finished",
  wakeup: "Wake-up",
  autopilot: "Autopilot",
  quick: "Quick action",
  chat: "Asked in chat",
  connected: "App connected",
};

export function startedBy(run: Pick<Run, "cause" | "retryOf" | "step" | "triggerCommentId">, said: string | null, status: (key: string) => string): string {
  const words = said === null ? "" : firstWords(said);
  if (run.cause === "comment" || (run.cause === undefined && run.triggerCommentId != null)) return words === "" ? "A comment" : words;
  if (run.cause === "step") return run.step == null ? "Next step" : `Step: ${status(run.step)}`;
  if (run.cause === undefined || run.cause === "") return run.retryOf == null ? "Started" : "Retry";
  const known = CAUSE[run.cause];
  if (known !== undefined) return known;
  const other = run.cause.replaceAll("_", " ");
  return other.charAt(0).toUpperCase() + other.slice(1);
}

export function startedWhole(run: Parameters<typeof startedBy>[0], said: string | null, status: (key: string) => string): string {
  const comment = run.cause === "comment" || (run.cause === undefined && run.triggerCommentId != null);
  const whole = comment && said !== null ? plainWords(shownText(said)) : "";
  return whole === "" ? startedBy(run, said, status) : whole;
}

export function errorDetail(message: string, words: string): string | null {
  if (message === words) return words.length > ONE_LINE ? words : null;
  return message.length > words.length || /\d|\n/.test(message) ? message : null;
}

export type RunState = "live" | "waiting" | "done" | "failed" | "stopped";

export function runLine(
  run: Pick<Run, "status" | "cancelling" | "error" | "movedTo">,
  doing: string | null = null,
  agent = "The agent",
  went: string | null = null,
  machine?: string,
): { state: RunState; words: string } {
  if (went !== null) return { state: "stopped", words: went };
  switch (run.status) {
    case "queued":
      return { state: run.movedTo == null ? "waiting" : "stopped", words: run.movedTo == null ? "Queued" : "Handed over" };
    case "claimed":
      return { state: "live", words: "Starting" };
    case "waiting_folder":
      return { state: "waiting", words: "Waiting for folder" };
    case "running":
      return { state: "live", words: run.cancelling ? "Stopping" : (doing ?? "Working") };
    case "succeeded":
      return { state: "done", words: "Finished" };
    case "failed":
      return { state: "failed", words: run.error === null ? "Failed" : runErrorWords(run.error, agent, machine) };
    case "cancelled":
      return { state: "stopped", words: run.movedTo != null ? "Handed over" : (droppedWords(run.error?.code, agent) ?? "Stopped") };
  }
}

const ACTIVE = new Set<Run["status"]>(["queued", "claimed", "waiting_folder", "running"]);

export const runOrder = <R extends Pick<Run, "status" | "queuedAt">>(runs: readonly R[]): R[] =>
  [...runs].sort((a, b) => Number(ACTIVE.has(b.status)) - Number(ACTIVE.has(a.status)) || b.queuedAt - a.queuedAt);

export type SectionId = "properties" | "wakeups" | "launches" | "pulls" | "runs";

export function standingSections(has: { wakeups: number; launches: number; pulls: number; runs: number }): SectionId[] {
  return ["properties", ...(["wakeups", "launches", "pulls", "runs"] as const).filter((id) => has[id] > 0)];
}

export function pillWords(live: readonly Pick<Run, "status" | "agentId">[], name: (agentId: string) => string): string {
  const only = live.length === 1 ? live[0] : undefined;
  if (only !== undefined) return only.status === "running" ? `${name(only.agentId)} is working` : only.status === "waiting_folder" ? "Waiting for folder" : "Queued";
  const agents = new Set(live.map((one) => one.agentId)).size;
  return agents === live.length && live.every((one) => one.status === "running") ? `${agents} agents working` : `${live.length} runs`;
}

export function childWake(on: boolean | undefined, parent: { agentId: string | null; status: string; category?: Category }, children: readonly { status: string; category?: Category }[]): string | null {
  return on === true && parent.agentId !== null && !closed(parent) && children.some((one) => !closed(one)) ? parent.agentId : null;
}

export type AddKey = "project" | "start" | "due" | "labels" | "parent" | "stage" | "wakeup" | "waits" | "blocks" | "duplicate" | "pull";

export const ADD_WORD: Record<AddKey, string> = {
  project: "Project", start: "Start date", due: "Due date", labels: "Labels", parent: "Parent", stage: "Stage",
  wakeup: "Wake-up", waits: "Waits for", blocks: "Blocks", duplicate: "Duplicate of", pull: "Pull request",
};

const GROUPS: { title: string; keys: readonly AddKey[] }[] = [
  { title: "Properties", keys: ["project", "start", "due", "labels", "parent", "stage"] },
  { title: "Linked", keys: ["wakeup", "waits", "blocks", "duplicate", "pull"] },
];

export function addGroups(can: ReadonlySet<AddKey>): { title: string; keys: AddKey[] }[] {
  return GROUPS.flatMap(({ title, keys }) => {
    const here = keys.filter((key) => can.has(key));
    return here.length === 0 ? [] : [{ title, keys: here }];
  });
}

export function momentWords(at: number, now: number): string {
  const day = localDay(at);
  const name = day === localDay(now) ? "today" : day === localDay(now + 86_400_000) ? "tomorrow" : dayWords(day);
  return `${name} ${clockWords(at)}`;
}

export function wakeLine(rule: Wakeup, now: number): { words: string; tone: "muted" | "danger" } {
  if (rule.problem !== null) return { words: rule.problem, tone: "danger" };
  if (rule.disabledAt !== null) return { words: "Off", tone: "muted" };
  const { state, words } = wakeState(rule, () => "somebody");
  if (state === "paused") return { words, tone: "danger" };
  if (state === "over") return { words, tone: "muted" };
  return { words: rule.nextAt === null ? "Waiting" : `Next: ${momentWords(rule.nextAt, now)}`, tone: "muted" };
}

export function launchLine(launch: Launch, command: LaunchCommand | undefined): { words: string; tone: "muted" | "danger" } | null {
  if (command !== undefined) return { words: commandWords(command), tone: command.status === "pending" ? "muted" : "danger" };
  if (launch.state === "running") {
    const url = openable(launch);
    return { words: url !== null && onlyThere(url) ? `Opens on ${launch.machineName}` : `On ${launch.machineName}`, tone: "muted" };
  }
  if (launch.state === "starting") return { words: `Starting on ${launch.machineName}`, tone: "muted" };
  if (launch.state === "unreachable") return { words: `Not reachable on ${launch.machineName}`, tone: "muted" };
  return launch.detail === "" ? null : { words: launch.detail.charAt(0).toUpperCase() + launch.detail.slice(1), tone: "muted" };
}

export function pullLine(pull: Pull, number: string): { words: string; said: string | null; bad: boolean } {
  const size = sizeWords(pull);
  const found = verdict(pull);
  const plain = found === null || found.tone === "good" || found.tone === "done";
  const stale = staleWords(pull);
  return {
    words: size === null ? number : `${number} · ${size.replace(/ in \d+ files?$/, "")}`,
    said: plain ? null : `${found.words}${stale === null ? "" : ` · ${stale}`}`,
    bad: found?.tone === "bad",
  };
}

export const hasLog = (run: Pick<Run, "startedAt" | "logCleared">): boolean => run.startedAt !== null && run.logCleared == null;

const ENDED = new Set<Run["status"]>(["succeeded", "failed", "cancelled"]);

export const costCell = (usd: number | null | undefined): string => (usd == null ? "—" : usd < 0.01 ? "<$0.01" : money(usd));

export const spentCell = (usd: number | null | undefined, estimatedUsd: number | null | undefined): string => (usd != null && (estimatedUsd ?? 0) > 0 ? aboutMoney(usd) : costCell(usd));

export function runCostCell(usage: Run["usage"]): string {
  const cost = costOf(usage);
  return spentCell(cost?.usd, cost?.estimated === true ? cost.usd : null);
}

export const runTokens = (run: Pick<Run, "usage">): Tokens | null => {
  const models = run.usage?.models ?? [];
  if (models.length === 0) return null;
  return Object.fromEntries(TOKEN_KINDS.map(({ key }) => [key, models.reduce((sum, one) => sum + one[key], 0)])) as unknown as Tokens;
};

export const PANEL_RUNS = 3;

export function panelRuns<R extends Pick<Run, "status" | "queuedAt">>(runs: readonly R[], all: boolean): { shown: R[]; more: number } {
  const rows = runOrder(runs);
  const few = Math.max(PANEL_RUNS, rows.filter((run) => ACTIVE.has(run.status)).length);
  return { shown: all ? rows : rows.slice(0, few), more: Math.max(0, rows.length - few) };
}

const commitWords = (count: number): string => `${count} ${count === 1 ? "commit" : "commits"}`;

export function branchLines(runs: readonly Run[]): Map<string, { line: string; title: string }> {
  const out = new Map<string, { line: string; title: string }>();
  const named = new Set<string>();
  for (const run of runOrder(runs)) {
    if (!ENDED.has(run.status)) continue;
    const said: { line: string; title: string }[] = [];
    const say = (key: string, name: string, branch: string | null, words: string[]): void => {
      if (named.has(key)) return;
      named.add(key);
      if (words.length === 0) return;
      const what = words.join(", ");
      said.push({ line: [name, what].filter(Boolean).join(" "), title: [name, branch, what].filter(Boolean).join(" ") });
    };
    for (const one of run.repositories ?? []) {
      const commits = one.commits > 0 ? [commitWords(one.commits), ...(one.pushed ? [] : ["not pushed"])] : [];
      say(JSON.stringify([one.repository, one.branch]), one.repository.split("/").pop() || one.repository, one.branch, [...commits, ...(one.uncommitted ? ["uncommitted changes"] : [])]);
    }
    const { branch = null, commits = 0, leftovers = null } = run.handover ?? {};
    if (branch === null && leftovers !== null) say(JSON.stringify(["leftovers", leftovers]), "", null, ["uncommitted files saved"]);
    if (branch !== null) say(JSON.stringify([branch]), branch, null, [...(commits > 0 ? [commitWords(commits)] : []), ...(leftovers === null ? [] : ["uncommitted files saved"])]);
    if (said.length > 0) out.set(run.id, { line: said.map((one) => one.line).join(" · "), title: said.map((one) => one.title).join("\n") });
  }
  return out;
}

export interface RunSums {
  runs: number;
  failed: number;
  stopped: number;
  active: number;
  finished: number;
  priced: number;
  seconds: number;
  tokens: Tokens | null;
  costUsd: number | null;
  estimatedUsd: number | null;
}

export function runSums(runs: readonly (Pick<Run, "status" | "startedAt" | "finishedAt" | "usage"> & Partial<Pick<Run, "id" | "retryOf" | "error">>)[]): RunSums {
  const sum: RunSums = { runs: runs.length, failed: 0, stopped: 0, active: 0, finished: 0, priced: 0, seconds: 0, tokens: null, costUsd: null, estimatedUsd: null };
  let ms = 0;
  let micro = 0;
  let guessed = 0;
  for (const run of runs) {
    if (run.status === "failed" && wentOn({ id: run.id ?? "", status: run.status, error: run.error ?? null }, runs, "") === null) sum.failed += 1;
    if (run.status === "cancelled") sum.stopped += 1;
    if (ACTIVE.has(run.status)) sum.active += 1;
    if (run.startedAt === null || !ENDED.has(run.status)) continue;
    sum.finished += 1;
    ms += Math.max((run.finishedAt ?? run.startedAt) - run.startedAt, 0);
    const cost = costOf(run.usage);
    if (cost !== null) {
      sum.priced += 1;
      micro += Math.round(cost.usd * 1e6);
      if (cost.estimated) guessed += Math.round(cost.usd * 1e6);
    }
    const tokens = runTokens(run);
    if (tokens === null) continue;
    const held = (sum.tokens ??= { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
    for (const { key } of TOKEN_KINDS) held[key] += tokens[key];
  }
  sum.seconds = Math.round(ms / 1000);
  if (sum.priced > 0) sum.costUsd = micro / 1e6;
  if (guessed > 0) sum.estimatedUsd = guessed / 1e6;
  return sum;
}

export const runCounts = (sum: Pick<RunSums, "failed" | "stopped" | "active">): string =>
  [sum.failed > 0 ? `${sum.failed} failed` : "", sum.stopped > 0 ? `${sum.stopped} stopped` : "", sum.active > 0 ? `${sum.active} active` : ""].filter((one) => one !== "").join(" · ");

export const cachedWords = (tokens: Tokens | null): string | null => {
  const read = tokens === null ? 0 : tokens.cacheRead;
  return tokens === null || read === 0 ? null : `${Math.round((read / totalTokens(tokens)) * 100)}% from cache`;
};

export const shortModel = (model: string): string => (model === "" ? "Model not named" : model.replace(/^claude-/, ""));

export const tokenCell = (tokens: Tokens | null): string => (tokens === null ? "—" : countWords(totalTokens(tokens)));

export interface Share {
  id: string;
  runs: number;
  tokens: Tokens | null;
  costUsd: number | null;
  estimatedUsd: number | null;
  priced: number;
  finished: number;
  share: number | null;
}

export function agentShares(runs: readonly Pick<Run, "agentId" | "status" | "startedAt" | "finishedAt" | "usage">[]): Share[] {
  const whole = runSums(runs).costUsd;
  return [...new Set(runs.map((run) => run.agentId))]
    .map((id) => {
      const sum = runSums(runs.filter((run) => run.agentId === id));
      return { id, runs: sum.runs, tokens: sum.tokens, costUsd: sum.costUsd, estimatedUsd: sum.estimatedUsd, priced: sum.priced, finished: sum.finished, share: whole === null || whole === 0 || sum.costUsd === null ? null : Math.round((sum.costUsd / whole) * 100) };
    })
    .sort((a, b) => (b.costUsd ?? -1) - (a.costUsd ?? -1) || b.runs - a.runs);
}

export function modelShares(runs: readonly Pick<Run, "status" | "startedAt" | "usage">[]): { model: string; tokens: Tokens }[] {
  const held = new Map<string, Tokens>();
  for (const run of runs) {
    if (run.startedAt === null || !ENDED.has(run.status)) continue;
    for (const one of run.usage?.models ?? []) {
      const sum = held.get(one.model) ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      for (const { key } of TOKEN_KINDS) sum[key] += one[key];
      held.set(one.model, sum);
    }
  }
  return [...held].map(([model, tokens]) => ({ model, tokens })).sort((a, b) => totalTokens(b.tokens) - totalTokens(a.tokens));
}

export function stoppedBy(runId: string, entries: readonly { type: string; kind?: string; actor?: { type: string; id: string }; data?: unknown }[]): { type: string; id: string } | null {
  for (let at = entries.length - 1; at >= 0; at -= 1) {
    const one = entries[at]!;
    if (one.type === "event" && one.kind === "run_cancelled" && (one.data as { runId?: unknown } | null)?.runId === runId) return one.actor ?? null;
  }
  return null;
}

export function runReason(run: Pick<Run, "status" | "cancelling" | "error" | "movedTo">, who: string | null, agent = "The agent", went: string | null = null, machine?: string): string | null {
  if (went !== null) return went;
  if (run.status === "failed") return runLine(run, null, agent, null, machine).words;
  if (run.status !== "cancelled") return null;
  return run.movedTo != null || who === null || droppedWords(run.error?.code, agent) !== null ? runLine(run, null, agent, null, machine).words : `Stopped by ${who}`;
}

export interface RunDay<R> {
  day: string;
  runs: R[];
  seconds: number;
  costUsd: number | null;
  estimatedUsd: number | null;
}

export function runDays<R extends Pick<Run, "status" | "startedAt" | "finishedAt" | "queuedAt" | "usage">>(runs: readonly R[], dayOf: (at: number) => string): RunDay<R>[] {
  const days = new Map<string, R[]>();
  for (const run of [...runs].sort((a, b) => (b.startedAt ?? b.queuedAt) - (a.startedAt ?? a.queuedAt))) {
    const day = dayOf(run.startedAt ?? run.queuedAt);
    days.set(day, [...(days.get(day) ?? []), run]);
  }
  return [...days].map(([day, held]) => {
    const sum = runSums(held);
    return { day, runs: held, seconds: sum.seconds, costUsd: sum.costUsd, estimatedUsd: sum.estimatedUsd };
  });
}

export type StepKind = "words" | "thinking" | "commands" | "reading" | "editing" | "other";

export const STEP_KINDS: readonly { key: StepKind; name: string }[] = [
  { key: "words", name: "Words" },
  { key: "thinking", name: "Thinking" },
  { key: "commands", name: "Commands" },
  { key: "reading", name: "Reading" },
  { key: "editing", name: "Editing" },
  { key: "other", name: "Others" },
];

const DRAWN = new Set(["permission_request", "permission_resolved", "elicitation_request", "elicitation_resolved", "plan", "file_sent", "error", "turn_end"]);

export const flatSteps = (rows: readonly TailNode[]): TailNode[] =>
  rows.flatMap((row) => {
    if (row.kind === "group") return flatSteps(row.children);
    if (row.kind === "event") return DRAWN.has(row.stored.event.type) ? [row] : [];
    return row.kind === "text" || row.kind === "tool" || row.kind === "change" ? [row] : [];
  });

export function stepKind(node: TailNode): StepKind {
  if (node.kind === "text") return node.thought ? "thinking" : "words";
  if (node.kind === "change") return "editing";
  if (node.kind !== "tool") return "other";
  if (node.toolKind === "execute") return "commands";
  if (node.toolKind === "think") return "thinking";
  if (node.toolKind === "read" || node.toolKind === "search") return "reading";
  return node.toolKind === "edit" || node.toolKind === "delete" || node.toolKind === "move" ? "editing" : "other";
}

export function stepText(node: TailNode): string {
  if (node.kind === "text") return node.text;
  if (node.kind === "change") return `${node.event.path}\n${node.event.newText}`;
  if (node.kind === "tool") {
    const { summary, detail } = toolSummary(node.rawInput, node.locations);
    const said = [node.title, summary !== null && !node.title.includes(summary) ? summary : null, detail, ...(node.output?.map(stripFence) ?? []), ...node.changes.map((one) => `${one.path}\n${one.newText}`), ...flatSteps(node.children).map(stepText)];
    return said.reduce<string[]>((held, one) => (one === null || one === "" || held.some((line) => line.includes(one)) ? held : [...held, one]), []).join("\n");
  }
  if (node.kind !== "event") return "";
  const event = node.stored.event as { message?: string; title?: string; entries?: { content: string }[]; file?: { name: string } };
  return node.heading ?? event.message ?? event.entries?.map((one) => one.content).join("\n") ?? event.file?.name ?? event.title ?? "";
}

export function findSteps(steps: readonly TailNode[], query: string, kinds: ReadonlySet<StepKind>): TailNode[] {
  const wanted = query.trim().toLowerCase();
  return steps.filter((one) => (kinds.size === 0 || kinds.has(stepKind(one))) && (wanted === "" || stepText(one).toLowerCase().includes(wanted)));
}

export const copySteps = (steps: readonly TailNode[], at: (seq: number) => number | null): string =>
  steps
    .map((one) => {
      const when = at(one.seq);
      const kind = STEP_KINDS.find((held) => held.key === stepKind(one))!.name;
      return `[${when === null ? "—" : new Date(when).toISOString()}] [${kind}] ${stepText(one)}`;
    })
    .join("\n\n");
