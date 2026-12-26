import type pg from "pg";

/** What a wake-up waits for on the pull requests linked to its task. */

export const PR_CONDITIONS = ["checks_finished", "merged", "conflicts"] as const;
export type PrCondition = (typeof PR_CONDITIONS)[number];

interface Result {
  sha: string;
  conclusion: string;
  total: number;
}

export type Results = Record<string, Result>;

const linked = async (db: pg.PoolClient, taskId: string): Promise<pg.QueryResultRow[]> =>
  (await db.query("SELECT p.* FROM pull_links l JOIN pulls p ON p.id = l.pull_id WHERE l.task_id = $1", [taskId])).rows;

/** `merged` and `conflicts` are states; `checks_finished` is an occasion, asked of `newResult`. */
export async function prHolds(db: pg.PoolClient, taskId: string, what: PrCondition): Promise<boolean> {
  if (what === "checks_finished") return false;
  return (await linked(db, taskId)).some((pull) =>
    what === "merged" ? pull.state === "merged" : (pull.state === "open" || pull.state === "draft") && pull.snapshot_sha === pull.head_sha && pull.mergeable === "conflicting",
  );
}

export async function prResults(db: pg.PoolClient, taskId: string): Promise<Results> {
  const done = (await linked(db, taskId)).filter((pull) => pull.snapshot_sha === pull.head_sha && (pull.checks?.conclusion === "passed" || pull.checks?.conclusion === "failed"));
  return Object.fromEntries(done.map((pull) => [pull.id as string, { sha: pull.head_sha as string, conclusion: pull.checks.conclusion as string, total: pull.checks.total as number }]));
}

/** A new head, another outcome or more checks than were seen. */
export function newResult(seen: Results | null, now: Results): boolean {
  return Object.entries(now).some(([id, one]) => {
    const was = seen?.[id];
    return was === undefined || was.sha !== one.sha || was.conclusion !== one.conclusion || one.total > was.total;
  });
}

/** A wake-up's condition as it stands for the clock: a result not yet seen, and why it may never come. */
export async function prState(db: pg.PoolClient, rule: pg.QueryResultRow): Promise<{ results: Results; fresh: boolean; problem: string | null }> {
  const what = rule.condition.pr as PrCondition;
  const results = what === "checks_finished" ? await prResults(db, rule.task_id) : {};
  return { results, fresh: newResult(rule.pr_seen, results), problem: await prProblem(db, rule.workspace_id, rule.task_id, what) };
}

/** A rule just made or enabled: what is finished already is seen, so only what comes after wakes. */
export async function prStarted(db: pg.PoolClient, rule: pg.QueryResultRow): Promise<pg.QueryResultRow> {
  if (rule.condition?.pr === undefined) return rule;
  const { results, problem } = await prState(db, rule);
  return (await db.query("UPDATE wakeups SET pr_seen = $2, problem = $3 WHERE id = $1 RETURNING *", [rule.id, JSON.stringify(results), problem])).rows[0];
}

/** Why waiting is in vain as things stand, or null; the wake-up stays on. */
export async function prProblem(db: pg.PoolClient, workspaceId: string, taskId: string, what: PrCondition): Promise<string | null> {
  const pulls = await linked(db, taskId);
  if (pulls.length === 0) return "no pull request is linked to this task";
  if (what === "conflicts" && pulls.every((pull) => pull.provider !== "github")) return "conflicts are known for GitHub only";
  if (what === "merged" || pulls.some((pull) => pull.snapshot_sha === pull.head_sha)) return null;
  const keys = "SELECT 1 FROM git_connections WHERE workspace_id = $1 UNION ALL SELECT 1 FROM git_installations WHERE workspace_id = $1";
  if (pulls.every((pull) => pull.provider === "github") && (await db.query(keys, [workspaceId])).rowCount === 0) return "no key to GitHub reads its checks";
  return "there is no snapshot of its checks yet";
}
