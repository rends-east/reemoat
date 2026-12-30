import type pg from "pg";
import { wakeAnswer } from "./wakeups.js";
import { dispatch } from "./dispatch.js";
import type { Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { mentionsOf } from "./mentions.js";
import { longerThan } from "./text.js";
import { commentRow, writeComment } from "./thread.js";

/** What a finished run said, written on its task when the agent wrote nothing there itself. */

const ANSWER_MAX = 8_000;
const BARE = new Set(["done", "готово", "готова", "сделано", "完成", "完了"]);
const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,})/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\brt_[A-Za-z0-9_-]{16,}/g,
  /\b\d{5,}:[A-Za-z0-9_-]{30,}/g,
  /\bx(ox[abposr]|app)-[A-Za-z0-9-]{10,}/g,
];

export const masked = (text: string): string => SECRETS.reduce((read, secret) => read.replace(secret, "[secret removed]"), text);

export const bare = (text: string): boolean => BARE.has(text.trim().replace(/[\s\p{P}]+$/u, "").toLowerCase());

export async function answer(unit: Unit, run: pg.QueryResultRow, text: string, tell: Tell): Promise<void> {
  if (run.silent || text.trim() === "" || (run.trigger_id !== null && bare(text))) return;
  const spoke = await unit.db.query("SELECT 1 FROM comments WHERE run_id = $1 AND task_id = $2 AND kind <> 'progress_update' AND NOT deleted LIMIT 1", [run.id, run.task_id]);
  if (spoke.rowCount !== 0) return;
  let body = masked(text);
  if (longerThan(body, ANSWER_MAX)) body = `The answer is too long to show here. It is in the record of run ${run.id}.`;
  // A wake-up may name the thread its runs answer in.
  const under = run.trigger_id ?? (await wakeAnswer(unit.db, run)).thread;
  const trigger = under === null ? undefined : await commentRow(unit.db, under);
  const row = await writeComment(unit, run.workspace_id, {
    taskId: run.task_id,
    parent: trigger === undefined || trigger.deleted ? null : trigger,
    author: { type: "agent", id: run.agent_id },
    kind: "comment",
    text: body,
    mentions: mentionsOf(body),
    runId: run.id,
  });
  await dispatch(unit, run.workspace_id, row, tell);
}
