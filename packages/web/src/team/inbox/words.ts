import type { InboxRow } from "../types";

export type Box = "inbox" | "snoozed" | "archive";

export const BOX_WORD: Record<Box, string> = { inbox: "Inbox", snoozed: "Snoozed", archive: "Archive" };

export const boxOf = (id: string | null): Box => (id === "snoozed" || id === "archive" ? id : "inbox");

export type Lead = "status" | "agent" | "person" | "document" | "autopilot" | "project" | "agent-waiting" | "task";

export function leadOf(row: Pick<InboxRow, "actor" | "docId" | "autopilotId" | "agentId" | "kind">, taskKnown: boolean): Lead {
  if (row.kind === "answer_awaited" && row.actor?.type === "person") return "person";
  if (taskKnown) return "status";
  if (row.actor?.type === "agent") return "agent";
  if (row.actor != null && row.actor.type !== "system") return "person";
  if (row.docId) return "document";
  if (row.autopilotId) return "autopilot";
  if (row.kind === "project_owner_joined") return "project";
  return row.agentId ? "agent-waiting" : "task";
}

export function rowWords(parts: { title: string; notice: string; more: string; ago: string; unread: boolean }): string {
  return `${parts.title}${parts.notice === "" ? "" : `: ${parts.notice}`}${parts.more === "" ? "" : ` (${parts.more})`}, ${parts.ago}${parts.unread ? ", unread" : ""}`;
}

export const titled = (row: Pick<InboxRow, "docId" | "autopilotId" | "kind">, taskKnown: boolean): boolean => row.kind !== "answer_awaited" && (taskKnown || Boolean(row.docId) || Boolean(row.autopilotId) || row.kind === "project_owner_joined");

export function lineOf(row: Pick<InboxRow, "title" | "docId" | "autopilotId" | "kind"> & { actor?: InboxRow["actor"] }, taskKnown: boolean, notice: string): string {
  if (row.kind === "answer_awaited" && row.actor?.type === "person") return notice;
  if (titled(row, taskKnown)) return row.title;
  const name = row.title.trim();
  if (name === "" || notice.toLowerCase().includes(name.toLowerCase())) return notice;
  return /^[A-Z][a-z]+s\b/.test(notice) ? `${name} ${notice.charAt(0).toLowerCase()}${notice.slice(1)}` : `${name}: ${notice}`;
}

export type MoreRow = { kind: "line" } | { kind: "act"; id: "open" | "read-all" | "archive-read" | "archive-completed" | "archive-all"; label: string; disabled: boolean };

export function moreRows(now: { onPage: boolean; box: Box; loaded: boolean; anyUnread: boolean; anyRead: boolean; none: boolean }): MoreRow[] {
  const bulk = now.loaded && now.box === "inbox";
  const act = (id: Extract<MoreRow, { kind: "act" }>["id"], label: string, disabled: boolean): MoreRow => ({ kind: "act", id, label, disabled });
  return [
    ...(now.onPage ? [] : [act("open", "Open the inbox page", false), { kind: "line" } as const]),
    act("read-all", "Mark all read", !bulk || !now.anyUnread),
    { kind: "line" },
    act("archive-read", "Archive read", !bulk || !now.anyRead),
    act("archive-completed", "Archive finished", !bulk || now.none),
    act("archive-all", "Archive all", !bulk || now.none),
  ];
}
