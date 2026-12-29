import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const { filterQuery, filterRows, NO_FILTER, readFilter } = await import("../src/team/inbox.js");
const { parseWhen, snoozeChoices, untilWords } = await import("../src/team/inbox/when.js");
const { DEFAULT_DISPLAY, readDisplay } = await import("../src/team/inbox/display.js");
const { setPrefs, zoneInput } = await import("../src/team/prefs.js");
type Filter = import("../src/team/inbox.js").InboxFilter;
type Task = import("../src/team/inbox.js").InboxTask;

process.stdout.write("\nthe team page: until when a row sleeps\n");
{
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const kept = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) } });
  setPrefs({ timeZone: "America/New_York" });
  const from = (words: string): number => new Date(`${words}:00Z`).getTime();
  const said = (typed: string, now: number): string | null => {
    const at = parseWhen(typed, now);
    return at === null ? null : zoneInput(at);
  };
  // Tuesday, 29 December 2026, 15:30 in New York.
  const tuesday = from("2026-12-29T20:30");
  const table: [string, string | null][] = [
    ["2h", "2026-12-29T17:30"], ["90 min", "2026-12-29T17:00"], ["in 2 days", "2026-12-31T09:00"], ["3 weeks", "2027-01-19T09:00"],
    ["tomorrow", "2026-12-30T09:00"], ["Tomorrow 3pm", "2026-12-30T15:00"], ["tonight", "2026-12-29T18:00"],
    ["monday", "2027-01-04T09:00"], ["fri 3pm", "2027-01-01T15:00"], ["tue", "2027-01-05T09:00"], ["tue 5pm", "2026-12-29T17:00"], ["next friday", "2027-01-08T09:00"],
    ["3pm", "2026-12-30T15:00"], ["5pm", "2026-12-29T17:00"], ["15:45", "2026-12-29T15:45"], ["12am", "2026-12-30T00:00"], ["12pm", "2026-12-30T12:00"],
    ["dec 25", "2027-12-25T09:00"], ["25 dec 10:00", "2027-12-25T10:00"], ["dec 31", "2026-12-31T09:00"], ["2027-01-04", "2027-01-04T09:00"],
    ["", null], ["soon", null], ["25:00", null], ["13pm", null], ["feb 30", null], ["2026-12-01", null], ["2028-06-01", null], ["400 days", null], ["0h", null], ["5", null], ["2027-02-30", null],
  ];
  check("typed words are a moment on the reader's clock, or none", table.filter(([typed, want]) => said(typed, tuesday) !== want).map(([typed, want]) => [typed, said(typed, tuesday), want]), []);
  // Clocks go forward on 14 March 2027 at 2:00.
  const saturday = from("2027-03-13T20:00");
  check("nine is nine across a change of the clocks", [parseWhen("tomorrow", saturday), parseWhen("2h", from("2027-03-14T06:30"))], [from("2027-03-14T13:00"), from("2027-03-14T08:30")]);

  const offered = (now: number): string[] => snoozeChoices(now).map((one) => `${one.label} ${zoneInput(one.at)}`);
  check("the choices stand in order of time, past ones left out", offered(tuesday), [
    "In an hour 2026-12-29T16:30", "This evening 2026-12-29T18:00", "In 3 hours 2026-12-29T18:30", "Tomorrow 2026-12-30T09:00", "Next week 2027-01-04T09:00", "In a month 2027-01-29T09:00",
  ]);
  check("before nine the morning is offered, at night neither", [offered(from("2026-12-29T12:10"))[1], offered(from("2026-12-30T04:00")).filter((one) => one.startsWith("This"))], ["This morning 2026-12-29T09:00", []]);
  check("of two equal ones one stays, and a month from the 31st is a real day", [offered(from("2027-01-03T17:00")).filter((one) => one.includes("2027-01-04T09:00")).length, offered(from("2027-01-31T15:00")).at(-1)], [1, "In a month 2027-02-28T09:00"]);
  check("every choice is ahead at each hour of a year", Array.from({ length: 366 * 24 }, (_, hour) => tuesday + hour * 3_600_000).filter((now) => {
    const all = snoozeChoices(now);
    return all.length < 4 || all.some((one, at) => one.at <= now || (at > 0 && one.at <= all[at - 1]!.at));
  }), []);
  check("the end is said by the hour today, by the day after", [untilWords(from("2026-12-29T22:31"), tuesday), untilWords(from("2026-12-30T14:00"), tuesday), untilWords(from("2027-01-29T14:00"), tuesday)], ["17:31", "Wed 09:00", "Jan 29 09:00"]);
  if (before === undefined) Reflect.deleteProperty(globalThis, "localStorage");
  else Object.defineProperty(globalThis, "localStorage", before);
}

