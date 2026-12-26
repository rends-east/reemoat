import { closed } from "../../ties";
import type { Agent, Task } from "../../types";

/** Open tasks that could be given to the agent, those matching what was typed; the one place that decides. */
export function assignable(tasks: readonly Task[], agent: Pick<Agent, "id">, query = ""): Task[] {
  const needle = query.trim().toLowerCase();
  return tasks.filter((task) => !closed(task) && task.agentId !== agent.id && (needle === "" || `${task.key} ${task.title}`.toLowerCase().includes(needle)));
}
