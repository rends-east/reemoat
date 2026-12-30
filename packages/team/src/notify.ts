import type pg from "pg";
import type { Unit } from "./feed.js";
import { mentionsOf, type Mention } from "./mentions.js";
import { mayStart } from "./dispatch.js";
import { seenByWhom } from "./sight.js";
import { isMember, taskSquad } from "./squads.js";
import { isFinal } from "./statuses.js";

/** Who follows a task, and what each of its occasions tells whom, inside the transaction of the cause. */

export type Actor = { type: "person" | "agent" | "system"; id: string };

export type Kind =
  | "assigned"
  | "unassigned"
  | "assignee_changed"
  | "task_created"
  | "mentioned"
  | "new_comment"
  | "status_changed"
  | "priority_changed"
  | "start_date_changed"
  | "due_date_changed"
  | "task_failed"
  | "doc_mentioned"
  | "doc_comment"
  | "reaction"
  | "quick_task_done"
  | "subtasks_done"
  | "agent_question"
  | "question_follow_up";

export type Delivery = "all" | "key_updates" | "delegated";

/** The group a person mutes it by; null is always sent. */
const GROUP: Record<Kind, string | null> = {
  assigned: "assignments",
  unassigned: "assignments",
  assignee_changed: "assignments",
  task_created: "own_issues",
  mentioned: "mentions",
  new_comment: "comments",
  status_changed: "status_changes",
  priority_changed: "updates",
  start_date_changed: "updates",
  due_date_changed: "updates",
  task_failed: "agent_activity",
  doc_mentioned: "mentions",
  doc_comment: "comments",
  reaction: "reactions",
  quick_task_done: null,
  subtasks_done: "updates",
  agent_question: null,
  question_follow_up: null,
};
const LEVEL: Partial<Record<Kind, string>> = { assigned: "attention", mentioned: "attention", task_failed: "action_required", subtasks_done: "attention", agent_question: "action_required" };

export const GROUPS: Record<string, string> = {
  assignments: "all",
  status_changes: "muted",
  comments: "all",
  squad_handoffs: "muted",
  mentions: "all",
  updates: "all",
  agent_activity: "all",
  new_issues: "all",
  own_issues: "all",
  reactions: "all",
  others_issues: "key_updates",
};
export const ARCHIVE_AFTER: Record<string, boolean> = {
  auto_archive_completed: true,
  auto_archive_on_agent_trigger: true,
  auto_archive_on_comment: false,
  auto_archive_on_status: false,
  auto_archive_on_assignee: false,
  auto_archive_on_priority: false,
  auto_archive_on_project: false,
  auto_archive_on_dates: false,
  auto_archive_on_labels: false,
};

export const ACTIVE_MAX = 2_000;
const NOTICES_MAX = 100;

/** Whether the task's status hands it back to people. */
const returned = (task: pg.QueryResultRow): boolean => isFinal(task.category) || (task.category === "started" && task.status !== "in_progress");

const said = new WeakMap<Unit, Set<string>>();

/** A hint to read again, to each person once in a write. */
export async function hint(unit: Unit, workspaceId: string, kind: "inbox.changed" | "unread.changed", taskId: string | null, project: string | null | undefined, users: string[], docId?: string, autopilotId?: string, agentId?: string): Promise<void> {
  let done = said.get(unit);
  if (done === undefined) said.set(unit, (done = new Set()));
  const about = docId ?? autopilotId ?? agentId ?? taskId;
  const fresh = users.filter((user) => !done.has(`${kind} ${user} ${about}`));
  for (const user of fresh) done.add(`${kind} ${user} ${about}`);
  const data = docId !== undefined ? { taskId: null, docId } : autopilotId !== undefined ? { taskId: null, autopilotId } : agentId !== undefined ? { taskId: null, agentId } : { taskId };
  if (fresh.length > 0) await unit.emitTo(workspaceId, kind, data, fresh, project === undefined ? {} : { project });
}

export const subscribersChanged = (unit: Unit, task: pg.QueryResultRow): Promise<void> =>
  unit.emit(task.workspace_id, "subscribers.changed", { taskId: task.id }, { project: task.project_id });

/** Follows of its own accord: an earlier reason stays, and who left is left alone. A new task's followers are news with it. */
export async function follow(unit: Unit, task: pg.QueryResultRow, users: string[], reason: "creator" | "assignee" | "mentioned" | "commenter" | "delegated", isNew = false): Promise<void> {
  if (users.length === 0) return;
  // Who left a whole subtree is not brought back into its later subtasks by their agents' work.
  const left =
    reason === "delegated"
      ? "AND NOT EXISTS (WITH RECURSIVE above(id) AS (SELECT parent_id FROM tasks WHERE id = $2 AND parent_id IS NOT NULL " +
        "UNION SELECT t.parent_id FROM above a JOIN tasks t ON t.id = a.id WHERE t.parent_id IS NOT NULL) " +
        "SELECT 1 FROM above a JOIN subscriptions x ON x.task_id = a.id WHERE x.user_id = m.user_id AND x.subtree)"
      : "";
  const changed = await unit.db.query(
    "INSERT INTO subscriptions AS s (workspace_id, task_id, user_id, reason) " +
      `SELECT $1, $2, m.user_id, $4 FROM members m WHERE m.workspace_id = $1 AND m.user_id = ANY($3) ${left} ` +
      "ON CONFLICT (task_id, user_id) DO UPDATE SET reason = CASE WHEN s.reason IS NULL OR s.reason = 'delegated' THEN EXCLUDED.reason ELSE s.reason END, " +
      "unsubscribed = false, subtree = false " +
      "WHERE (NOT s.unsubscribed AND s.reason = 'delegated' AND EXCLUDED.reason <> 'delegated') OR (s.subtree AND EXCLUDED.reason IN ('commenter', 'assignee', 'mentioned'))",
    [task.workspace_id, task.id, users, reason],
  );
  if (changed.rowCount !== 0 && !isNew) await subscribersChanged(unit, task);
}

