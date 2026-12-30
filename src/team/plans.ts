import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

import { TEAM_PLAN_PERCENT_MAX, TEAM_PLAN_TEXT_MAX, TEAM_PLAN_WINDOWS_MAX, type TeamPlan, type TeamPlanWindow } from "@reemoat/protocol";

import type { SessionRegistry } from "../registry.js";
import type { SessionRuntime } from "../runtime/types.js";

const FIRST_MS = 5_000;
const EVERY_MS = 10 * 60_000;
const GAP_MS = 60_000;
const ASK_MS = 20_000;
const LEAVE_MS = 2_000;
const LINE_MAX = 1024 * 1024;
const DAY_MIN = 24 * 60;
const WEEK_MIN = 7 * DAY_MIN;

export type PlanReading = Pick<TeamPlan, "plan" | "windows" | "credits">;
export interface PlanLaunch {
  command: string;
  env: NodeJS.ProcessEnv;
}

type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : {});
const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value.slice(0, TEAM_PLAN_TEXT_MAX) : null);
const percent = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? Math.min(TEAM_PLAN_PERCENT_MAX, Math.max(0, value)) : null);

function instant(value: unknown): number | null {
  const at = typeof value === "string" ? Date.parse(value) : typeof value === "number" ? Math.round(value * 1000) : NaN;
  return Number.isSafeInteger(at) && at >= 0 ? at : null;
}

function claudeWindow(kind: TeamPlanWindow["kind"], model: string | null, used: unknown, resets: unknown, severity: unknown): TeamPlanWindow {
  const usedPercent = percent(used);
  const status = usedPercent !== null && usedPercent >= 100 ? "rejected" : typeof severity !== "string" ? null : severity === "normal" ? "allowed" : "warning";
  return { kind, model, usedPercent, minutes: kind === "session" ? 300 : WEEK_MIN, resetsAt: instant(resets), status };
}

/** Null where the answer has no plan in it, as with an API key. */
export function claudeReading(response: unknown): PlanReading | null {
  const answer = fields(response);
  const limits = answer["rate_limits"];
  if (answer["rate_limits_available"] === false || typeof limits !== "object" || limits === null) return null;
  const windows: TeamPlanWindow[] = [];
  const listed = fields(limits)["limits"];
  if (Array.isArray(listed)) {
    for (const one of listed.map(fields)) {
      const kind = one["kind"] === "session" ? "session" : one["kind"] === "weekly_all" || one["kind"] === "weekly_scoped" ? "weekly" : null;
      const model = text(fields(fields(one["scope"])["model"])["display_name"]);
      if (kind === null || (one["kind"] === "weekly_scoped" && model === null)) continue;
      windows.push(claudeWindow(kind, model, one["percent_precise"] ?? one["percent"], one["resets_at"], one["severity"]));
    }
  } else {
    const named = [["five_hour", "session", null], ["seven_day", "weekly", null], ["seven_day_opus", "weekly", "Opus"], ["seven_day_sonnet", "weekly", "Sonnet"]] as const;
    for (const [key, kind, model] of named) {
      const one = fields(limits)[key];
      if (typeof one !== "object" || one === null) continue;
      windows.push(claudeWindow(kind, model, fields(one)["utilization"], fields(one)["resets_at"], null));
    }
  }
  if (windows.length === 0) return null;
  return { plan: text(answer["subscription_type"]), windows: windows.slice(0, TEAM_PLAN_WINDOWS_MAX), credits: null };
}

export function codexReading(result: unknown): PlanReading | null {
  const answer = fields(result);
  const byId = fields(answer["rateLimitsByLimitId"])["codex"];
  const single = fields(answer["rateLimits"]);
  const snapshot = byId !== undefined ? fields(byId) : single["limitId"] === null || single["limitId"] === "codex" ? single : {};
  const windows: TeamPlanWindow[] = [];
  for (const key of ["primary", "secondary"]) {
    const one = snapshot[key];
    if (typeof one !== "object" || one === null) continue;
    const { usedPercent, windowDurationMins, resetsAt } = fields(one);
    const minutes = typeof windowDurationMins === "number" && Number.isSafeInteger(windowDurationMins) && windowDurationMins > 0 ? windowDurationMins : null;
    const kind =
      minutes === null ? "other" : minutes <= DAY_MIN ? "session" : minutes >= 6 * DAY_MIN && minutes <= 8 * DAY_MIN ? "weekly" : minutes >= 28 * DAY_MIN && minutes <= 31 * DAY_MIN ? "monthly" : "other";
    const used = percent(usedPercent);
    windows.push({ kind, model: null, usedPercent: used, minutes, resetsAt: instant(resetsAt), status: used !== null && used >= 100 ? "rejected" : null });
  }
  if (windows.length === 0) return null;
  const credits = fields(snapshot["credits"]);
  const has = credits["hasCredits"] === true || credits["unlimited"] === true;
  return { plan: text(snapshot["planType"]), windows, credits: has ? { unlimited: credits["unlimited"] === true, balance: text(credits["balance"]) } : null };
}

