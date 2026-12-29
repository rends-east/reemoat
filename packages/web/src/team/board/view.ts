/** How a column of the board is drawn in pieces, and where a dropped card will stand in one. */
import { applyView, type ViewContext, type ViewDefinition } from "@reemoat/protocol";
import { finished, statusOf, SYSTEM, type Status } from "../statuses";
import type { Task } from "../types";

/** A closed column only grows, so it is drawn in pieces; a long open one too. */
export const pageOf = (status: string, statuses: readonly Status[] = SYSTEM): number => (finished(statusOf(statuses, status).category) ? 30 : 100);

const NOBODY: ViewContext = { me: "", myAgents: [], projects: [], subscribed: [], unread: [], today: "2000-01-01", tz: "UTC" };

/** In a sorted column a drop is an update, so the card counts as the newest. */
export function dropIndex(column: readonly Task[], card: Task, sort: ViewDefinition["sort"], properties: ViewContext["properties"] = []): number {
  const landed = { ...card, updatedAt: Number.MAX_SAFE_INTEGER };
  const all = [...column.filter((one) => one.id !== card.id), landed];
  const definition: ViewDefinition = { layout: "table", group: "none", sort, filter: { match: "all", rules: [] }, hidden: [], columns: [], card: [], subtasks: false };
  return applyView(all, definition, { ...NOBODY, properties }).tasks.findIndex((one) => one.id === card.id);
}
