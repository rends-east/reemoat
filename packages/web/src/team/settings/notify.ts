export const NOTIFY = {
  assignments: "Assignments",
  mentions: "Mentions",
  reactions: "Reactions",
  own_issues: "Tasks created in your name",
  status_changes: "Status changes",
  comments: "Comments",
  squad_handoffs: "Squad hand-offs",
  updates: "Priority and date changes",
  new_issues: "New tasks",
  agent_activity: "Failed runs",
} as const;

export type NotifyKey = keyof typeof NOTIFY;

export const notifyOn = (preferences: Readonly<Record<string, unknown>> | null, key: NotifyKey): boolean =>
  (preferences?.[key] ?? (key === "squad_handoffs" ? "muted" : "all")) === "all";
