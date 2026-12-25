import type { TeamClient } from "./api";
import type { InboxRow, Task } from "./types";

type Calls = Pick<TeamClient, "inbox" | "snoozedInbox" | "archivedInbox" | "inboxRow" | "inboxAll" | "snooze" | "unsnooze" | "readTask">;

const HOUR = 3_600_000;

export function demoInbox(tasks: Task[], changed: (taskId: string | null) => void): Calls {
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
  ];
  const awake = (row: InboxRow): boolean => row.archivedAt === null && (row.snoozedUntil === null || row.snoozedUntil <= Date.now());
  const edit = (taskId: string | null, which: (row: InboxRow) => boolean, patch: Partial<InboxRow>): void => {
    for (const row of rows) if ((taskId === null || row.taskId === taskId) && which(row)) Object.assign(row, patch);
    changed(taskId);
  };
  const copies = (which: (row: InboxRow) => boolean): InboxRow[] => rows.filter(which).sort((a, b) => b.at - a.at).map((row) => ({ ...row }));
  const patches: Record<string, Partial<InboxRow>> = { read: { unread: false }, unread: { unread: true }, unarchive: { archivedAt: null } };
  return {
    inbox: async () => copies(awake),
    snoozedInbox: async () => copies((row) => row.archivedAt === null && !awake(row)),
    archivedInbox: async () => ({ rows: copies((row) => row.archivedAt !== null), next: null }),
    inboxRow: async (_w, taskId, action) => edit(taskId, () => true, patches[action] ?? { archivedAt: Date.now(), snoozedUntil: null }),
    inboxAll: async (_w, action) =>
      action === "read-all" ? edit(null, awake, { unread: false }) : edit(null, (row) => awake(row) && !row.unread, { archivedAt: Date.now() }),
    snooze: async (_w, taskId, until) => edit(taskId, () => true, { snoozedUntil: until, unread: true }),
    unsnooze: async (_w, taskId, read) => edit(taskId, () => true, { snoozedUntil: null, ...(read && { unread: false }) }),
    readTask: async (_w, taskId) => {
      if (rows.some((row) => row.taskId === taskId && row.unread && awake(row))) edit(taskId, awake, { unread: false });
    },
  };
}
