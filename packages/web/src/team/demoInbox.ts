import { ApiError } from "../http";
import type { TeamClient } from "./api";
import { ME, taskId } from "./demoData";
import type { Follower, InboxRow, Preferences, Task } from "./types";

type Calls = Pick<TeamClient, "inbox" | "snoozedInbox" | "archivedInbox" | "inboxRow" | "inboxAll" | "removeRow" | "snooze" | "unsnooze" | "readTask" | "unreadTasks" | "inboxSummary" | "subscribers" | "changeSubscription" | "preferences" | "patchPreferences">;

const HOUR = 3_600_000;

export type DemoInbox = Calls & { filed(task: Task, agentId: string): void };

export function demoInbox(tasks: Task[], changed: (taskId: string | null) => void, subscribed: (taskId: string) => void): DemoInbox {
  /** Who follows each task somebody looked at; the maker does until they say otherwise. */
  const following = new Map<string, Set<string>>([[taskId(3), new Set([ME, "u_mira"])]]);
  const held = (id: string): Set<string> => following.get(id) ?? following.set(id, new Set([ME])).get(id)!;
  let preferences: Preferences = {
    assignments: "all", status_changes: "muted", comments: "all", mentions: "all", updates: "all", agent_activity: "all", new_issues: "all", own_issues: "all", reactions: "all", others_issues: "key_updates",
    auto_archive_completed: true, auto_archive_on_agent_trigger: true,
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
  const asked = "Add a way to export the board as a spreadsheet, with the labels and who has each task.";
  rows.push(
    ...made(20 * 60_000, tasks.find((task) => task.number === 14), "reaction", "g_reviewer", { actor: { type: "person", id: "u_mira" }, details: { to: "🎉" }, unreadKinds: ["reaction", "mentioned"] }),
    ...made(40 * 60_000, tasks.find((task) => task.number === 13), "quick_task_done", "g_builder", {}),
    {
      taskId: "g_scout", agentId: "g_scout", key: "", title: "Scout", unread: true, kind: "quick_task_failed", level: "action_required", actor: { type: "agent", id: "g_scout" }, at: Date.now() - 30 * 60_000,
      commentId: null, runId: null, excerpt: null, details: { title: asked.slice(0, 120), words: "I could not tell which board you mean: there are two projects with one.", asked }, snoozedUntil: null, archivedAt: null, target: {},
    },
  );
  const marks = new Set(rows.filter((row) => row.unread).map((row) => row.taskId));
  const awake = (row: InboxRow): boolean => row.archivedAt === null && (row.snoozedUntil === null || row.snoozedUntil <= Date.now());
  const edit = (taskId: string | null, which: (row: InboxRow) => boolean, patch: Partial<InboxRow>): void => {
    for (const row of rows) if ((taskId === null || row.taskId === taskId) && which(row)) Object.assign(row, patch);
    changed(taskId);
  };
  const copies = (which: (row: InboxRow) => boolean): InboxRow[] => rows.filter(which).sort((a, b) => b.at - a.at).map((row) => ({ ...row }));
  const patches: Record<string, Partial<InboxRow>> = { read: { unread: false }, unread: { unread: true }, unarchive: { archivedAt: null } };
  return {
    filed: (task, agentId) => {
      rows.push(...made(0, task, "quick_task_done", agentId, {}));
      changed(task.id);
    },
    inbox: async () => copies(awake),
    snoozedInbox: async () => copies((row) => row.archivedAt === null && !awake(row)),
    archivedInbox: async (_w, _limit, _cursor, filter) => ({
      rows: copies((row) => row.archivedAt !== null && (!filter?.unread || row.unread) && (!filter?.kind || row.kind === filter.kind)),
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
