/** Many made-up tasks, asked for with `?demo=1&tasks=5000`, to see that the pages keep up. */
import type { Priority, Task, TaskStatus } from "../types";

const STATUS: TaskStatus[] = ["backlog", "todo", "todo", "in_progress", "in_review", "blocked", "done", "done", "done", "cancelled"];
const PRIORITY: Priority[] = ["urgent", "high", "medium", "low", "none", "none"];
const WORDS = ["Tidy", "Fix", "Measure", "Draw", "Rename", "Check", "Ship", "Remove", "Explain", "Retry"];
const THINGS = ["the relay", "the board", "sign-in", "the transcript", "uploads", "the inbox", "a machine row", "the palette"];
const DAY = 86_400_000;

export function demoBulk(seeded: readonly Task[], total: number): Task[] {
  const first = seeded[0];
  if (first === undefined || total <= seeded.length) return [];
  const prefix = first.key.split("-")[0] ?? "RMT";
  const projects = [...new Set(seeded.map((task) => task.projectId))];
  const agents = [...new Set(seeded.map((task) => task.agentId))];
  let number = Math.max(...seeded.map((task) => task.number));
  const day = (offset: number): string => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
  return Array.from({ length: Math.min(total, 20_000) - seeded.length }, (_, index): Task => {
    number += 1;
    const status = STATUS[index % STATUS.length]!;
    const at = Date.now() - (index % 400) * 3_600_000;
    const dated = index % 4 === 0;
    return {
      ...first, id: `t_bulk${index}`, number, key: `${prefix}-${number}`, title: `${WORDS[index % 10]} ${THINGS[(index * 3) % 8]} (${number})`, description: "",
      status, priority: PRIORITY[index % 6]!, agentId: agents[(index * 7) % agents.length] ?? null, personId: null, projectId: projects[(index * 5) % projects.length] ?? null,
      parentId: index % 9 === 1 ? `t_bulk${index - 1}` : null, stage: null, blockedBy: [], hiddenBlockers: 0, waiting: false, labelIds: [], duplicateOf: null, run: null, outcome: null,
      startOn: dated ? day((index % 30) - 10) : null, dueOn: dated ? day((index % 30) - 5) : null, position: index, children: { total: 0, closed: 0 }, createdAt: at - DAY, updatedAt: at,
    };
  });
}
