import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const { taskMenu, assigneeValue, PERSON } = await import("../src/team/board/menuOfTask.js");
type In = Parameters<typeof taskMenu>[0];
type Item = ReturnType<typeof taskMenu>[number];

const task = (id: string, over: Record<string, unknown> = {}) =>
  ({ id, key: `T-${id}`, status: "todo", priority: "low", agentId: null, personId: null, squadId: null, projectId: null, labelIds: [], startOn: null, dueOn: null, ...over }) as unknown as In["tasks"][number];
const said: string[] = [];
const acts = new Proxy({}, { get: (_t, name: string) => (...args: unknown[]) => void said.push(`${name}:${args.map(String).join(",")}`) }) as In["acts"];
const lists: In["lists"] = {
  statuses: [{ key: "todo", name: "To do" }, { key: "done", name: "Done" }],
  priorities: [{ key: "urgent", name: "Urgent" }, { key: "low", name: "Low" }, { key: "none", name: "No priority" }],
  agents: [{ id: "a1", name: "Builder", archived: false }, { id: "a2", name: "Courier", may: { start: false } }, { id: "a3", name: "Old", archived: true }] as unknown as In["lists"]["agents"],
  members: [{ userId: "u1", name: "Mira", email: null, role: "member" }] as unknown as In["lists"]["members"],
  squads: [{ id: "s1", name: "Crew", leaderId: "a1" }, { id: "s2", name: "Mail", leaderId: "a2" }] as unknown as In["lists"]["squads"],
  projects: [{ id: "p1", name: "Docs", archived: false }, { id: "p2", name: "Gone", archived: true }] as unknown as In["lists"]["projects"],
  labels: [{ id: "l1", name: "bug", color: "red" }, { id: "l2", name: "ui", color: "blue" }],
};
const marks: In["marks"] = { status: () => null, priority: () => null, agent: () => null, person: () => null, squad: () => null, label: () => null, dates: () => null };
const make = (tasks: In["tasks"], over: Partial<In> = {}): Item[] => taskMenu({ tasks, write: true, remove: true, order: { at: 1, of: 3 }, today: "2026-12-26", lists, marks, acts, ...over });
const names = (items: readonly Item[]): string[] => items.map((one) => (one.kind === "line" ? "-" : one.label));
const sub = (items: readonly Item[], label: string): Extract<Item, { kind: "sub" }> => items.find((one): one is Extract<Item, { kind: "sub" }> => one.kind === "sub" && one.label === label)!;

