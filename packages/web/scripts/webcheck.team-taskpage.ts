import { check } from "./webcheck.env.js";
import type { Task } from "../src/team/types.js";

const { taskItems } = await import("../src/team/task/taskMenu.js");
const { childWake, pillWords } = await import("../src/team/task/model.js");
const { circles, filledTask, mayWait, stageWaits, stages } = await import("../src/team/ties.js");
const { sleepUntil, sleepWords } = await import("../src/team/inbox.js");

type Items = ReturnType<typeof taskItems>;

const task = (id: string, more: Partial<Task> = {}): Task => filledTask({ id, number: Number(id.slice(1)), title: id, status: "todo", agentId: null, ...more });
const shown = (items: Items): string[] => items.map((one) => (one.kind === "line" ? "—" : one.kind === "heading" ? `# ${one.label}` : one.label));
const under = (items: Items, label: string): string[] => {
  const found = items.find((one) => one.kind === "sub" && one.label === label);
  return found?.kind === "sub" ? shown(found.items) : [];
};
const nothing = (): void => {};
const acts = { status: nothing, priority: nothing, assign: nothing, due: nothing, copyLink: nothing, unparent: nothing, remove: nothing };
const lists = { statuses: [{ key: "todo", name: "To do" }], priorities: [{ key: "none" as const, name: "No priority" }], agents: [], members: [], squads: [], projects: [], labels: [] };
const marks = { status: () => null, priority: () => null, agent: () => null, person: () => null, squad: () => null, label: () => null, calendar: () => null };
const base = { write: true, remove: true, today: "2026-12-28", lists, marks };

process.stdout.write("\nthe team page: one menu of a task, on the page and on a row\n");
{
  const page = { ...base, where: "page" as const, task: task("t1"), parentKey: null, pinned: false, threads: "collapse" as const, again: null, now: new Date(2026, 11, 28, 15, 0).getTime(), acts: { ...acts, link: nothing, find: nothing, pin: nothing, snooze: nothing, collapse: nothing } };
  check("the page's, in its order", shown(taskItems(page)), ["Status", "Priority", "Assignee", "Due date", "Relations", "—", "Copy link", "Find in this task", "Pin to the side panel", "Snooze", "Collapse threads", "—", "Delete task…"]);
  check("a reader changes nothing", shown(taskItems({ ...page, write: false, remove: false, threads: null })), ["—", "Copy link", "Find in this task", "Pin to the side panel", "Snooze"]);
  check("relations with no parent", under(taskItems(page), "Relations"), ["Set the parent…", "Add a subtask…", "Waits for…", "Blocks…", "Duplicate of…"]);
  check("relations of a subtask", under(taskItems({ ...page, task: task("t2", { parentId: "t1" }), parentKey: "RMT-1" }), "Relations"), ["Change the parent…", "Remove from RMT-1", "Add a subtask…", "Waits for…", "Blocks…", "Duplicate of…"]);
  check("a due date is offered four ways, and taken off only where there is one", [under(taskItems(page), "Due date"), under(taskItems({ ...page, task: task("t1", { dueOn: "2026-12-29" }) }), "Due date")], [["Today", "Tomorrow", "Next week"], ["Today", "Tomorrow", "Next week", "—", "Clear"]]);
  const due = taskItems({ ...page, task: task("t1", { dueOn: "2026-12-29" }) }).find((one) => one.kind === "sub" && one.label === "Due date");
  check("what is set is ticked", due?.kind === "sub" ? due.items.flatMap((one) => (one.kind === "pick" && one.checked ? [one.label] : [])) : [], ["Tomorrow"]);
  const row = { ...base, where: "row" as const, task: task("t2", { parentId: "t1", stage: 2 }), stages: [null, 1, 2, 3], acts: { ...acts, stage: nothing, rename: nothing } };
  check("a row's, in its order", shown(taskItems(row)), ["Status", "Priority", "Assignee", "Due date", "Stage", "—", "Rename…", "Copy link", "Remove from this task", "Delete…"]);
  check("its stages", under(taskItems(row), "Stage"), ["No stage", "Stage 1", "Stage 2", "Stage 3"]);
  check("a reader's row copies the link", shown(taskItems({ ...row, write: false, remove: false })), ["Copy link"]);
}

process.stdout.write("\nthe team page: what the head and the bell say\n");
{
  const name = (id: string): string => ({ a: "Builder", b: "Scout" })[id] ?? "Agent";
  const run = (status: "running" | "queued" | "waiting_folder", agentId = "a"): { status: typeof status; agentId: string } => ({ status, agentId });
  check(
    "one run by its agent, several by how many",
    [pillWords([run("running")], name), pillWords([run("queued")], name), pillWords([run("waiting_folder")], name), pillWords([run("running"), run("running", "b")], name), pillWords([run("running"), run("queued", "b")], name), pillWords([run("running"), run("running")], name)],
    ["Builder is working", "Queued", "Waiting for folder", "2 agents working", "2 runs", "2 runs"],
  );
  const open = [{ status: "todo" }];
  const parent = { agentId: "a", status: "in_progress" };
  check(
    "the bell stands only where the last subtask would start somebody",
    [childWake(true, parent, open), childWake(false, parent, open), childWake(undefined, parent, open), childWake(true, { ...parent, agentId: null }, open), childWake(true, { ...parent, status: "done" }, open), childWake(true, parent, [{ status: "cancelled" }]), childWake(true, parent, [])],
    ["a", null, null, null, null, null, null],
  );
}

process.stdout.write("\nthe team page: who may wait for whom\n");
{
  const tasks = [task("t1"), task("t2", { blockedBy: ["t1"] }), task("t3", { blockedBy: ["t2"] }), task("t4", { parentId: "t1" }), task("t5", { parentId: "t6", stage: 1 }), task("t6"), task("t7", { parentId: "t6", stage: 2 })];
  check("no road back, however long", [mayWait(tasks, "t1", "t2"), mayWait(tasks, "t1", "t3"), mayWait(tasks, "t3", "t1"), mayWait(tasks, "t1", "t1")], [false, false, true, false]);
  check("nothing waits for what holds it or what it holds", [mayWait(tasks, "t4", "t1"), mayWait(tasks, "t1", "t4")], [false, false]);
  check("stages are waiting too", [mayWait(tasks, "t5", "t7"), mayWait(tasks, "t7", "t5")], [false, true]);
  check("a task inside itself is a circle", circles([task("t1", { parentId: "t2" }), task("t2", { parentId: "t1" })], "t1"), true);
  check("what a stage makes it wait for", stageWaits(tasks, tasks[6]!).map((one) => one.id), ["t5"]);
  check("inside a stage a new one stands at the bottom", stages([task("t9", { position: 1 }), task("t8", { position: 5 })]).map((one) => one.tasks.map((held) => held.id)), [["t8", "t9"]]);
}

process.stdout.write("\nthe team page: the moment a snooze means\n");
{
  const now = new Date(2026, 11, 28, 15, 0).getTime();
  check("by the day near by, else by its name", [sleepWords(sleepUntil("hour", now), now), sleepWords(sleepUntil("tomorrow", now), now), sleepWords(sleepUntil("week", now), now)], ["Today, 16:00", "Tomorrow, 9:00", "Mon, 9:00"]);
}
