import { ApiError } from "../http";
import type { TeamClient } from "./api";
import { ME, taskId } from "./demoData";
import { TROUBLE } from "./demoTrouble";
import { filterRows, NO_FILTER, type InboxTask } from "./inbox";
import type { Follower, InboxRow, Preferences, Task } from "./types";

const ARCHIVES = ["completed", "on_agent_trigger", "on_comment", "on_status", "on_assignee", "on_priority", "on_project", "on_dates", "on_labels"].map((one) => `auto_archive_${one}`);

type Calls = Pick<TeamClient, "inbox" | "snoozedInbox" | "archivedInbox" | "inboxRow" | "inboxAll" | "removeRow" | "snooze" | "unsnooze" | "readTask" | "unreadTasks" | "inboxSummary" | "subscribers" | "changeSubscription" | "preferences" | "patchPreferences">;

const HOUR = 3_600_000;

export type DemoInbox = Calls & { chosen(): ReadonlyMap<string, boolean>; filed(task: Task, agentId: string): void; question(commentId: string, how: "answered" | "dismissed" | "reopened"): void; acted(taskId: string, actions: readonly string[]): void };

export function demoInbox(tasks: Task[], changed: (taskId: string | null) => void, subscribed: (taskId: string) => void): DemoInbox {
  const following = new Map<string, Set<string>>([[taskId(3), new Set([ME, "u_mira"])]]);
  const chosen = new Map<string, boolean>();
  const held = (id: string): Set<string> => following.get(id) ?? following.set(id, new Set([ME])).get(id)!;
  let preferences: Preferences = {
    assignments: "all", status_changes: "muted", comments: "all", mentions: "all", updates: "all", agent_activity: "all", new_issues: "all", own_issues: "all", reactions: "all", others_issues: "key_updates",
    ...Object.fromEntries(ARCHIVES.map((key, at) => [key, at < 2])),
  };
  const made = (ago: number, task: Task | undefined, kind: string, agentId: string, extra: Partial<InboxRow>): InboxRow[] =>
    task === undefined
      ? []
      : [{
          taskId: task.id, key: task.key, title: task.title, unread: true, kind, level: "info", actor: { type: "agent", id: agentId }, at: Date.now() - ago, commentId: null, runId: null,
          excerpt: null, details: null, snoozedUntil: null, archivedAt: null, target: {}, ...extra,
        }];
  const [first, second, third] = tasks.filter((task) => task.status === "in_review" || task.status === "in_progress");
  const rows: InboxRow[] = [
    ...made(5 * HOUR, first, "new_comment", "g_reviewer", { excerpt: "Finished. Please take a look before I merge it." }),
    ...made(9 * HOUR, second, "status_changed", "g_builder", { details: { from: "in_progress", to: "in_review" } }),
    ...made(25 * HOUR, third, "mentioned", "g_reviewer", { unread: false }),
    {
      taskId: "doc_demo2", docId: "doc_demo2", key: "", title: "How we release", unread: false, kind: "doc_mentioned", level: "info", actor: { type: "person", id: "u_mira" }, at: Date.now() - 30 * HOUR,
      commentId: null, runId: null, excerpt: "Should this be fifteen minutes?", details: null, snoozedUntil: null, archivedAt: null, target: {},
    },
  ];
  rows.push({
    taskId: "g_reviewer", agentId: "g_reviewer", key: "", title: "Reviewer", unread: true, kind: "agent_approval", level: "action_required", actor: { type: "person", id: "u_mira" }, at: Date.now() - 2 * HOUR,
    commentId: null, runId: null, excerpt: null, details: null, snoozedUntil: null, archivedAt: null, target: {},
  });
  const put = (row: InboxRow[]): void => {
    for (const one of row) {
      for (let at = rows.length - 1; at >= 0; at -= 1) if (rows[at]!.taskId === one.taskId) rows.splice(at, 1);
      rows.push(one);
    }
  };
  put(made(70 * 60_000, tasks.find((task) => task.number === 3), "agent_question", "g_builder", { level: "action_required", commentId: "c_q", target: { commentId: "c_q" }, excerpt: "Which way should a restarted turn be shown?" }));
  put(made(12 * 60_000, tasks.find((task) => task.number === 10), "answer_awaited", "u_mira", { actor: { type: "person", id: "u_mira" }, level: "action_required", commentId: "c_w1", target: { commentId: "c_w1" } }));
  put(made(3.5 * HOUR, tasks.find((task) => task.number === 7), "question_follow_up", "g_reviewer", { commentId: "c_qx", excerpt: "Should the limit count failed sign-ins only?" }));
  const asked = "Add a way to export the board as a spreadsheet, with the labels and who has each task.";
  rows.push(
    ...made(20 * 60_000, tasks.find((task) => task.number === 14), "reaction", "g_reviewer", { actor: { type: "person", id: "u_mira" }, details: { to: "🎉" }, unreadKinds: ["reaction", "mentioned"] }),
    ...made(40 * 60_000, tasks.find((task) => task.number === 13), "quick_task_done", "g_builder", {}),
    {
      taskId: "g_scout", agentId: "g_scout", key: "", title: "Scout", unread: true, kind: "quick_task_failed", level: "action_required", actor: { type: "agent", id: "g_scout" }, at: Date.now() - 30 * 60_000,
      commentId: null, runId: null, excerpt: null, details: { title: asked.slice(0, 120), words: "I could not tell which board you mean: there are two projects with one.", asked }, snoozedUntil: null, archivedAt: null, target: {},
    },
  );
  const used = new Set(rows.map((row) => row.taskId));
  const spare = tasks.filter((task) => !used.has(task.id));
  const more: [kind: string, hours: number, extra: Partial<InboxRow>][] = [
    ["assigned", 3, { actor: { type: "person", id: "u_mira" } }],
    ["task_failed", 4, { level: "action_required", ...(TROUBLE && { actor: { type: "agent", id: "g_closed" }, details: { reason: "machine_access_revoked" } }) }],
    ["subtasks_done", 7, { unread: false }],
    ["priority_changed", 12, { unread: false, details: { from: "low", to: "urgent" } }],
    ["assignee_changed", 26, { details: { to: "g_scout" } }],
    ["snoozed", 2, { actor: { type: "system", id: "system" } }],
    ["due_date_changed", 20, { snoozedUntil: Date.now() + 3 * HOUR, details: { to: "Jan 8" } }],
    ["task_created", 44, { snoozedUntil: Date.now() + 70 * HOUR, details: { to: "project" }, actor: { type: "person", id: "u_mira" } }],
    ["status_changed", 49, { unread: false, archivedAt: Date.now() - HOUR, details: { from: "in_review", to: "done" } }],
    ["start_date_changed", 98, { unread: false, archivedAt: Date.now() - 30 * HOUR, details: { to: "Jan 4" } }],
    ["unassigned", 800, { archivedAt: Date.now() - 700 * HOUR, actor: { type: "person", id: "u_mira" } }],
  ];
  more.forEach(([kind, hours, extra], at) => rows.push(...made(hours * HOUR, spare[at % Math.max(1, spare.length)], kind, "g_builder", extra).filter((row) => !rows.some((one) => one.taskId === row.taskId))));
  const other = (id: string, fields: Partial<InboxRow> & Pick<InboxRow, "kind" | "title">, hours: number): InboxRow => ({
    taskId: id, key: "", unread: false, level: "info", actor: { type: "person", id: "u_mira" }, at: Date.now() - hours * HOUR, commentId: null, runId: null, excerpt: null, details: null, snoozedUntil: null, archivedAt: null, target: {}, ...fields,
  });
  rows.push(
    other("doc_demo1", { docId: "doc_demo1", kind: "doc_comment", title: "Notes on the second round of the release, with everything that was put off and why it was", excerpt: "I would cut the last section.", unread: true }, 6),
    other("ap_demo", { autopilotId: "ap_demo", kind: "autopilot_paused", title: "Nightly dependency check", level: "action_required", actor: { type: "system", id: "system" } }, 11),
    other("p_demo", { projectId: "p_demo", kind: "project_owner_joined", title: "Website" }, 55),
  );
  for (const row of rows) {
    row.kinds = [...new Set([row.kind, ...(row.unreadKinds ?? [])].filter((one): one is string => one !== null))];
    row.actors = row.actor === null ? [] : [row.actor.id];
  }
  const taskOf = (id: string): InboxTask | null => {
    const task = tasks.find((one) => one.id === id);
    if (task === undefined) return null;
    return { ...task, squadId: task.squadId ?? null, closed: task.status === "done" || task.status === "cancelled", working: task.run?.status === "running" };
  };
  const marks = new Set(rows.filter((row) => row.unread).map((row) => row.taskId));
  const awake = (row: InboxRow): boolean => row.archivedAt === null && (row.snoozedUntil === null || row.snoozedUntil <= Date.now());
  const edit = (taskId: string | null, which: (row: InboxRow) => boolean, patch: Partial<InboxRow>): void => {
    for (const row of rows) if ((taskId === null || row.taskId === taskId) && which(row)) Object.assign(row, patch);
    changed(taskId);
  };
  const copies = (which: (row: InboxRow) => boolean): InboxRow[] => rows.filter(which).sort((a, b) => b.at - a.at).map((row) => ({ ...row }));
  const patches: Record<string, Partial<InboxRow>> = { read: { unread: false }, unread: { unread: true }, unarchive: { archivedAt: null } };
  return {
    chosen: () => chosen,
    filed: (task, agentId) => {
      rows.push(...made(0, task, "quick_task_done", agentId, {}));
      changed(task.id);
    },
    question: (commentId, how) => {
      const about = (row: InboxRow): boolean => row.commentId === commentId;
      const asked = (row: InboxRow): boolean => row.kind === "agent_question" || row.kind === "answer_awaited";
      if (how === "answered") edit(null, (row) => about(row) && asked(row) && row.archivedAt === null, { archivedAt: Date.now(), snoozedUntil: null });
      else if (how === "reopened") edit(null, (row) => about(row) && asked(row), { archivedAt: null });
      else edit(null, (row) => about(row) && asked(row) && row.archivedAt === null, { kind: "question_follow_up", level: "info", unread: false });
    },
    acted: (id, actions) => {
      if (actions.some((action) => preferences[action] === true)) edit(id, (row) => row.archivedAt === null && row.kind !== "app_request" && row.kind !== "agent_approval" && row.kind !== "agent_question" && row.kind !== "answer_awaited", { archivedAt: Date.now(), snoozedUntil: null });
    },
    inbox: async () => copies(awake),
    snoozedInbox: async () => copies((row) => row.archivedAt === null && !awake(row)),
    archivedInbox: async (_w, _limit, _cursor, filter) => ({
      rows: filterRows(copies((row) => row.archivedAt !== null), filter ?? NO_FILTER, taskOf),
      next: null,
    }),
    removeRow: async (_w, taskId, archived) => {
      for (let at = rows.length - 1; at >= 0; at -= 1) if (rows[at]!.taskId === taskId && (rows[at]!.archivedAt !== null) === archived) rows.splice(at, 1);
      changed(taskId);
    },
    inboxRow: async (_w, taskId, action) => edit(taskId, () => true, patches[action] ?? { archivedAt: Date.now(), snoozedUntil: null }),
    inboxAll: async (_w, action) =>
      action === "read-all"
        ? edit(null, awake, { unread: false })
        : edit(null, (row) => awake(row) && (action === "archive-all" || (action === "archive-read" && !row.unread)), { archivedAt: Date.now() }),
    snooze: async (_w, taskId, until) => edit(taskId, () => true, { snoozedUntil: until, unread: true }),
    unsnooze: async (_w, taskId, read) => edit(taskId, () => true, { snoozedUntil: null, ...(read && { unread: false }) }),
    unreadTasks: async () => [...marks],
    inboxSummary: async () => [],
    subscribers: async (_w, id): Promise<Follower[]> => [...held(id)].map((userId) => ({ userId, reason: userId === ME ? "creator" : "manual", delivery: "all" })),
    changeSubscription: async (_w, id, what, userId = ME) => {
      const on = what === "subscribe" || what === "unsubscribe/undo";
      const below = what === "unsubscribe/subtree" ? tasks.filter((one) => one.parentId === id).map((one) => one.id) : [];
      for (const one of [id, ...below]) if (on) held(one).add(userId);
      else held(one).delete(userId);
      if (userId === ME) for (const one of [id, ...below]) chosen.set(one, on);
      subscribed(id);
    },
    preferences: async () => ({ ...preferences }),
    patchPreferences: async (_w, patch) => {
      for (const [key, value] of Object.entries(patch)) {
        const taken = key.startsWith("auto_archive_") ? typeof value === "boolean" : Object.hasOwn(preferences, key) || key === "squad_handoffs" ? (key === "others_issues" ? ["key_updates", "all"] : ["all", "muted"]).includes(value as string) : false;
        if (!taken) throw new ApiError(400, "invalid_request", "there is no such preference or value");
      }
      return { ...(preferences = { ...preferences, ...patch }) };
    },
    readTask: async (_w, taskId) => {
      marks.delete(taskId);
      if (rows.some((row) => row.taskId === taskId && row.unread && awake(row))) edit(taskId, awake, { unread: false });
    },
  };
}