process.stdout.write("\nthe menu of a task\n");
{
  const one = make([task("1")]);
  check("one task: the whole menu in its order", names(one), ["Open", "Open in a new tab", "-", "Status", "Priority", "Assignee", "Project", "Labels", "Dates", "Relations", "-", "Rename…", "Create subtask", "Move", "-", "Copy link", "Copy link with title", "Copy key", "-", "Delete task…"]);
  check("a reader is offered no change and no delete", names(make([task("1")], { write: false, remove: false, order: null })), ["Open", "Open in a new tab", "-", "Copy link", "Copy link with title", "Copy key"]);
  const snoozed: string[] = [];
  const both = make([task("1")], { pin: { on: false, toggle: () => {} }, inbox: { unread: true, toggleRead: () => {}, choices: [{ label: "Tomorrow", value: "09:00", pick: () => void snoozed.push("t") }], ownTime: () => {} } });
  check("pinning and the inbox's acts stand between the properties and the links", names(both).slice(10, 18), ["-", "Rename…", "Create subtask", "Move", "Pin", "Snooze", "Mark as read", "-"]);
  (sub(both, "Snooze").items[0] as { onPick(): void }).onPick();
  check("a time of Snooze is the inbox's own", snoozed, ["t"]);
  const { titledLink } = await import("../src/team/board/menuOfTask.js");
  check("a title's brackets do not break its link", titledLink("RMT-5 Fix [x]", "https://a/b"), "[RMT-5 Fix \\[x\\]](https://a/b)");
  check("no Move where the order is not the board's own", names(make([task("1")], { order: null })).includes("Move"), false);
  check("delete is the one danger row and the last", (one.at(-1) as { danger?: boolean }).danger === true && one.filter((row) => row.kind === "act" && row.danger === true).length === 1, true);
  check("an unrightful delete is not drawn", names(make([task("1")], { remove: false })).includes("Delete task…"), false);

  const top = sub(make([task("1")], { order: { at: 0, of: 3 } }), "Move");
  check("Up and To the top are off at the top", top.items.map((row) => row.kind === "act" && row.disabled), [true, false, true, false]);
  const bottom = sub(make([task("1")], { order: { at: 2, of: 3 } }), "Move");
  check("Down and To the bottom are off at the bottom", bottom.items.map((row) => row.kind === "act" && row.disabled), [false, true, false, true]);

  check("Status says its value at the right", [sub(one, "Status").value, sub(one, "Priority").value, sub(one, "Assignee").value, sub(one, "Project").value], ["To do", "Low", "Unassigned", "No project"]);
  check("Status ticks the one the task has", sub(one, "Status").items.map((row) => row.kind === "pick" && row.checked), [true, false]);
  check("Assignee and Project are searched, Labels too", [sub(one, "Assignee").search, sub(one, "Project").search, sub(one, "Labels").search, sub(one, "Status").search], [true, true, true, undefined]);
  check("an archived project is not offered", sub(one, "Project").items.map((row) => (row.kind === "pick" ? row.label : "")), ["No project", "Docs"]);

  const who = sub(one, "Assignee").items.map((row) => (row.kind === "line" ? "-" : row.kind === "heading" ? `# ${row.label}` : row.label));
  check("Assignee: squads, agents, people, in that order, an archived agent left out", who, ["Unassigned", "# Squads", "Crew", "Mail", "# Agents", "Builder", "Courier", "# People", "Mira"]);
  const barred = sub(one, "Assignee").items.filter((row) => row.kind === "act").map((row) => (row.kind === "act" ? `${row.label}:${row.disabled}:${row.hint}` : ""));
  check("one the person may not start is shown off, with why", barred, ["Mail:true:You may not start its leader", "Courier:true:You may not start it"]);
  said.length = 0;
  (sub(one, "Assignee").items.find((row) => row.kind === "pick" && row.label === "Mira") as { onPick(): void }).onPick();
  check("pressing a person gives the task to that one", said, ["assign:person:u1"]);
  check("a squad, a person and an agent are told apart in one value", [assigneeValue(task("1", { squadId: "s1", agentId: "a1" })), assigneeValue(task("1", { personId: "u1" })), assigneeValue(task("1", { agentId: "a1" })), assigneeValue(task("1"))], ["squad:s1", "person:u1", "a1", ""]);

  const tick = sub(make([task("1", { labelIds: ["l1"] })]), "Labels");
  check("Labels stay open while ticking, and tick what is there", tick.items.map((row) => row.kind === "pick" && [row.checked, row.keep]), [[true, true], [false, true]]);
  said.length = 0;
  for (const row of tick.items) if (row.kind === "pick") row.onPick();
  check("ticking removes what is on and adds what is off", said, ["labels:,l1", "labels:l2,"]);
  check("Labels says the names it holds", sub(make([task("1", { labelIds: ["l1", "l2"] })]), "Labels").value, "bug, ui");

  let held: Parameters<In["marks"]["dates"]>[0] | null = null;
  const dated = sub(make([task("1", { dueOn: "2026-12-28" })], { marks: { ...marks, dates: (span) => ((held = span), span.onPick("start", "2026-12-27"), null) } }), "Dates");
  check("the days are said as the kit says them", [dated.value, sub(make([task("1", { startOn: "2026-12-27", dueOn: "2026-12-28" })]), "Dates").value, sub(one, "Dates").value], ["Due Dec 28", "Dec 27 – Dec 28", undefined]);
  check("they are found by either word", dated.words, ["start", "due"]);
  said.length = 0;
  let closed = 0;
  (dated.items[0] as unknown as { render(close: () => void): unknown }).render(() => (closed += 1));
  const shownSpan = held as Parameters<In["marks"]["dates"]>[0] | null;
  check("a day picked is written and the menu stays", [shownSpan?.start, shownSpan?.due, said, closed], [null, "2026-12-28", ["date:start,2026-12-27"], 0]);
}

process.stdout.write("\nwhat is tried before it is sent\n");
{
  const { triedFirst, TRIED_FIRST } = await import("../src/team/board/select.js");
  check("every field that may start a run is tried first: a status, an agent, a squad", ["status", "agentId", "squadId"].map((key) => triedFirst({ [key]: "x" })), [true, true, true]);
  check("and the list says no more than the three and what a refusal needs", [...TRIED_FIRST], ["status", "agentId", "squadId", "personId", "projectId"]);
  check("a label or a day is not", [triedFirst({ priority: "low" }), triedFirst({ dueOn: "2026-12-28" }), triedFirst({})], [false, false, false]);
  const demo = stripComments(srcFile("team/demoBatch.ts"));
  check("the demo counts a squad's leader as the one that starts", /change\.squadId != null \? leader\?\.\(change\.squadId\)/.test(demo), true);
  const server = stripComments(srcFile("../../team/src/edits.ts"));
  check("the server judges a squad in the same write its dry run takes back", [/change\.squadId !== undefined/.test(server), /if \(batch\.dry\) throw new Undone\(\)/.test(server)], [true, true]);
}

