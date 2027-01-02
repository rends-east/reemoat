import { readFileSync } from "node:fs";
import { check } from "./webcheck.env.js";

process.stdout.write("\nthe team page: a task moved with its subtasks, and the way back from one\n");

const read = (path: string): string => readFileSync(new URL(`../src/team/${path}`, import.meta.url), "utf8");
{
  const { allWords, familyAsk, familyTitle, goingAlong, onlyWords, staged, startsWords } = await import("../src/team/board/along.js");
  const { tied } = await import("../src/team/board/tie.js");
  type Task = Parameters<typeof goingAlong>[0][number]["task"];
  const task = (id: string, parentId: string | null = null, status = "todo"): Task => ({ id, parentId, status, createdAt: 1, position: 1 }) as unknown as Task;
  const top = task("top");
  const all = [top, task("a", "top"), task("b", "top"), task("deep", "a"), task("alone")];
  const byId = new Map(all.map((one) => [one.id, one]));
  const rows = tied(all, byId);
  check("every subtask tied under the card goes along, the deeper ones too", goingAlong(rows, "top").map((one) => one.id).sort(), ["a", "b", "deep"]);
  check("a card with none under it asks nothing", [goingAlong(rows, "alone").length, goingAlong(rows, "b").length, goingAlong(rows, "gone").length], [0, 0, 0]);
  check("a subtask asks about its own only", goingAlong(rows, "a").map((one) => one.id), ["deep"]);
  check("the window's words", [familyTitle(2), familyTitle(1), familyAsk("ARIN-9", 2), familyAsk("ARIN-9", 1), allWords(2), allWords(1), onlyWords("ARIN-9")], ["This task has 2 subtasks", "This task has a subtask", "Move ARIN-9 together with them?", "Move ARIN-9 together with it?", "Move all 3", "Move both", "Move only ARIN-9"]);
  check("it says which agents would start, and is silent when none would", [startsWords(0, undefined), startsWords(1, "Builder"), startsWords(2, "Builder")], [null, "Starts Builder", "Starts 2 agents"]);
  const columns = new Map([["todo", all], ["doing", [task("x"), task("y")]]]);
  const next = staged(columns, top, "todo", "doing", 1);
  check("before the answer only the card itself stands in the new column", [next.get("todo")!.map((one) => one.id), next.get("doing")!.map((one) => one.id), columns.get("todo")!.length], [["a", "b", "deep", "alone"], ["x", "top", "y"], 5]);
  const asks = read("board/useFamily.tsx");
  check("closing the window moves nothing: only the two answers write", [/onClose=\{\(\) => answer\("none"\)\}/.test(asks), /if \(what === "only"\) given\.move/.test(asks), /if \(what === "all"\) void moveAll/.test(asks)], [true, true, true]);
}
{
  const slide = read("shell/slide.ts");
  check("a slide that has ended gives the next one no place to start from", /if \(done\) return null;/.test(slide), true);
  const { backWords } = await import("../src/team/shell/back.js");
  const names = { task: (id: string) => (id === "t1" ? "ARIN-9" : undefined), project: () => "Website", view: () => "Mine" };
  check("the arrow's hint names the page it leads to", ["#/w/x/work/task/t1", "#/w/x/work/task/t2", "#/w/x/work", "#/w/x/work/inbox"].map((to) => backWords(to, names)), ["Back to ARIN-9", "Back to the task", "Back to the board", "Back to the inbox"]);
}
{
  const lock = readFileSync(new URL("../../ui/src/Lock.tsx", import.meta.url), "utf8");
  check("a row one may not change is pale, says who may, and says it to a reader too", [/text-locked!/.test(lock), /title: words/.test(lock), /<span id=\{id\} className="sr-only">\{words\}<\/span>/.test(lock)], [true, true, true]);
}