export interface Follower {
  userId: string;
  reason: string;
  delivery: Delivery;
}

export async function followers(db: pg.PoolClient, task: pg.QueryResultRow): Promise<Follower[]> {
  const owner = task.agent_id === null ? null : (await db.query("SELECT h.owner_id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1", [task.agent_id])).rows[0]?.owner_id;
  const nobodys = task.agent_id === null && task.person_id === null;
  const { rows } = await db.query(
    "SELECT s.user_id, s.reason, p.data FROM subscriptions s LEFT JOIN preferences p ON p.workspace_id = s.workspace_id AND p.user_id = s.user_id " +
      "WHERE s.task_id = $1 AND NOT s.unsubscribed " +
      // Whoever follows the project follows each of its tasks, until they say otherwise of one.
      "UNION ALL SELECT f.user_id, 'project', NULL FROM project_followers f WHERE f.project_id = $2 AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.task_id = $1 AND s.user_id = f.user_id) " +
      "ORDER BY 1",
    [task.id, task.project_id],
  );
  return rows.map((row) => {
    const mine = nobodys || task.person_id === row.user_id || owner === row.user_id;
    let delivery: Delivery = "key_updates";
    if (row.reason === "manual" || row.reason === "project" || mine) delivery = "all";
    else if (row.reason === "delegated") delivery = "delegated";
    else if (row.data?.others_issues === "all") delivery = "all";
    return { userId: row.user_id, reason: row.reason, delivery };
  });
}

/** `replies` are those who wrote in the thread the comment answers. */
function takes(one: Follower, kind: Kind, back = false, replies: ReadonlySet<string> = new Set()): boolean {
  if (one.delivery === "all") return true;
  const returns = kind === "status_changed" && back;
  if (kind === "mentioned" || returns) return true;
  if (one.delivery === "delegated") return kind === "new_comment" || kind === "task_failed";
  return kind === "new_comment" && replies.has(one.userId);
}

export interface Notice {
  kind: Kind | "snoozed";
  actor: Actor;
  commentId?: string;
  runId?: string;
  details?: { from: unknown; to: unknown };
  /** Ends a snooze. */
  wakes?: boolean;
  /** Sent whatever is muted. */
  always?: boolean;
  /** Muted by another group than the kind's own. */
  group?: string;
}

/**
 * One occasion for many people, in a fixed number of queries. Whoever does not see the task, mutes it or did it
 * themselves is passed over without a word; answers who was told.
 */
export async function tell(unit: Unit, task: pg.QueryResultRow, users: string[], notice: Notice): Promise<string[]> {
  const wanted = [...new Set(users)].filter((user) => !(notice.actor.type === "person" && notice.actor.id === user));
  if (wanted.length === 0) return [];
  const seers = await seenByWhom(unit.db, task.workspace_id, task.project_id, wanted);
  const group = notice.kind === "snoozed" || notice.always === true ? null : (notice.group ?? GROUP[notice.kind]);
  const told = group === null ? seers : await unmuted(unit.db, task.workspace_id, group, seers);
  if (told.length === 0) return [];
  const now = Date.now();
  await unit.db.query(
    "INSERT INTO inbox AS i (workspace_id, task_id, user_id, sort_at) SELECT $1, $2, u, $4 FROM unnest($3::text[]) u " +
      "ON CONFLICT (task_id, user_id) DO UPDATE SET unread = true, archived_at = NULL, sort_at = $4, " +
      "snoozed_until = CASE WHEN $5 OR i.snoozed_until <= $4 THEN NULL ELSE i.snoozed_until END",
    [task.workspace_id, task.id, told, now, notice.wakes === true],
  );
  await unit.db.query(
    "INSERT INTO notices (workspace_id, task_id, user_id, kind, level, actor_type, actor_id, at, comment_id, run_id, details) " +
      "SELECT $1, $2, u, $4, $5, $6, $7, $8, $9, $10, $11 FROM unnest($3::text[]) u",
    [
      task.workspace_id,
      task.id,
      told,
      notice.kind,
      (notice.kind === "snoozed" ? undefined : LEVEL[notice.kind]) ?? "info",
      notice.actor.type,
      notice.actor.id,
      now,
      notice.commentId ?? null,
      notice.runId ?? null,
      notice.details === undefined ? null : JSON.stringify(notice.details),
    ],
  );
  await trim(unit.db, task.id, told);
  await bound(unit, task.workspace_id, told);
  await hint(unit, task.workspace_id, "inbox.changed", task.id, task.project_id, told);
  return told;
}

async function unmuted(db: pg.PoolClient, workspaceId: string, group: string, users: string[]): Promise<string[]> {
  const { rows } = await db.query("SELECT user_id, data FROM preferences WHERE workspace_id = $1 AND user_id = ANY($2)", [workspaceId, users]);
  const kept = new Map(rows.map((row) => [row.user_id as string, row.data[group] as string | undefined]));
  return users.filter((user) => (kept.get(user) ?? GROUPS[group]) !== "muted");
}

