import { check } from "./webcheck.env.js";
import { classesOf, EXCEPTIONS, scan, scanAll, total } from "./webcheck.ui.scan.js";
import { LEFT } from "./webcheck.ui.table.js";

process.stdout.write("\nthe screens and the kit's laws\n");
{
  check("a distance, a size, a colour and a radius are found through their variants", classesOf("flex min-w-0 sm:px-4 hover:bg-raised [@media(pointer:coarse)]:min-h-11 rounded-lg text-xs"), ["px-4", "bg-raised", "min-h-11", "rounded-lg", "text-xs"]);
  check("placement is allowed", classesOf("flex min-w-0 flex-1 shrink-0 truncate hidden sm:block sticky overflow-y-auto grid-cols-2 w-72 max-w-3xl"), []);
  check("prose is not a class list", classesOf("The border of the rounded corner, p-4 apart"), []);
  check("a negative margin is a margin", classesOf("-mx-2 -mt-1"), ["-mx-2", "-mt-1"]);
  check("a class in a template literal is read", scan("const A = `flex ${on ? \"px-2\" : \"\"} gap-2`;").classes.map((one) => one.text), ["gap-2", "px-2"]);
  check("a comment does not count", scan("// p-4 gap-2\n/* mt-2 */\nconst a = 1;").classes, []);
  check("a hand-drawn control is counted", scan("<button type=\"button\"><input /><h2>a</h2></button>").tags.map((one) => one.text), ["<button>", "<input>", "<h2>"]);
  check("an exception draws what it likes", total(scan("<table className=\"p-4\">", "all")), 0);

  const now = scanAll();
  const rose: string[] = [];
  const fell: string[] = [];
  for (const [file, found] of now) {
    const held = LEFT[file] ?? 0;
    if (total(found) > held) rose.push(`${file}: ${held} -> ${total(found)} (${[...found.tags, ...found.classes].slice(0, 3).map((one) => `${one.line}:${one.text}`).join(" ")})`);
    else if (total(found) < held) fell.push(`${file}: ${held} -> ${total(found)}`);
  }
  check("no screen file writes more than the table says", rose, []);
  check("every file in the table is still there", Object.keys(LEFT).filter((file) => !now.has(file)), []);
  check("every exception names a file that is there", Object.keys(EXCEPTIONS).filter((file) => !now.has(file)), []);
  if (fell.length > 0) process.stdout.write(`  fewer than the table says, lower it: ${fell.length} files\n`);
}
