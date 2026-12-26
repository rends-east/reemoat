import type { Agent, Run, Task } from "../types";
import type { UsageApi } from "./api";
import type { PlanSnapshot } from "./plans";
import { addNumbers, dayIn, periodDates, TOKEN_KINDS, totalTokens, type DayNumbers, type Limits, type Numbers, type TaskUsage, type Tokens } from "./model";

interface World {
  agents: Agent[];
  tasks: Task[];
  runs: Run[];
  publish(event: { kind: "limits.changed"; data: Record<string, never> }): void;
  now?: () => number;
}

/** The same numbers for the same words, so that a page read again does not move. */
const roll = (words: string): number => {
  let n = 2166136261;
  for (const letter of words) n = Math.imul(n ^ letter.charCodeAt(0), 16777619) >>> 0;
  return n / 2 ** 32;
};

/** Claude tells tokens and cost; the others tell neither. */
function dayOf(agent: Agent, date: string, share: number): DayNumbers | null {
  const runs = Math.round(roll(`${agent.id} ${date}`) * 6 * share - 1);
  if (runs <= 0) return null;
  const failed = roll(`f ${agent.id} ${date}`) > 0.7 ? 1 : 0;
  const cancelled = runs > 2 && roll(`c ${agent.id} ${date}`) > 0.85 ? 1 : 0;
  const told = agent.harness === "claude" ? runs : 0;
  const k = told * (40_000 + Math.round(roll(`t ${agent.id} ${date}`) * 90_000));
  return {
    date,
    runs,
    succeeded: runs - failed - cancelled,
    failed,
    cancelled,
    seconds: runs * (200 + Math.round(roll(`s ${date}`) * 700)),
    reported: told,
    priced: told,
    tokens: told === 0 ? null : { input: Math.round(k * 0.12), output: Math.round(k * 0.08), cacheRead: k * 3, cacheWrite: Math.round(k * 0.3) },
    costUsd: told === 0 ? null : Math.round(k * 4) / 1e6,
  };
}

export function demoUsage({ agents, tasks, runs, publish, now = Date.now }: World): UsageApi {
  let limits: Limits = { atOnce: 2, perDay: null, storageBytes: 5 * 1024 ** 3 };
  const read = () => ({
    ...limits,
    used: {
      atOnce: runs.filter((run) => run.status === "claimed" || run.status === "waiting_folder" || run.status === "running").length,
      perDay: runs.filter((run) => run.startedAt !== null && run.startedAt > now() - 86_400_000).length,
      storageBytes: 148_000_000,
    },
  });
  const HOUR = 3_600_000;
  const window = (kind: "session" | "weekly", usedPercent: number, hours: number, model: string | null = null): PlanSnapshot["windows"][number] => ({
    kind, model, usedPercent, minutes: kind === "session" ? 300 : 10_080, resetsAt: now() + hours * HOUR, status: "allowed",
  });
  const plan = (machineId: string, harness: string, ago: number, windows: PlanSnapshot["windows"]): PlanSnapshot => ({ machineId, harness, observedAt: now() - ago, plan: null, windows, credits: null });
  return {
    plans: async () => ({
      plans: [
        plan("m_studio", "claude", 4 * 60_000, [window("session", 11, 3.4), window("weekly", 82, 61), window("weekly", 40, 61, "Fable")]),
        plan("m_studio", "codex", 4 * 60_000, [window("session", 93, 2.5), window("weekly", 35, 100)]),
        plan("m_attic", "claude", 9 * 24 * HOUR, [window("session", 64, -200), window("weekly", 71, 20)]),
        plan("m_mira", "claude", 2 * 60_000, [window("session", 100, 1.2), window("weekly", 58, 88)]),
      ],
    }),
    analytics: async (_w, { days, tz, projectId, machineId }) => {
      const here = agents.filter((agent) => machineId === undefined || agent.machineId === machineId);
      const share = projectId === undefined ? 1 : 0.4;
      const dates = periodDates(days, dayIn(tz, now()));
      const byAgent = new Map(here.map((agent) => [agent.id, dates.flatMap((date) => dayOf(agent, date, share) ?? [])]));
      const all = [...byAgent.values()].flat();
      const series = dates.flatMap((date): DayNumbers[] => {
        const day = all.filter((one) => one.date === date);
        return day.length === 0 ? [] : [{ date, ...addNumbers(day) }];
      });
      const totals = addNumbers(all);
      const rows = [...byAgent].filter(([, list]) => list.length > 0).map(([agentId, list]) => ({ agentId, ...addNumbers(list) }));
      const tokens = totals.tokens;
      const part = (factor: number): Tokens => Object.fromEntries(TOKEN_KINDS.map(({ key }) => [key, Math.round((tokens?.[key] ?? 0) * factor)])) as unknown as Tokens;
      const reasons = ["agent_exited", "machine_lost", "context_overflow"];
      return {
        days,
        tz,
        totals,
        series,
        agents: rows.sort((a, b) => b.runs - a.runs),
        models: tokens === null || totalTokens(tokens) === 0 ? [] : [{ harness: "claude", model: "claude-opus-5-1", ...part(0.8) }, { harness: "claude", model: "claude-sonnet-5-6", ...part(0.2) }],
        failures: reasons.map((code, at) => ({ code, runs: at === 0 ? Math.ceil(totals.failed / 2) : at === 1 ? Math.floor(totals.failed / 4) : totals.failed - Math.ceil(totals.failed / 2) - Math.floor(totals.failed / 4) })).filter((one) => one.runs > 0),
        hours: Array.from({ length: 24 }, (_, hour) => (hour < 7 ? 0 : Math.round((totals.runs / 14) * roll(`h ${hour} ${machineId ?? ""}`) * 1.6))),
      };
    },
    task: async (_w, taskId): Promise<TaskUsage> => {
      const own = runs.filter((run) => run.taskId === taskId && tasks.some((task) => task.id === taskId));
      const done = own.filter((run) => run.status === "succeeded" || run.status === "failed" || run.status === "cancelled");
      const each = done.map((run): Numbers => {
        const models = run.usage?.models ?? [];
        return {
          runs: 1, succeeded: 0, failed: 0, cancelled: 0,
          seconds: run.startedAt === null || run.finishedAt === null ? 0 : Math.round((run.finishedAt - run.startedAt) / 1000),
          reported: models.length > 0 ? 1 : 0,
          priced: run.usage?.costUsd != null ? 1 : 0,
          tokens: models.length === 0 ? null : (Object.fromEntries(TOKEN_KINDS.map(({ key }) => [key, models.reduce((sum, one) => sum + one[key], 0)])) as unknown as Tokens),
          costUsd: run.usage?.costUsd ?? null,
        };
      });
      const sum = addNumbers(each);
      const models = new Map<string, Tokens>();
      for (const one of done.flatMap((run) => run.usage?.models ?? [])) {
        const held = models.get(one.model) ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
        for (const { key } of TOKEN_KINDS) held[key] += one[key];
        models.set(one.model, held);
      }
      return { runs: own.length, finished: done.length, reported: sum.reported, priced: sum.priced, seconds: sum.seconds, tokens: sum.tokens, costUsd: sum.costUsd, models: [...models].map(([model, held]) => ({ model, tokens: held })) };
    },
    limits: async () => read(),
    setLimits: async (_w, wanted) => {
      limits = { ...wanted };
      publish({ kind: "limits.changed", data: {} });
      return read();
    },
  };
}