/** Of `users`, those who asked to hear a squad's work step by step. */
async function wantsHandoffs(db: pg.PoolClient, workspaceId: string, users: string[]): Promise<string[]> {
  const { rows } = await db.query("SELECT user_id FROM preferences WHERE workspace_id = $1 AND user_id = ANY($2) AND data->>'squad_handoffs' = 'all'", [workspaceId, users]);
  return rows.map((row) => row.user_id as string);
}

/** Whether a failed run is its squad leader's to put right, so that people need not hear of it. */
async function leaderMends(db: pg.PoolClient, task: pg.QueryResultRow, runId: string): Promise<boolean> {
  const squad = await taskSquad(db, task.id);
  const run = (await db.query("SELECT agent_id, started_by, wake FROM runs WHERE id = $1", [runId])).rows[0];
  if (squad === undefined || run === undefined || run.wake || run.agent_id === squad.leader_id || !(await isMember(db, squad.id, run.agent_id))) return false;
  return !("reason" in (await mayStart(db, task.workspace_id, squad.leader_id, run.started_by, task.project_id)));
}

const DOC_EXCERPT = 500;
const DOC_QUOTE = 200;

const flat = (text: string, max: number): string => [...text.replace(/\[([^\]]*)\]\(mention:\/\/[^)]*\)/g, "$1").replace(/\s+/g, " ").trim()].slice(0, max).join("");

/** A comment on a document: whom it mentions, then who wrote in its thread; a private one tells its owner alone. */
export async function docCommented(unit: Unit, doc: pg.QueryResultRow, comment: pg.QueryResultRow): Promise<void> {
  const workspaceId = doc.workspace_id as string;
  const thread = comment.parent_id ?? comment.id;
  const { personal, everybody } = await named(unit.db, workspaceId, mentionsOf(comment.text));
  const wrote = await unit.db.query("SELECT DISTINCT by_id FROM doc_comments WHERE (id = $1 OR parent_id = $1) AND id <> $2 AND by_type = 'person'", [thread, comment.id]);
  const mentioned = [...personal, ...everybody];
  const others = (wrote.rows.map((row) => row.by_id as string)).filter((user) => !mentioned.includes(user));
  const top = (await unit.db.query("SELECT quote FROM doc_comments WHERE id = $1", [thread])).rows[0];
  const details = { title: doc.title, excerpt: flat(comment.text, DOC_EXCERPT), quote: flat(top?.quote ?? "", DOC_QUOTE), commentId: comment.id };
  for (const [kind, users] of [["doc_mentioned", mentioned], ["doc_comment", others]] as const) {
    const wanted = [...new Set(users)].filter((user) => !(comment.by_type === "person" && comment.by_id === user) && (doc.visibility === "workspace" || doc.owner_id === user));
    if (wanted.length === 0) continue;
    const members = await unit.db.query("SELECT user_id FROM members WHERE workspace_id = $1 AND user_id = ANY($2) AND role <> 'guest'", [workspaceId, wanted]);
    const told = await unmuted(unit.db, workspaceId, GROUP[kind] as string, members.rows.map((row) => row.user_id as string));
    if (told.length === 0) continue;
    const now = Date.now();
    await unit.db.query(
      "INSERT INTO inbox AS i (workspace_id, task_id, doc_id, user_id, sort_at) SELECT $1, $2, $2, u, $4 FROM unnest($3::text[]) u " +
        "ON CONFLICT (task_id, user_id) DO UPDATE SET unread = true, archived_at = NULL, sort_at = $4, snoozed_until = CASE WHEN $5 OR i.snoozed_until <= $4 THEN NULL ELSE i.snoozed_until END",
      [workspaceId, doc.id, told, now, kind === "doc_mentioned"],
    );
    await unit.db.query(
      "INSERT INTO notices (workspace_id, task_id, doc_id, user_id, kind, level, actor_type, actor_id, at, comment_id, details) " +
        "SELECT $1, $2, $2, u, $4, 'info', $5, $6, $7, $8, $9 FROM unnest($3::text[]) u",
      [workspaceId, doc.id, told, kind, comment.by_type, comment.by_id, now, comment.id, JSON.stringify(details)],
    );
    await trim(unit.db, doc.id, told);
    await bound(unit, workspaceId, told);
    await hint(unit, workspaceId, "inbox.changed", null, undefined, told, doc.id);
  }
}

/** An owner let themselves into a private project: those who were in it hear of it, whatever they mute. */
export async function ownerJoined(unit: Unit, workspaceId: string, project: { id: string; name: string }, people: string[], owner: string): Promise<void> {
  const { rows } = await unit.db.query("SELECT user_id FROM members WHERE workspace_id = $1 AND user_id = ANY($2) AND user_id <> $3", [workspaceId, people, owner]);
  const told = rows.map((row) => row.user_id as string);
  if (told.length === 0) return;
  const now = Date.now();
  await unit.db.query(
    "INSERT INTO inbox AS i (workspace_id, task_id, project_id, user_id, sort_at) SELECT $1, $2, $2, u, $4 FROM unnest($3::text[]) u " +
      "ON CONFLICT (task_id, user_id) DO UPDATE SET unread = true, archived_at = NULL, sort_at = $4, snoozed_until = NULL",
    [workspaceId, project.id, told, now],
  );
  await unit.db.query(
    "INSERT INTO notices (workspace_id, task_id, project_id, user_id, kind, level, actor_type, actor_id, at, details) " +
      "SELECT $1, $2, $2, u, 'project_owner_joined', 'info', 'person', $4, $5, $6 FROM unnest($3::text[]) u",
    [workspaceId, project.id, told, owner, now, JSON.stringify({ title: project.name })],
  );
  await trim(unit.db, project.id, told);
  await bound(unit, workspaceId, told);
  await hint(unit, workspaceId, "inbox.changed", null, undefined, told);
}

