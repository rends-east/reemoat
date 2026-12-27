import { scanAll, total } from "./webcheck.ui.scan.js";

// tsx packages/web/scripts/uileft.ts [folder under src/] [--lines]
const args = process.argv.slice(2);
const folder = args.find((one) => !one.startsWith("--")) ?? "";
const lines = args.includes("--lines");
const rows = [...scanAll()].filter(([file, found]) => file.startsWith(folder) && total(found) > 0).sort((a, b) => total(b[1]) - total(a[1]));
let sum = 0;
for (const [file, found] of rows) {
  sum += total(found);
  process.stdout.write(`${String(total(found)).padStart(5)}  ${file}  (${found.classes.length} classes, ${found.tags.length} tags)\n`);
  if (lines) for (const hit of [...found.tags, ...found.classes].sort((a, b) => a.line - b.line)) process.stdout.write(`         ${hit.line}: ${hit.text}\n`);
}
process.stdout.write(`${String(sum).padStart(5)}  in ${rows.length} files\n`);
