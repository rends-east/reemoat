// What the inbox can be narrowed by, one list for the pages and the team server.

export const INBOX_FIELDS = ["unread", "kind", "from", "received", "status", "priority", "working", "project", "assignee", "label", "due"] as const;
export type InboxField = (typeof INBOX_FIELDS)[number];
export const INBOX_KINDS = [
  "assigned", "unassigned", "assignee_changed", "task_created", "mentioned", "app_request", "agent_approval", "doc_mentioned", "doc_comment", "new_comment",
  "status_changed", "priority_changed", "start_date_changed", "due_date_changed", "task_failed", "autopilot_paused", "snoozed", "project_owner_joined",
  "reaction", "quick_task_done", "quick_task_failed", "subtasks_done", "agent_question", "question_follow_up",
] as const;
export type InboxKind = (typeof INBOX_KINDS)[number];
export const INBOX_READS = ["unread", "read"] as const;
export const INBOX_RECEIVED = ["today", "7d", "30d"] as const;