export async function forgetProject(unit: Unit, workspaceId: string, projectId: string): Promise<void> {
  await unit.db.query("DELETE FROM notices WHERE task_id = $1", [projectId]);
  const { rows } = await unit.db.query("DELETE FROM inbox WHERE task_id = $1 RETURNING user_id", [projectId]);
  await hint(unit, workspaceId, "inbox.changed", null, undefined, rows.map((row) => row.user_id as string));
}

/** The notices and rows of documents that are gone. */
export async function forgetDocs(unit: Unit, workspaceId: string, docIds: string[]): Promise<void> {
  await unit.db.query("DELETE FROM notices WHERE task_id = ANY($1)", [docIds]);
  const { rows } = await unit.db.query("DELETE FROM inbox WHERE task_id = ANY($1) RETURNING task_id, user_id", [docIds]);
  for (const row of rows) await hint(unit, workspaceId, "inbox.changed", null, undefined, [row.user_id], row.task_id);
}

async function trim(db: pg.PoolClient, about: string, users: string[]): Promise<void> {
  await db.query(
    "DELETE FROM notices WHERE ord IN (SELECT ord FROM (SELECT ord, row_number() OVER (PARTITION BY user_id ORDER BY ord DESC) AS place " +
      "FROM notices WHERE task_id = $1 AND user_id = ANY($2)) x WHERE place > $3)",
    [about, users, NOTICES_MAX],
  );
}

/** The oldest active rows past the limit are archived; sleeping and unseen ones are not counted. */
async function bound(unit: Unit, workspaceId: string, users: string[]): Promise<void> {
  const over = await unit.db.query(
    "SELECT user_id FROM inbox WHERE workspace_id = $1 AND user_id = ANY($2) AND archived_at IS NULL GROUP BY user_id HAVING count(*) > $3",
    [workspaceId, users, ACTIVE_MAX],
  );
  for (const { user_id: user } of over.rows) {
    const { rows } = await unit.db.query("SELECT i.task_id, i.doc_id, t.project_id FROM inbox i LEFT JOIN tasks t ON t.id = i.task_id " +
      "WHERE i.workspace_id = $1 AND i.user_id = $2 AND i.archived_at IS NULL AND (i.snoozed_until IS NULL OR i.snoozed_until <= $3) ORDER BY i.sort_at DESC, i.task_id",
      [workspaceId, user, Date.now()]);
    const projects = [...new Set(rows.map((row) => row.project_id as string | null))];
    const sees = new Set<string | null>();
    for (const project of projects) if ((await seenByWhom(unit.db, workspaceId, project, [user])).length > 0) sees.add(project);
    // A document's row counts for every member who may see documents.
    const gone = rows.filter((row) => (row.doc_id === null ? sees.has(row.project_id) : true)).slice(ACTIVE_MAX).map((row) => row.task_id);
    if (gone.length === 0) continue;
    await unit.db.query("UPDATE inbox SET archived_at = $3, snoozed_until = NULL WHERE user_id = $1 AND task_id = ANY($2)", [user, gone, Date.now()]);
    await hint(unit, workspaceId, "inbox.changed", null, undefined, [user]);
  }
}

/** Those a text names as people; `all` is every member, who are neither subscribed nor woken. */
async function named(db: pg.PoolClient, workspaceId: string, mentions: Mention[]): Promise<{ personal: string[]; everybody: string[] }> {
  const personal = mentions.filter((one) => one.type === "member").map((one) => one.id);
  if (!mentions.some((one) => one.type === "all")) return { personal, everybody: [] };
  const { rows } = await db.query("SELECT user_id FROM members WHERE workspace_id = $1", [workspaceId]);
  return { personal, everybody: rows.map((row) => row.user_id as string).filter((user) => !personal.includes(user)) };
}

async function mention(unit: Unit, task: pg.QueryResultRow, mentions: Mention[], actor: Actor, commentId?: string, isNew = false): Promise<string[]> {
  if (mentions.length === 0) return [];
  const { personal, everybody } = await named(unit.db, task.workspace_id, mentions);
  await follow(unit, task, personal, "mentioned", isNew);
  const base = { kind: "mentioned" as const, actor, ...(commentId === undefined ? {} : { commentId }) };
  return [...(await tell(unit, task, personal, { ...base, wakes: true })), ...(await tell(unit, task, everybody, base))];
}

/** A task has just been made; `runFor` is whose name the agent making it ran in. */
export async function created(unit: Unit, task: pg.QueryResultRow, actor: Actor, runFor: string | null): Promise<void> {
  await follow(unit, task, [task.created_by], runFor === null ? "creator" : "delegated", true);
  let assigned: string[] = [];
  if (task.person_id !== null) {
    await follow(unit, task, [task.person_id], "assignee", true);
    assigned = await tell(unit, task, [task.person_id], { kind: "assigned", actor, wakes: true });
  }
  const mentioned = await mention(unit, task, mentionsOf(task.description), actor, undefined, true);
  await inYourName(unit, task, actor, runFor, assigned);
  if (task.project_id === null) return;
  // Whoever follows the project hears of its new task once, and its author not at all.
  const { rows } = await unit.db.query("SELECT user_id FROM project_followers WHERE project_id = $1", [task.project_id]);
  const told = new Set([...assigned, ...mentioned, task.created_by, runFor]);
  const followers = rows.map((row) => row.user_id as string).filter((user) => !told.has(user));
  await tell(unit, task, followers, { kind: "task_created", actor, group: "new_issues", details: { from: null, to: "project" } });
}