interface Question {
  args: string[];
  /** With any of these set the program is not signed in to a plan, and is not asked. */
  keys: readonly string[];
  opening: unknown;
  /** A line it wrote: what to write back, the reading, or nothing yet. */
  heard(message: Fields): { write: unknown[] } | { reading: PlanReading | null } | null;
}

const QUESTIONS: Readonly<Record<string, Question>> = {
  claude: {
    args: ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--strict-mcp-config", "--setting-sources", ""],
    keys: ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX"],
    opening: { type: "control_request", request_id: "1", request: { subtype: "get_usage" } },
    heard: (message) => (message["type"] === "control_response" ? { reading: claudeReading(fields(message["response"])["response"]) } : null),
  },
  codex: {
    args: ["app-server"],
    keys: ["CODEX_API_KEY"],
    opening: { id: 1, method: "initialize", params: { clientInfo: { name: "reemoat", title: null, version: "1" }, capabilities: null } },
    heard: (message) => {
      if (message["id"] === 1) return { write: [{ method: "initialized" }, { id: 2, method: "account/rateLimits/read" }] };
      return message["id"] === 2 ? { reading: codexReading(message["result"]) } : null;
    },
  },
};

/** One short-lived process; null for anything that is not a reading. */
export function askPlan(harness: string, launch: PlanLaunch, signal: AbortSignal, timeoutMs = ASK_MS): Promise<PlanReading | null> {
  const question = QUESTIONS[harness];
  if (question === undefined || signal.aborted || question.keys.some((key) => (launch.env[key] ?? "").trim() !== "")) return Promise.resolve(null);
  return new Promise((resolve) => {
    const child = spawn(launch.command, question.args, { cwd: tmpdir(), env: launch.env, stdio: ["pipe", "pipe", "ignore"], detached: true });
    let buffered = "";
    let settled = false;
    let leave: NodeJS.Timeout | null = null;
    const kill = (): void => {
      try {
        if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
      } catch {
        // The group is already gone.
      }
    };
    const settle = (reading: PlanReading | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(limit);
      signal.removeEventListener("abort", abort);
      resolve(reading);
    };
    const abort = (): void => {
      kill();
      settle(null);
    };
    const limit = setTimeout(abort, timeoutMs);
    signal.addEventListener("abort", abort);
    const write = (message: unknown): void => void child.stdin.write(`${JSON.stringify(message)}\n`);
    child.stdin.on("error", () => {});
    child.on("error", () => settle(null));
    child.on("exit", () => {
      if (leave !== null) clearTimeout(leave);
      // Whatever it started goes with it.
      kill();
    });
    child.on("close", () => settle(null));
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      if (settled) return;
      buffered += chunk;
      if (buffered.length > LINE_MAX) return abort();
      for (let end = buffered.indexOf("\n"); end >= 0 && !settled; end = buffered.indexOf("\n")) {
        const line = buffered.slice(0, end);
        buffered = buffered.slice(end + 1);
        let message: Fields;
        try {
          message = fields(JSON.parse(line));
        } catch {
          // Not every line is the protocol's.
          continue;
        }
        const next = question.heard(message);
        if (next === null) continue;
        if ("write" in next) next.write.forEach(write);
        else {
          child.stdin.end();
          // A moment to leave by itself, in case it is writing a renewed sign-in.
          if (child.exitCode === null) leave = setTimeout(kill, LEAVE_MS);
          settle(next.reading);
        }
      }
    });
    write(question.opening);
  });
}

export interface PlansOptions {
  runtime: Pick<SessionRuntime, "availability" | "cliLaunch">;
  ask?: typeof askPlan;
  firstMs?: number;
  everyMs?: number;
  gapMs?: number;
}

export class Plans {
  private tellTo: ((snapshots: TeamPlan[]) => void) | null = null;
  private readonly timers = new Set<NodeJS.Timeout>();
  private readonly asked = new Map<string, number>();
  private readonly asking = new Set<string>();
  private readonly later = new Set<string>();
  private readonly told = new Map<string, { at: number; text: string }>();
  private readonly abort = new AbortController();
  private off: (() => void) | null = null;

  private constructor(private readonly options: PlansOptions) {}

  static start(options: PlansOptions): Plans {
    return new Plans(options);
  }

  /** The link is up: asked soon, then now and then. */
  up(listener: (snapshots: TeamPlan[]) => void): void {
    this.down();
    if (this.abort.signal.aborted) return;
    this.tellTo = listener;
    const every = this.options.everyMs ?? EVERY_MS;
    this.after(this.options.firstMs ?? FIRST_MS, () => {
      void this.askAll();
      const again = setInterval(() => void this.askAll(), every);
      again.unref();
      this.timers.add(again);
    });
  }

