import { check } from "./webcheck.env.js";

process.stdout.write("\nthe team page: subtasks under their task on the board\n");
{
  const { brothers, columnIndex, every, paged, seen, tied } = await import("../src/team/board/tie.js");
  const { filledTask } = await import("../src/team/ties.js");
  const one = (id: string, number: number, more: { parentId?: string; stage?: number; subPosition?: number } = {}) => filledTask({ id, number, title: id, ...more });
  const all = [one("c3", 8, { parentId: "p" }), one("c1", 6, { parentId: "p" }), one("other", 9), one("c2", 7, { parentId: "p" }), one("p", 5)];
  const byId = new Map(all.map((task) => [task.id, task]));
  const words = (rows: ReturnType<typeof tied>): unknown[] => rows.map((row) => (row.kids.length === 0 ? row.task.id : [row.task.id, ...words(row.kids)]));

  const rows = tied(all, byId);
  check("subtasks stand under their task in their own order, whatever the column's", words(rows), ["other", ["p", "c1", "c2", "c3"]]);
  check("nobody is lost and nobody stands twice", every(rows).map((task) => task.id).sort(), all.map((task) => task.id).sort());
  check("folded ones are walked over, and counted all the same", [seen(rows, new Set(["p"])).map((task) => task.id), every(rows).length], [["other", "p"], 5]);

  const apart = tied(all.filter((task) => task.id !== "p"), byId);
  check("apart from its task a subtask is an ordinary card that says whose it is", apart.map((row) => [row.task.id, row.step, row.from?.id ?? null]), [["c3", 0, "p"], ["c1", 0, "p"], ["other", 0, null], ["c2", 0, "p"]]);
  check("grouped by the parent nothing is tied a second time", tied(all, null).every((row) => row.kids.length === 0 && row.from === null), true);

  const deep = [one("a", 1), one("b", 2, { parentId: "a" }), one("c", 3, { parentId: "b" }), one("d", 4, { parentId: "c" })];
  check("two steps at most, and the deeper stand at the second", every(tied(deep, new Map(deep.map((task) => [task.id, task])))).length === 4 && tied(deep, new Map())[0]?.kids[0]?.kids.map((row) => [row.task.id, row.step]), [["c", 2], ["d", 2]]);
  const ring = [one("x", 1, { parentId: "y" }), one("y", 2, { parentId: "x" })];
  check("a ring of parents draws each once", every(tied(ring, new Map())).map((task) => task.id).sort(), ["x", "y"]);

  check("a page of cards never parts a family", [paged(rows, 1), paged(rows, 2)].map((cut) => every(cut).length), [1, 5]);
  check("brothers are those of one task, and a card that stands alone has none", [brothers(rows, "c2")?.map((task) => task.id), brothers(rows, "other")], [["c1", "c2", "c3"], null]);
  check("a card dropped under a family lands after all of it in the column's own order", [columnIndex(all, rows, "other", 0), columnIndex(all, rows, "other", 1)], [3, 4]);
}