async function inYourName(unit: Unit, task: pg.QueryResultRow, actor: Actor, runFor: string | null, assigned: string[]): Promise<void> {
  if (runFor === null || assigned.includes(runFor)) return;
  const above = task.parent_id === null ? null : await unit.db.query("SELECT 1 FROM subscriptions WHERE task_id = $1 AND user_id = $2 AND NOT unsubscribed", [task.parent_id, runFor]);
  if (above === null || above.rowCount === 0) await tell(unit, task, [runFor], { kind: "task_created", actor });
}

/** A task has been changed from `before` to `after`, both rows of it. */
export async function changed(unit: Unit, before: pg.QueryResultRow, after: pg.QueryResultRow, actor: Actor): Promise<void> {
  if (after.description !== before.description) {
    const old = new Set(mentionsOf(before.description).map((one) => `${one.type} ${one.id}`));
    await mention(unit, after, mentionsOf(after.description).filter((one) => !old.has(`${one.type} ${one.id}`)), actor);
  }
  if (after.person_id !== before.person_id || after.agent_id !== before.agent_id) {
    const told: string[] = [];
    if (after.person_id !== before.person_id) {
      if (after.person_id !== null) {
        await follow(unit, after, [after.person_id], "assignee");
        told.push(after.person_id);
        await tell(unit, after, [after.person_id], { kind: "assigned", actor, wakes: true });
      }
      if (before.person_id !== null) {
        told.push(before.person_id);
        await tell(unit, after, [before.person_id], { kind: "unassigned", actor });
      }
    }
    await subscribers(unit, after, { kind: "assignee_changed", actor, details: { from: before.person_id ?? before.agent_id, to: after.person_id ?? after.agent_id } }, told);
  }
  if (after.status !== before.status) {
    if (after.status === "in_review" || isFinal(after.category)) await retireFailures(unit, after);
    const details = { from: before.status, to: after.status };
    const list = await followers(unit.db, after);
    const users = list.filter((one) => takes(one, "status_changed", returned(after))).map((one) => one.userId);
    if (after.parent_id !== null) {
      const parent = (await unit.db.query("SELECT * FROM tasks WHERE id = $1", [after.parent_id])).rows[0];
      const here = new Set(list.map((one) => one.userId));
      users.push(...(await followers(unit.db, parent)).filter((one) => !here.has(one.userId) && takes(one, "status_changed", returned(after))).map((one) => one.userId));
    }
    await tell(unit, after, users, { kind: "status_changed", actor, details });
  }
  const dated: [Kind, string][] = [
    ["priority_changed", "priority"],
    ["start_date_changed", "start_on"],
    ["due_date_changed", "due_on"],
  ];
  for (const [kind, column] of dated) {
    if (after[column] !== before[column]) await subscribers(unit, after, { kind, actor, details: { from: before[column], to: after[column] } });
  }
}

async function subscribers(unit: Unit, task: pg.QueryResultRow, notice: Notice & { kind: Kind }, except: string[] = []): Promise<string[]> {
  const users = (await followers(unit.db, task)).filter((one) => !except.includes(one.userId) && takes(one, notice.kind)).map((one) => one.userId);
  return tell(unit, task, users, notice);
}

/** A failure is over once the task is handed back: its notices show no more, and a row left with none is put away. */
async function retireFailures(unit: Unit, task: pg.QueryResultRow): Promise<void> {
  const { rows } = await unit.db.query("UPDATE notices SET retired = true WHERE task_id = $1 AND kind = 'task_failed' AND NOT retired RETURNING user_id", [task.id]);
  if (rows.length === 0) return;
  const users = [...new Set(rows.map((row) => row.user_id as string))];
  await unit.db.query(
    "UPDATE inbox i SET archived_at = $3, snoozed_until = NULL WHERE i.task_id = $1 AND i.user_id = ANY($2) AND i.archived_at IS NULL " +
      "AND NOT EXISTS (SELECT 1 FROM notices n WHERE n.task_id = i.task_id AND n.user_id = i.user_id AND NOT n.retired)",
    [task.id, users, Date.now()],
  );
  await hint(unit, task.workspace_id, "inbox.changed", task.id, task.project_id, users);
}

/** Those who wrote in the thread a comment answers. */
async function repliers(db: pg.PoolClient, comment: pg.QueryResultRow): Promise<Set<string>> {
  if (comment.parent_id === null) return new Set();
  const { rows } = await db.query("SELECT DISTINCT author_id FROM comments WHERE top_id = $1 AND id <> $2 AND author_type = 'person'", [comment.top_id, comment.id]);
  return new Set(rows.map((row) => row.author_id as string));
}

const taskRow = async (db: pg.PoolClient, taskId: string): Promise<pg.QueryResultRow | undefined> => (await db.query("SELECT * FROM tasks WHERE id = $1", [taskId])).rows[0];

