import { DEFAULT_DEFINITION } from "@reemoat/protocol";

import { check } from "./webcheck.env.js";
import { srcFile, srcFiles, stripComments } from "./webcheck.source.js";

const source = (file: string): string => stripComments(srcFile(`team/views/${file}`));

process.stdout.write("\nthe team page: display and filter at their buttons\n");
{
  const { withLayout, LAYOUT_NAME } = await import("../src/team/views/DisplayMenu.js");
  check("the five layouts are named as the menu says", Object.values(LAYOUT_NAME).sort(), ["Board", "Dates", "Lanes", "List", "Table"]);
  check("a layout that has no such grouping takes its first", withLayout({ ...DEFAULT_DEFINITION, layout: "board", group: "status" }, "gantt").group, withLayout(DEFAULT_DEFINITION, "gantt").group);
  check("a layout keeps the grouping it has", withLayout({ ...DEFAULT_DEFINITION, layout: "board", group: "assignee" }, "table").group, "assignee");

  const { ruleWords } = await import("../src/team/views/filter.js");
  const none = { members: [], agents: [], projects: [], labels: [] };
  const said = (...values: { from: string; to: string }[]): string => ruleWords({ field: "created", values }, none, "2026-12-26");
  check(
    "a span of days is said as the page says days",
    [said({ from: "2026-12-26", to: "2026-12-26" }), said({ from: "2026-12-01", to: "2026-12-26" }), said({ from: "2026-12-01", to: "" }), said({ from: "", to: "2026-12-26" }), said({ from: "2027-01-02", to: "2027-01-09" })],
    ["Created: Dec 26", "Created: Dec 1 to Dec 26", "Created: from Dec 1", "Created: until Dec 26", "Created: Jan 2, 2027 to Jan 9, 2027"],
  );

  const display = source("DisplayMenu.tsx");
  const filter = source("FilterMenu.tsx");
  const page = source("TasksPage.tsx");
  check("display is an action menu at its button, as the filter is, and says no Done", [display.includes("<ActionMenu"), display.includes("<Modal"), />Done</.test(display)], [true, false, false]);
  check("filter is an action menu at the funnel, advanced a popover", [filter.includes("<ActionMenu"), filter.includes("<Popover"), filter.includes("<Modal"), />Done</.test(filter)], [true, true, false, false]);
  check("no native date field in the filter", /type="date"/.test(filter), false);
  check("neither menu is a boxed dropdown", [/<Dropdown/.test(display), /<Dropdown/.test(filter)], [false, false]);
  check("the header opens both at their buttons and makes New task an icon", [page.includes("ref={funnel}"), page.includes("anchor={sliders}"), page.includes('label="New task"'), /<Button tone="primary" size="sm" onClick=\{\(\) => ui\.newTask\(preset\)\}>\s*<Icon as=\{SquarePen\}/.test(page)], [true, true, true, false]);
  check("an empty list of My tasks says which", ["Nothing is assigned to you", "You have not made a task yet", "Your agents have no tasks", "Nothing here is yours yet"].every((words) => page.includes(words)), true);
  check("is or is not stands first where it means something, and no row at the foot says it", [/<Segments label="Is or is not"/.test(filter), /Is not one of these/.test(filter)], [true, false]);
  check("a changed view is saved on the line of its conditions, and no word stands beside the funnel", [/keep=\{keepOf\(view\.id\)\}/.test(page), />(Save|Reset)</.test(page), /<UndoAct\s+label="Reset filters"/.test(page), /<UndoAct\s+label="Reset filters"/.test(source("ListHead.tsx"))], [true, false, true, true]);
  check("conditions are counted in the funnel and changed in its menu, with a line of chips only on a saved view", [page.includes("<FunnelButton"), !/\{view !== undefined && <FilterLine/.test(page), /Reset filters/.test(filter), /ruleWords/.test(filter)], [true, false, true, true]);
}

process.stdout.write("\none act, one icon; and what nobody needs\n");
{
  const teamFiles = srcFiles().filter((one) => one.startsWith("team/") && one.endsWith(".tsx")).map((one) => ({ one, text: stripComments(srcFile(one)) }));
  const pens = teamFiles.flatMap(({ one, text }) => [...text.matchAll(/(?:icon[:=]\s*\{?|as=\{)SquarePen\b[^\n]*/g)].map((hit) => `${one}: ${hit[0]}`));
  check("a SquarePen is never a chat, an edit or a rename", pens.filter((hit) => /New chat|Edit|Rename/.test(hit)), []);
  const chat = teamFiles.find((one) => one.one === "team/chat/ChatPage.tsx")?.text ?? "";
  check("the new chat is MessageSquarePlus", [/icon=\{MessageSquarePlus\} label="New chat"/.test(chat), /SquarePen/.test(chat.replace(/MessageSquarePlus/g, ""))], [true, false]);
  const openers = teamFiles.filter(({ text }) => /ui\.newTask\(/.test(text)).flatMap(({ one, text }) => [...text.matchAll(/<(?:Kit)?IconButton[^>\n]*onClick=\{\(\) => ui\.newTask\([^\n]*/g)].map((hit) => `${one}: ${hit[0]}`));
  check("every icon that opens the new-task window from a head is SquarePen named New task, or a plus inside a place on screen", openers.filter((hit) => !/icon=\{SquarePen\} label="New task"/.test(hit) && !/label=\{`New task in /.test(hit)), []);
  const pages = ["team/views/TasksPage.tsx", "team/projects/ProjectFrame.tsx"].map((one) => teamFiles.find((file) => file.one === one)?.text ?? "");
  check("the tasks page and a project page open it with SquarePen at every width", pages.map((text) => /icon=\{SquarePen\} label="New task"/.test(text)), [true, true]);

  const display = source("DisplayMenu.tsx");
  check("Display has no On the card, Description or Pull requests", [/On the card/.test(display), />\s*Description\s*</.test(display), /Pull requests/.test(display)], [false, false, false]);
  const { withLayout } = await import("../src/team/views/DisplayMenu.js");
  const held = { ...DEFAULT_DEFINITION, layout: "board" as const, group: "status" as const, card: ["description", "pulls", "kept"] };
  check("a saved card value survives every change of layout", (["table", "list", "lanes", "gantt", "board"] as const).map((layout) => withLayout(held, layout).card), Array(5).fill(["description", "pulls", "kept"]));
  const card = stripComments(srcFile("team/board/Card.tsx"));
  check("the card never draws the description and always draws its pull requests", [/task\.description/.test(card), /<CardPulls/.test(card)], [false, true]);
  check("the pull requests are asked for always, by one summary", [srcFile("team/git/hooks.ts").includes("export function useCardPulls()"), /useCardPulls\(\)/.test(stripComments(srcFile("team/board/Board.tsx"))), /useCardPulls\(\)/.test(source("Lanes.tsx"))], [true, true, true]);
  check("a view is not pinned from Display; a project still is", [/place\.kind === "project" \?/.test(source("TasksPage.tsx")), /type: "view"/.test(source("TasksPage.tsx"))], [true, false]);

  const { showsActivityFilter } = await import("../src/team/talk.js");
  const kinds = (...list: ("thread" | "event" | "run")[]) => list.map((kind) => ({ kind }));
  check(
    "the activity filter is drawn only with both comments and events",
    [showsActivityFilter(kinds()), showsActivityFilter(kinds("thread", "thread")), showsActivityFilter(kinds("event")), showsActivityFilter(kinds("run")), showsActivityFilter(kinds("thread", "event")), showsActivityFilter(kinds("run", "thread"))],
    [false, false, false, false, true, true],
  );
  check("the page draws the filter only where the function says", /showsActivityFilter\(all\)/.test(stripComments(srcFile("team/task/Activity.tsx"))) && /choose && \(\s*<div[^>]*>\s*<Tabs/.test(stripComments(srcFile("team/task/Activity.tsx"))), true);
  const subtasks = stripComments(srcFile("team/task/Subtasks.tsx"));
  check("a task with no subtasks shows one quiet add line and no card", [/children\.length === 0 && <AddLine label="Add subtasks"/.test(subtasks), /children\.length === 0 && \(\s*<FormGroup/.test(subtasks), subtasks.includes("ACT_WORD")], [true, false, false]);
}

process.stdout.write("\nthe team page: a filter says what is ticked and leaves what is ticked\n");
{
  const { tickCount } = await import("../src/team/views/filter.js");
  const { columnOpen } = await import("../src/team/views/verdict.js");
  const three = { match: "all" as const, rules: [{ field: "status" as const, values: ["todo", "in_progress", "in_review"] }] };
  const COLUMNS = ["backlog", "todo", "in_progress", "in_review", "blocked", "done"];
  const open = (filter: Parameters<typeof columnOpen>[0]): string[] => COLUMNS.filter((key) => columnOpen(filter, "status", key));
  const urgent = { field: "priority" as const, values: ["urgent"] };
  check("three ticks are 3, a fourth in another field is 4", [tickCount(three), tickCount({ ...three, rules: [...three.rules, urgent] })], [3, 4]);
  check("only the ticked columns stay, whatever else is asked", [open(three), open({ ...three, rules: [...three.rules, urgent] })], [["todo", "in_progress", "in_review"], ["todo", "in_progress", "in_review"]]);
  check("the others when it is turned round", open({ match: "all", rules: [{ ...three.rules[0]!, not: true }] }), ["backlog", "blocked", "done"]);
  check("with any of two fields a column may hold the other's tasks, so all stay", open({ match: "any", rules: [...three.rules, urgent] }), COLUMNS);
  check("nothing ticked shuts nothing", [open({ match: "all", rules: [] }), open({ match: "all", rules: [{ field: "status", values: [] }] })], [COLUMNS, COLUMNS]);
}