process.stdout.write("\nthe team page: what the inbox is narrowed to\n");
{
  const now = new Date(2026, 11, 29, 15, 30).getTime();
  const task = (more: Partial<Task> = {}): Task => ({ status: "todo", priority: "none", projectId: null, agentId: null, personId: null, labelIds: [], dueOn: null, closed: false, working: false, ...more });
  const tasks: Record<string, Task> = {
    a: task({ status: "in_progress", priority: "high", projectId: "p", agentId: "g", labelIds: ["l1", "l2"], dueOn: "2026-12-28", working: true }),
    b: task({ personId: "u", dueOn: "2026-12-29" }),
    c: task({ squadId: "s", dueOn: "2026-12-01", closed: true }),
  };
  const row = (taskId: string, kind: string, unread: boolean, from: string, days: number, more: object = {}) =>
    ({ taskId, kind, unread, actor: { type: "person", id: from }, at: now - days * 86_400_000, ...more });
  const rows = [row("a", "mentioned", true, "u1", 0, { kinds: ["mentioned", "assigned"], actors: ["u1", "u9"] }), row("b", "new_comment", false, "u2", 3), row("c", "assigned", true, "u1", 20), row("d", "doc_mentioned", true, "u3", 60)];
  const ids = (rules: Filter["rules"], held: string[] = []): string => filterRows(rows, { match: "all", rules }, (id) => tasks[id] ?? null, held, now).map((one) => one.taskId).join("");
  const table: [Filter["rules"], string][] = [
    [[], "abcd"],
    [[{ field: "unread", values: ["unread"] }], "acd"],
    [[{ field: "unread", values: ["unread"], not: true }], "b"],
    [[{ field: "kind", values: ["assigned"] }], "ac"],
    [[{ field: "from", values: ["u9", "u2"] }], "ab"],
    [[{ field: "received", values: ["today"] }], "a"],
    [[{ field: "received", values: ["7d"] }], "ab"],
    [[{ field: "received", values: ["30d"], not: true }], "d"],
    [[{ field: "status", values: ["todo"] }], "bc"],
    [[{ field: "status", values: ["todo"], not: true }], "a"],
    [[{ field: "priority", values: ["high"], not: true }], "bc"],
    [[{ field: "working", values: ["true"] }], "a"],
    [[{ field: "project", values: ["none"] }], "bc"],
    [[{ field: "assignee", values: ["s", "u"] }], "bc"],
    [[{ field: "assignee", values: ["none"] }], ""],
    [[{ field: "label", values: ["l2"] }], "a"],
    [[{ field: "due", values: ["overdue"] }], "a"],
    [[{ field: "due", values: ["today", "overdue"] }], "ab"],
    [[{ field: "due", values: ["week"], not: true }], "c"],
    [[{ field: "unread", values: ["unread"] }, { field: "kind", values: ["assigned", "new_comment"] }], "ac"],
  ];
  check("or within a field, and between, each turned round; what has no task answers nothing of one", table.filter(([rules, want]) => ids(rules) !== want).map(([rules, want]) => [rules, ids(rules), want]), []);
  check("the row being looked at stays though it is read", ids([{ field: "unread", values: ["unread"] }], ["b"]), "abcd");
  check("the choices of before are read over, nonsense is none", [readFilter('{"kind":"mentioned","projectId":"p","unread":true}').rules.map((one) => "field" in one && one.field), readFilter(""), readFilter("null"), readFilter('{"rules":[{"field":"nope","values":["x"]},{"field":"kind","values":["nope"]},null]}')], [["unread", "kind", "project"], NO_FILTER, NO_FILTER, NO_FILTER]);
  check("the archive is asked with the same", filterQuery({ match: "all", rules: [{ field: "unread", values: ["read"] }, { field: "assignee", values: ["none", "g"], not: true }] }, now), "&unread=0&assignee=none,g&not=assignee");
  check("a filter comes back from the device as it was left", readFilter(JSON.stringify({ match: "all", rules: table[3]![0] })), { match: "all", rules: table[3]![0] });
}

process.stdout.write("\nthe team page: how the inbox is drawn, and who may act on it\n");
{
  check("what is not kept is the default, what is kept stands", [readDisplay(null), readDisplay("{"), readDisplay('{"rows":7,"compact":"no"}'), readDisplay('{"rows":0,"compact":false,"count":false,"badge":false}')], [DEFAULT_DISPLAY, DEFAULT_DISPLAY, DEFAULT_DISPLAY, { rows: 0, compact: false, count: false, badge: false }]);
  const source = (file: string): string => stripComments(srcFile(`team/${file}`));
  check("finishing from the inbox asks the workspace for its own status", /status: "done"/.test(source("inbox/InboxList.tsx")), false);
}