/** A comment has just been written, by anybody. */
export async function commented(unit: Unit, comment: pg.QueryResultRow): Promise<void> {
  const task = (await taskRow(unit.db, comment.task_id)) as pg.QueryResultRow;
  const actor: Actor = { type: comment.author_type, id: comment.author_id };
  if (comment.author_type === "system") return systemSaid(unit, task, comment);
  if (comment.author_type === "person") {
    await follow(unit, task, [comment.author_id], "commenter");
    const mentioned = await mention(unit, task, comment.mentions as Mention[], actor, comment.id);
    const replies = await repliers(unit.db, comment);
    const users = (await followers(unit.db, task)).filter((one) => !mentioned.includes(one.userId) && takes(one, "new_comment", false, replies)).map((one) => one.userId);
    await tell(unit, task, users, { kind: "new_comment", actor, commentId: comment.id });
    return;
  }
  if (comment.question != null) await askedWhom(unit, task, comment, actor);
  else await mention(unit, task, comment.mentions as Mention[], actor, comment.id);
  // Its own task's work is not over until the runs are; a word on another task is said at once.
  const here = await unit.db.query("SELECT 1 FROM runs WHERE id = $1 AND task_id = $2", [comment.run_id, task.id]);
  if (here.rowCount === 0) return void (await answered(unit, task, comment, null));
  // Whoever follows squads' work closely hears each word as it is said.
  const close = await wantsHandoffs(unit.db, task.workspace_id, (await followers(unit.db, task)).filter((one) => takes(one, "new_comment")).map((one) => one.userId));
  const already = await unit.db.query("SELECT user_id FROM notices WHERE comment_id = $1", [comment.id]);
  await tell(unit, task, close.filter((user) => !already.rows.some((row) => row.user_id === user)), { kind: "new_comment", actor, commentId: comment.id });
  await unit.db.query(
    "INSERT INTO pending_answers (task_id, workspace_id, comment_id) VALUES ($1, $2, $3) ON CONFLICT (task_id) DO UPDATE SET comment_id = $3",
    [task.id, task.workspace_id, comment.id],
  );
  unit.defer(`answer ${task.id}`, () => settle(unit, task.id));
}

/** Who a question waits for: the first of these that names somebody; who cannot see the task gets nothing, and nobody instead. */
async function askedWhom(unit: Unit, task: pg.QueryResultRow, comment: pg.QueryResultRow, actor: Actor): Promise<void> {
  const users = await firstNamed(unit.db, task, comment);
  await follow(unit, task, (await named(unit.db, task.workspace_id, comment.mentions as Mention[])).personal, "mentioned");
  await tell(unit, task, users, { kind: "agent_question", actor, commentId: comment.id, always: true, wakes: true });
}

async function firstNamed(db: pg.PoolClient, task: pg.QueryResultRow, comment: pg.QueryResultRow): Promise<string[]> {
  const { personal, everybody } = await named(db, task.workspace_id, comment.mentions as Mention[]);
  if (personal.length + everybody.length > 0) return [...personal, ...everybody];
  const parent = (await db.query("SELECT author_id FROM comments WHERE id = $1 AND author_type = 'person'", [comment.parent_id])).rows[0];
  if (parent !== undefined) return [parent.author_id];
  const run = (await db.query("SELECT started_by FROM runs WHERE id = $1", [comment.run_id])).rows[0];
  // The first firing behind the run, through whatever handed the work on.
  const fired = (
    await db.query(
      "WITH RECURSIVE up (by_run, fire_id, n) AS (SELECT by_run, fire_id, 1 FROM runs WHERE id = $1 UNION ALL SELECT r.by_run, r.fire_id, up.n + 1 FROM runs r JOIN up ON r.id = up.by_run WHERE up.n < 100) " +
        "SELECT g.created_by FROM up JOIN firings f ON f.id = up.fire_id LEFT JOIN triggers g ON g.id = f.trigger_id LIMIT 1",
      [comment.run_id],
    )
  ).rows[0];
  if (fired === undefined && run?.started_by != null) return [run.started_by];
  return [task.person_id ?? task.created_by ?? fired?.created_by ?? run?.started_by].filter((one) => one != null);
}

const ASKING = "task_id = $1 AND comment_id = $2 AND kind = 'agent_question'";

/** A question answered, deleted or, with `dismisser`, dismissed: its notices stop waiting. */
export async function questionClosed(unit: Unit, task: pg.QueryResultRow, commentId: string, dismisser?: string): Promise<void> {
  const asked = [task.id, commentId];
  const told = (await unit.db.query(`SELECT user_id, ord FROM notices WHERE ${ASKING} AND NOT retired`, asked)).rows;
  if (told.length === 0) return;
  const users = told.map((row) => row.user_id as string);
  if (dismisser === undefined) {
    const now = Date.now();
    // The row is archived only where the question is its newest notice and no other one is open.
    const gone = await unit.db.query(
      "UPDATE inbox i SET archived_at = $3, snoozed_until = NULL FROM notices q WHERE q.task_id = $1 AND q.comment_id = $2 AND q.kind = 'agent_question' AND NOT q.retired " +
        "AND i.task_id = q.task_id AND i.user_id = q.user_id AND i.archived_at IS NULL AND NOT EXISTS (SELECT 1 FROM notices m WHERE m.task_id = q.task_id AND m.user_id = q.user_id AND NOT m.retired AND m.comment_id IS DISTINCT FROM q.comment_id AND (m.ord > q.ord OR m.kind = 'agent_question')) " +
        "RETURNING i.user_id",
      [...asked, now],
    );
    await unit.db.query(
      `UPDATE notices SET retired = true, details = CASE WHEN user_id = ANY($3) THEN json_build_object('shelvedAt', $4::bigint) ELSE details END WHERE ${ASKING} AND NOT retired`,
      [...asked, gone.rows.map((row) => row.user_id as string), now],
    );
  } else {
    // Who had archived it keeps it there; a row still out becomes a reminder.
    await unit.db.query(
      `UPDATE notices n SET retired = true WHERE ${ASKING} AND NOT retired AND EXISTS (SELECT 1 FROM inbox i WHERE i.task_id = n.task_id AND i.user_id = n.user_id AND i.archived_at IS NOT NULL)`,
      asked,
    );
    await unit.db.query(`UPDATE notices SET kind = 'question_follow_up', level = 'info' WHERE ${ASKING} AND NOT retired`, asked);
    await unit.db.query(
      "UPDATE inbox i SET unread = false, read_to = (SELECT max(ord) FROM notices n WHERE n.task_id = i.task_id AND n.user_id = i.user_id) WHERE i.task_id = $1 AND i.user_id = $3 AND i.archived_at IS NULL " +
        "AND NOT EXISTS (SELECT 1 FROM notices n WHERE n.task_id = i.task_id AND n.user_id = i.user_id AND NOT n.retired AND n.ord > i.read_to AND n.comment_id IS DISTINCT FROM $2)",
      [...asked, dismisser],
    );
  }
  await hint(unit, task.workspace_id, "inbox.changed", task.id, task.project_id, users);
}

