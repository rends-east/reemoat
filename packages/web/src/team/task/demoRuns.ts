import type { HistoryEvent, Run } from "../types";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** `?demo=1&runs=1` only: enough runs on one task to see the run log, its window and their totals. */
export function seedRuns(runs: Run[], history: (HistoryEvent & { taskId: string })[]): void {
  if (typeof window === "undefined" || !new URLSearchParams(window.location.search).has("runs")) return;
  const like = runs.find((run) => run.id === "r_fail3");
  if (like === undefined) return;
  const now = Date.now();
  const add = (id: string, agentId: string, status: Run["status"], ago: number, minutes: number | null, cost: number | null, extra: Partial<Run> = {}, model = "claude-opus-5-1"): void => {
    const started = now - ago;
    runs.push({
      ...like,
      id,
      agentId,
      status,
      error: null,
      text: null,
      queuedAt: started - 20_000,
      startedAt: status === "queued" ? null : started,
      finishedAt: minutes === null ? null : started + minutes * MINUTE,
      sessionId: status === "queued" ? null : `s_demo${id}`,
      usage: status === "queued" ? null : { models: [{ model, input: 4_000 * (minutes ?? 1), output: 1_300 * (minutes ?? 1), cacheRead: 52_000 * (minutes ?? 1), cacheWrite: 3_000 }], costUsd: cost },
      ...extra,
    });
  };
  add("r_x1", "g_reviewer", "succeeded", 30 * HOUR, 29, 0.67, { cause: "assign" }, "claude-sonnet-5-6");
  add("r_x2", "g_builder", "cancelled", 26 * HOUR, 2, null, { cause: "retry" });
  add("r_x3", "g_reviewer", "succeeded", 7 * HOUR, 1, 0.004, { cause: "status" }, "claude-sonnet-5-6");
  add("r_x4", "g_builder", "succeeded", 3 * HOUR, 18, 1.12, { cause: "child_done" });
  add("r_x5", "g_reviewer", "queued", 30_000, null, null, { cause: "comment" });
  history.push({ type: "event", id: "h_x2", taskId: like.taskId, at: now - 26 * HOUR + 2 * MINUTE, kind: "run_cancelled", actor: { type: "person", id: "Rin" }, data: { runId: "r_x2" } });
}