process.stdout.write("\nthe menu of several\n");
{
  const many = make([task("1"), task("2", { status: "done", priority: "low", labelIds: ["l1"] }), task("3", { priority: "urgent", labelIds: ["l1", "l2"] })]);
  check("titled by how many, with what a bar can do and no more", names(many), ["3 tasks", "-", "Status", "Priority", "Assignee", "Project", "Labels", "Dates", "-", "Delete 3 tasks…"]);
  check("a value they do not share is not said", [sub(many, "Status").value, sub(many, "Priority").value], [undefined, undefined]);
  check("a value they share is", sub(make([task("1"), task("2")]), "Priority").value, "Low");
  check("a label is ticked only where every one has it", sub(many, "Labels").items.map((row) => row.kind === "pick" && row.checked), [false, false]);
  const some = sub(make([task("1", { labelIds: ["l1"] }), task("2")]), "Labels").items[0] as { checked: boolean; mixed?: boolean; onPick(): void };
  said.length = 0;
  some.onPick();
  check("a label only some have is a dash, and a press gives it to all", [some.checked, some.mixed, said], [false, true, ["labels:l1,"]]);
  let mixed: unknown = "none";
  const days = sub(make([task("1", { dueOn: "2026-12-28" }), task("2")], { marks: { ...marks, dates: (span) => ((mixed = span.mixed), null) } }), "Dates");
  (days.items[0] as unknown as { render(close: () => void): unknown }).render(() => {});
  check("days that differ are told to the calendar, so Clear is still offered", mixed, { start: false, due: true });
  check("a label on all of them is ticked", sub(make([task("1", { labelIds: ["l1"] }), task("2", { labelIds: ["l1"] })]), "Labels").items.map((row) => row.kind === "pick" && row.checked), [true, false]);
}

process.stdout.write("\nwhere the menu opens\n");
{
  const card = stripComments(srcFile("team/board/Card.tsx"));
  const menu = stripComments(srcFile("team/board/TaskMenu.tsx"));
  check("the card draws no menu of its own and clicks no hidden button", [/MoveMenu/.test(card), /querySelector<HTMLButtonElement>\('\[aria-label\^="Actions for"\]'\)/.test(card)], [false, false]);
  check("a card asks the layout's one menu, on a right click, a key and its dots", [/menuClick\(event/.test(card), /menuKey\(event/.test(card), /<TaskDots/.test(card)], [true, true, true]);
  check("ContextMenu and Shift+F10 are the keys", /key === "ContextMenu" \|\| \(event\.key === "F10" && event\.shiftKey\)/.test(menu), true);
  check("a finger's long press is the drag's: the right click is refused under a coarse pointer", /matchMedia\("\(pointer: coarse\)"\)\.matches\) return/.test(menu), true);
  check("what happens inside the menu never reaches the card's drag", /onPointerDown=\{STOP\} onClick=\{STOP\} onContextMenu=\{STOP\}/.test(menu), true);
  check("the dots are the row's, hidden until hover, focus or open, always shown under a finger", [/group-hover\/row:opacity-100/.test(menu), /group-focus-within\/row:opacity-100/.test(menu), /pointer:coarse\)\]:opacity-100/.test(menu), /aria-expanded:opacity-100/.test(menu)], [true, true, true, true]);
  for (const file of ["board/Board", "views/Lanes", "views/List", "views/Table"]) {
    const text = stripComments(srcFile(`team/${file}.tsx`));
    check(`${file} has one menu and draws it once`, [(text.match(/useTaskMenu\(/g) ?? []).length, (text.match(/\{menu\.node\}/g) ?? []).length], [1, 1]);
  }
  check("Board and Lanes tell the menu where a task stands, and List and Table do not", ["board/Board", "views/Lanes", "views/List", "views/Table"].map((file) => /place:/.test(stripComments(srcFile(`team/${file}.tsx`)))), [true, true, false, false]);
  const assign = stripComments(srcFile("team/board/Assign.tsx"));
  check("the picker value of a person is spelled once on each side", [new RegExp(`const PERSON = "${PERSON}"`).test(assign), PERSON], [true, "person:"]);
}