/** The answer is gone: the notices wait again, unread as they were. */
export async function questionReopened(unit: Unit, task: pg.QueryResultRow, commentId: string): Promise<void> {
  const asked = [task.id, commentId];
  await unit.db.query(
    "UPDATE inbox i SET archived_at = NULL FROM notices q WHERE q.task_id = $1 AND q.comment_id = $2 AND q.kind = 'agent_question' AND i.task_id = q.task_id AND i.user_id = q.user_id " +
      "AND i.archived_at = (q.details->>'shelvedAt')::bigint",
    asked,
  );
  const back = await unit.db.query(`UPDATE notices SET retired = false, details = NULL WHERE ${ASKING} AND retired RETURNING user_id`, asked);
  await hint(unit, task.workspace_id, "inbox.changed", task.id, task.project_id, back.rows.map((row) => row.user_id as string));
}

/** Mentions added by an edit. */
export async function edited(unit: Unit, before: pg.QueryResultRow, after: pg.QueryResultRow): Promise<void> {
  const old = new Set((before.mentions as Mention[]).map((one) => `${one.type} ${one.id}`));
  const fresh = (after.mentions as Mention[]).filter((one) => !old.has(`${one.type} ${one.id}`));
  if (fresh.length === 0) return;
  await mention(unit, (await taskRow(unit.db, after.task_id)) as pg.QueryResultRow, fresh, { type: after.author_type, id: after.author_id }, after.id);
}

async function systemSaid(unit: Unit, task: pg.QueryResultRow, comment: pg.QueryResultRow): Promise<void> {
  const { code, runId } = comment.system as { code: string; runId?: string };
  if (code !== "run_failed" && code !== "delegated_gave_up") return;
  const run = (await unit.db.query("SELECT agent_id, started_by FROM runs WHERE id = $1", [runId])).rows[0];
  const actor: Actor = run === undefined ? { type: "system", id: "system" } : { type: "agent", id: run.agent_id };
  const notice = { kind: "task_failed" as const, actor, wakes: true, ...(runId === undefined ? {} : { runId }) };
  if (code === "run_failed" && runId !== undefined && (await leaderMends(unit.db, task, runId))) {
    const users = (await followers(unit.db, task)).filter((one) => takes(one, "task_failed")).map((one) => one.userId);
    await tell(unit, task, await wantsHandoffs(unit.db, task.workspace_id, users), notice);
  } else if (code === "run_failed") {
    const told = await subscribers(unit, task, notice);
    // Who started it hears of it too, whosever agent it was; a retry to come has written no line yet.
    const starter = run?.started_by as string | undefined;
    if (starter === undefined || told.includes(starter)) return;
    const muted = await unit.db.query("SELECT 1 FROM subscriptions WHERE task_id = $1 AND user_id = $2 AND unsubscribed", [task.id, starter]);
    const member = await unit.db.query("SELECT 1 FROM members WHERE workspace_id = $1 AND user_id = $2", [task.workspace_id, starter]);
    if (muted.rowCount === 0 && member.rowCount !== 0) await tell(unit, task, [starter], notice);
  } else await tell(unit, task, [run?.started_by ?? task.created_by], { ...notice, always: true });
}

async function mark(unit: Unit, task: pg.QueryResultRow, users: string[]): Promise<void> {
  if (users.length === 0) return;
  const { rows } = await unit.db.query(
    "INSERT INTO task_marks (workspace_id, task_id, user_id) SELECT $1, $2, u FROM unnest($3::text[]) u ON CONFLICT DO NOTHING RETURNING user_id",
    [task.workspace_id, task.id, users],
  );
  await hint(unit, task.workspace_id, "unread.changed", task.id, task.project_id, rows.map((row) => row.user_id as string));
}

/** The agent's answer reaches the followers, and who asked for the work whatever they follow. */
async function answered(unit: Unit, task: pg.QueryResultRow, comment: pg.QueryResultRow, asker: string | null): Promise<void> {
  const replies = await repliers(unit.db, comment);
  const wanted = (await followers(unit.db, task)).filter((one) => takes(one, "new_comment", false, replies)).map((one) => one.userId);
  if (asker !== null) wanted.push(asker);
  const had = await unit.db.query("SELECT user_id FROM notices WHERE comment_id = $1", [comment.id]);
  const skip = new Set(had.rows.map((row) => row.user_id as string));
  const told = await tell(unit, task, wanted.filter((user) => !skip.has(user)), { kind: "new_comment", actor: { type: comment.author_type, id: comment.author_id }, commentId: comment.id });
  await mark(unit, task, await seenByWhom(unit.db, task.workspace_id, task.project_id, [...new Set([...told, ...wanted.filter((user) => skip.has(user))])]));
}

