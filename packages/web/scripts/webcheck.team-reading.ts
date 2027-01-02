import { check } from "./webcheck.env.js";

const { viewKind } = await import("../src/ui/fileKind.js");
const { delimitedRows, delimiterOf, ROWS_MOST } = await import("../src/ui/delimited.js");
const { accessBody, choiceOf, widens } = await import("../src/team/machine/accessModel.js");

process.stdout.write("\na file read in place\n");
{
  const kind = (name: string, type: string): string | null => viewKind({ name, type });
  check("each kind by its type, its name only telling Markdown and tables apart", [kind("a.pdf", "application/pdf"), kind("a.ts", "text/plain"), kind("a.md", "text/plain"), kind("a.csv", "text/csv"), kind("a.json", "application/json"), kind("a.png", "image/png")], ["pdf", "text", "markdown", "table", "text", "image"]);
  check("a page and a drawing with a script are read as their source", [kind("page.html", "text/html; charset=utf-8"), kind("x.svg", "image/svg+xml")], ["text", "text"]);
  check("a name alone opens nothing", [kind("a.pdf", "application/octet-stream"), kind("a.zip", "application/zip")], [null, null]);

  const rows = (text: string, by = ","): string[][] => delimitedRows(text, by).rows;
  check("quotes hold commas, lines and quotes", rows('a,b\n"1,2","say ""hi""\nthere"\n'), [["a", "b"], ["1,2", 'say "hi"\nthere']]);
  check("a file from Windows leaves no mark in its last cell", rows("a,b\r\n1,2\r\n"), [["a", "b"], ["1", "2"]]);
  check("an empty line is no row, an empty cell is a cell", rows("a,b\n\n,2"), [["a", "b"], ["", "2"]]);
  check("what divides the cells is read off the name or the first line", [delimiterOf("a.tsv", "x"), delimiterOf("a.csv", "a;b;c\n1;2;3"), delimiterOf("a.csv", "a,b")], ["\t", ";", ","]);
  const long = delimitedRows(Array.from({ length: ROWS_MOST + 401 }, (_, i) => `${i},x`).join("\n"), ",");
  check("a long one is cut and says how many are left", [long.rows.length, long.more], [ROWS_MOST + 1, 400]);
}

process.stdout.write("\nwho may use a machine\n");
{
  const everyone = { mode: "everyone" as const, userIds: [] };
  const two = { mode: "people" as const, userIds: ["u1", "u2"] };
  const me = { mode: "private" as const, userIds: [] };
  check("a choice goes there and back", [two, everyone, me].map((one) => accessBody(choiceOf(one).choice, choiceOf(one).people)), [two, everyone, me]);
  check("nobody chosen is nothing to save", accessBody("people", []), null);
  check("the warning comes when somebody new gets in, and only then", [widens(me, two), widens(two, everyone), widens(two, { mode: "people", userIds: ["u1"] }), widens(two, { mode: "people", userIds: ["u1", "u3"] }), widens(everyone, two), widens(two, me)], [true, true, false, true, false, false]);
}
