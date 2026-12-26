/** How a column of the board is drawn in pieces, and where a dropped card will stand in one. */
import { applyView, type ViewContext, type ViewDefinition } from "@reemoat/protocol";
import { closed } from "../ties";
import type { Task, TaskStatus } from "../types";

/** A closed column only grows, so it is drawn in pieces; a long open one too. */
export const pageOf = (status: string): number => (closed(status as TaskStatus) ? 30 : 100);

const NOBODY: ViewContext = { me: "", myAgents: [], projects: [], subscribed: [], unread: [], today: "2000-01-01", tz: "UTC" };

/** In a sorted column a drop is an update, so the card counts as the newest. */
export function dropIndex(column: readonly Task[], card: Task, sort: ViewDefinition["sort"]): number {
  const landed = { ...card, updatedAt: Number.MAX_SAFE_INTEGER };
  const all = [...column.filter((one) => one.id !== card.id), landed];
  const definition: ViewDefinition = { layout: "table", group: "none", sort, filter: { match: "all", rules: [] }, hidden: [], columns: [], card: [], subtasks: false };
  return applyView(all, definition, NOBODY).tasks.findIndex((one) => one.id === card.id);
}