  down(): void {
    this.tellTo = null;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.later.clear();
    this.told.clear();
  }

  agentsChanged(): void {
    if (this.tellTo !== null) void this.askAll();
  }

  /** A turn of this program ended: its plan has moved. */
  turnEnded(harness: string): void {
    if (this.tellTo === null || QUESTIONS[harness] === undefined || this.later.has(harness)) return;
    const wait = (this.asked.get(harness) ?? -Infinity) + (this.options.gapMs ?? GAP_MS) - Date.now();
    if (wait <= 0 && !this.asking.has(harness)) return void this.askAll(harness);
    this.later.add(harness);
    this.after(Math.max(wait, 1_000), () => {
      this.later.delete(harness);
      this.turnEnded(harness);
    });
  }

  watch(registry: Pick<SessionRegistry, "list" | "get" | "watchSessions">): void {
    const offs = new Map<string, () => void>();
    const observe: Parameters<SessionRegistry["watchSessions"]>[0] = (managed) => {
      offs.get(managed.id)?.();
      offs.set(
        managed.id,
        managed.log.subscribe(({ event }) => {
          if (event.type === "turn_end") this.turnEnded(managed.agent);
        }),
      );
    };
    const unwatch = registry.watchSessions(observe);
    for (const { id } of registry.list()) {
      const managed = registry.get(id);
      if (managed !== undefined) observe(managed, "restored", null);
    }
    this.off = () => {
      unwatch();
      for (const off of offs.values()) off();
    };
  }

  close(): void {
    this.down();
    this.off?.();
    this.abort.abort();
  }

  /** When the last used-up window that covers this model resets; null where that cannot be read. */
  async resetsAt(harness: string, run: { model: string | null; env: Record<string, string> }, signal: AbortSignal): Promise<number | null> {
    const launch = await this.options.runtime.cliLaunch?.(harness);
    if (launch === undefined || launch === null || signal.aborted) return null;
    const env = { ...launch.env, ...run.env };
    const reading = await (this.options.ask ?? askPlan)(harness, { command: launch.command, env }, AbortSignal.any([this.abort.signal, signal]));
    if (reading === null) return null;
    const now = Date.now();
    // A run with its own environment may be signed in as somebody else, which is not this machine's plan.
    if (Object.keys(run.env).length === 0) this.say({ harness, observedAt: now, ...reading });
    const model = run.model?.toLowerCase() ?? "";
    const times = reading.windows
      .filter((one) => (one.status === "rejected" || (one.usedPercent ?? 0) >= 100) && (one.model === null || model.includes(one.model.toLowerCase())))
      .flatMap((one) => (one.resetsAt !== null && one.resetsAt > now ? [one.resetsAt] : []));
    return times.length === 0 ? null : Math.max(...times);
  }

  private after(ms: number, run: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      run();
    }, ms);
    timer.unref();
    this.timers.add(timer);
  }

  private async askAll(only?: string): Promise<void> {
    let offered;
    try {
      offered = await this.options.runtime.availability();
    } catch {
      // Tried again at the next turn of the clock.
      return;
    }
    const wanted = offered.filter((one) => one.available && one.loggedIn !== false && QUESTIONS[one.id] !== undefined && (only === undefined || one.id === only));
    await Promise.all(wanted.map((one) => this.askOne(one.id)));
  }

  private async askOne(harness: string): Promise<void> {
    if (this.asking.has(harness) || this.tellTo === null) return;
    this.asking.add(harness);
    this.asked.set(harness, Date.now());
    try {
      const launch = await this.options.runtime.cliLaunch?.(harness);
      if (launch === undefined || launch === null || this.tellTo === null) return;
      const reading = await (this.options.ask ?? askPlan)(harness, launch, this.abort.signal);
      if (reading !== null) this.say({ harness, observedAt: Date.now(), ...reading });
    } catch {
      // A plan that cannot be read is asked for again, and nothing else depends on it.
    } finally {
      this.asking.delete(harness);
    }
  }

  private say(snapshot: TeamPlan): void {
    if (this.tellTo === null) return;
    const text = JSON.stringify([snapshot.plan, snapshot.windows, snapshot.credits]);
    const last = this.told.get(snapshot.harness);
    // A little short of the interval, so the clock's own asking is not one short of due.
    const due = (this.options.everyMs ?? EVERY_MS) * 0.95;
    if (last !== undefined && last.text === text && snapshot.observedAt - last.at < due) return;
    this.told.set(snapshot.harness, { at: snapshot.observedAt, text });
    this.tellTo([snapshot]);
  }
}