/** With no run of the task live, its pending answer is delivered, once. */
async function settle(unit: Unit, taskId: string): Promise<void> {
  const pending = (await unit.db.query("SELECT comment_id FROM pending_answers WHERE task_id = $1", [taskId])).rows[0];
  if (pending === undefined) return;
  const live = await unit.db.query("SELECT 1 FROM runs WHERE task_id = $1 AND status IN ('queued', 'claimed', 'waiting_folder', 'running') LIMIT 1", [taskId]);
  if (live.rowCount !== 0) return;
  await unit.db.query("DELETE FROM pending_answers WHERE task_id = $1", [taskId]);
  const last = (await unit.db.query("SELECT status, started_by FROM runs WHERE task_id = $1 ORDER BY ord DESC LIMIT 1", [taskId])).rows[0];
  if (last === undefined || last.status === "failed" || last.status === "cancelled") return;
  const comment = (await unit.db.query("SELECT * FROM comments WHERE id = $1 AND NOT deleted", [pending.comment_id])).rows[0];
  const task = await taskRow(unit.db, taskId);
  if (comment !== undefined && task !== undefined) await answered(unit, task, comment, last.started_by);
}

/** A run has reached a final status; asked at the end of the write, when a retry of it would be queued. */
export async function runEnded(unit: Unit, runId: string): Promise<void> {
  const run = (await unit.db.query("SELECT task_id, status FROM runs r WHERE id = $1 AND task_id IS NOT NULL", [runId])).rows[0];
  if (run === undefined) return;
  const retried = (await unit.db.query("SELECT 1 FROM runs WHERE retry_of = $1", [runId])).rowCount !== 0;
  if (run.status === "succeeded" || (run.status === "failed" && !retried)) {
    const task = (await taskRow(unit.db, run.task_id)) as pg.QueryResultRow;
    const users = (await followers(unit.db, task)).map((one) => one.userId);
    await mark(unit, task, await seenByWhom(unit.db, task.workspace_id, task.project_id, users));
  }
  await settle(unit, run.task_id);
}

/** The person's own switches over the defaults; kept apart from the older keys of the same names, which were never obeyed. */
export function archiveAfter(data: unknown): Record<string, boolean> {
  const own = (data as { archive?: Record<string, unknown> } | undefined)?.archive ?? {};
  return Object.fromEntries(Object.entries(ARCHIVE_AFTER).map(([key, unset]) => [key, typeof own[key] === "boolean" ? (own[key] as boolean) : unset]));
}

/** A person's own action on a task puts their row away, for the actions they chose; where the choice cannot be read, nothing goes. */
export async function autoArchive(unit: Unit, task: pg.QueryResultRow, userId: string, actions: string[]): Promise<void> {
  if (actions.length === 0) return;
  let chosen: Record<string, boolean>;
  await unit.db.query("SAVEPOINT archive_choice");
  try {
    chosen = archiveAfter((await unit.db.query("SELECT data FROM preferences WHERE workspace_id = $1 AND user_id = $2", [task.workspace_id, userId])).rows[0]?.data);
    await unit.db.query("RELEASE SAVEPOINT archive_choice");
  } catch {
    // Unread, so nothing is put away; the person's act itself goes on.
    await unit.db.query("ROLLBACK TO SAVEPOINT archive_choice");
    return;
  }
  if (!actions.some((action) => chosen[action] === true)) return;
  // A row that asks something of the person stays.
  const gone = await unit.db.query(
    "UPDATE inbox i SET archived_at = $3, snoozed_until = NULL WHERE i.task_id = $1 AND i.user_id = $2 AND i.archived_at IS NULL " +
      "AND NOT EXISTS (SELECT 1 FROM notices n WHERE n.task_id = i.task_id AND n.user_id = i.user_id AND (n.kind IN ('app_request', 'agent_approval') OR (n.kind = 'agent_question' AND NOT n.retired)))",
    [task.id, userId, Date.now()],
  );
  if (gone.rowCount !== 0) await hint(unit, task.workspace_id, "inbox.changed", task.id, task.project_id, [userId]);
}

/** What a change of a task did, as the auto-archive switches name it. */
export function actionsOf(before: pg.QueryResultRow, after: pg.QueryResultRow, labels: boolean, started: boolean): string[] {
  const actions: [string, boolean][] = [
    ["auto_archive_completed", after.status !== before.status && isFinal(after.category)],
    ["auto_archive_on_status", after.status !== before.status && after.category === "started"],
    ["auto_archive_on_assignee", after.person_id !== before.person_id || after.agent_id !== before.agent_id],
    ["auto_archive_on_priority", after.priority !== before.priority],
    ["auto_archive_on_project", after.project_id !== before.project_id],
    ["auto_archive_on_dates", after.start_on !== before.start_on || after.due_on !== before.due_on],
    ["auto_archive_on_labels", labels],
    ["auto_archive_on_agent_trigger", started],
  ];
  return actions.filter(([, did]) => did).map(([action]) => action);
}

/** The tables of a task's followers and what they were told, in the order they are emptied. */
export const TOLD = ["pending_answers", "task_marks", "notices", "inbox", "subscriptions"];
