import { spanChange, type SpanSide } from "../../ui/kit/days";
import type { Task } from "../types";

export function datePatch(task: Pick<Task, "startOn" | "dueOn">, side: SpanSide, day: string | null): { startOn?: string | null; dueOn?: string | null } {
  const next = spanChange({ start: task.startOn, due: task.dueOn }, side, day);
  return { ...(next.start !== undefined && { startOn: next.start }), ...(next.due !== undefined && { dueOn: next.due }) };
}
