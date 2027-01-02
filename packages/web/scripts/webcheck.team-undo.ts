import { check } from "./webcheck.env.js";

const { changedFields, columnOrder, neighbours, undoStep } = await import("../src/team/board/undo.js");
const { csv, found } = await import("../src/team/views/export.js");
type Task = Parameters<typeof changedFields>[0];

const task = (over: Partial<Task> = {}): Task =>
  ({
    id: "t1", number: 5, key: "RMT-5", title: "Fix the door", status: "todo", priority: "low", agentId: null, personId: null, squadId: null, projectId: null, parentId: null, stage: null,
    labelIds: ["a", "b"], startOn: null, dueOn: null, position: 10, subPosition: null, properties: {}, ...over,
  }) as unknown as Task;
const back = (before: Task, after: Task, now: Task | undefined) => undoStep({ before, after, fields: changedFields(before, after) }, now);

process.stdout.write("\nundoing a change of a task\n");
{
  const before = task();
  const high = task({ priority: "high" });
  check("only what the press changed goes back, and nothing starts", back(before, high, high), { id: "t1", fields: ["priority"], lost: false, patch: { priority: "low", start: false } });
  check("what somebody changed since is left and said", back(before, high, task({ priority: "urgent" })), { id: "t1", fields: [], lost: true });
  check("what somebody changed beside it stays", back(before, high, task({ priority: "high", dueOn: "2027-02-01" })).patch, { priority: "low", start: false });
  check("a task gone since is said", back(before, high, undefined), { id: "t1", fields: [], lost: true });

  const both = task({ priority: "high", projectId: "p1" });
  const half = back(before, both, task({ priority: "high", projectId: "p2" }));
  check("of two changes the untouched one goes back", [half.fields, half.lost, half.patch], [["priority"], true, { priority: "low", start: false }]);

  const labelled = task({ labelIds: ["a", "c"] });
  const since = back(before, labelled, task({ labelIds: ["a", "c", "d"] }));
  check("a label put on since stays when labels go back", [since.patch?.labelIds?.slice().sort(), since.lost], [["a", "b", "d"], false]);

  const moved = back(before, task({ status: "done", position: 2 }), task({ status: "done", position: 2 }));
  check("a move across columns goes back as a move, starting nobody", [moved.move?.status, moved.move?.start, moved.patch], ["todo", false, undefined]);

  const agent = task({ agentId: "g1" });
  const given = back(agent, task({ personId: "u1" }), task({ personId: "u1" }));
  check("the former responsible comes back alone", given.patch, { agentId: "g1", personId: null, start: false });
  const crew = task({ agentId: "g1", squadId: "s1" });
  check("a squad comes back as a squad, not as its lead", back(crew, task(), task()).patch, { squadId: "s1", start: false });

  const counted = task({ properties: { x: 3 } });
  check("an own property never set before is emptied", back(before, counted, counted).patch, { properties: { x: null }, start: false });
  check("no change is no step", back(before, before, before), { id: "t1", fields: [], lost: false });
  check("its old neighbours that are still there hold its place", neighbours(["1", "2", "3", "4"], ["1", "4", "3"], "3"), { above: "1", below: "4" });
  check("the first goes first", neighbours(["3", "1"], ["1", "3"], "3"), { above: null, below: "1" });
  check("a column's order is its own", columnOrder([task({ id: "x", position: 9 }), task({ id: "y", position: 1 }), task({ id: "z", position: 5, status: "done" } as Partial<Task>)], "todo"), ["y", "x"]);
}

process.stdout.write("\na table as a file\n");
{
  check("commas, quotes and new lines stay in their cell", csv([["a,b", 'say "hi"', "two\nlines"], ["c", "", "d"]]), '"a,b","say ""hi""","two\nlines"\r\nc,,d\r\n');
  check("a cell that would run as a formula does not", csv([["=1+1", "@x", "+cmd"]]), "'=1+1,'@x,'+cmd\r\n");
  check("a number below zero stays a number", csv([["-5", "-2.5"]]), "-5,-2.5\r\n");
  check("a task is found by its words, its key and its number", [found(task(), "DOOR"), found(task(), "rmt-5"), found(task(), "#5"), found(task(), "window")], [true, true, true, false]);
}
