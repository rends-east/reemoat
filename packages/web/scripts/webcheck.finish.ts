import { readdirSync, readFileSync, statSync } from "node:fs";
import { stripComments } from "./webcheck.source.js";
import { check } from "./webcheck.env.js";

process.stdout.write("\nthe finishing button ends a chain, the dark one leads on\n");

const SRC = new URL("../src/", import.meta.url);
const UI = new URL("../../ui/src/", import.meta.url);

const files = (base: URL, rel = ""): string[] =>
  readdirSync(new URL(rel, base)).flatMap((name) => {
    const path = `${rel}${name}`;
    return statSync(new URL(path, base)).isDirectory() ? (name === "gallery" ? [] : files(base, `${path}/`)) : /\.tsx$/.test(name) ? [path] : [];
  });

const buttons = (text: string): { finish: boolean; words: string }[] =>
  [...text.matchAll(/<(?:Kit)?Button\b([^>]*?)(?:kind|tone)="(primary|finish)"([^>]*)>([\s\S]{0,220}?)<\/(?:Kit)?Button>/g)].map((one) => ({
    finish: one[2] === "finish",
    words: (one[4] ?? "").replace(/<[^>]*>/g, " ").replace(/\{[^}]*\}/g, " ").replace(/\s+/g, " ").trim(),
  }));

const LEADS = /^(Next|New|Open|Close|Continue|Run|Sign in)\b/;
const ENDS = /^(Save|Create)\b/;
const badFinish: string[] = [];
const badPrimary: string[] = [];
for (const file of files(SRC)) {
  for (const one of buttons(stripComments(readFileSync(new URL(file, SRC), "utf8")))) {
    if (one.finish && LEADS.test(one.words)) badFinish.push(`${file}: ${one.words}`);
    if (!one.finish && ENDS.test(one.words)) badPrimary.push(`${file}: ${one.words}`);
  }
}
check("a finish button's words never begin with Next, New, Open, Close, Continue, Run or Sign in", badFinish, []);
check("a main button that says Save or Create is the finish one", badPrimary, []);

const holders = files(UI).filter((file) => /bg-finish/.test(readFileSync(new URL(file, UI), "utf8")));
check("bg-finish is written in the button alone", holders, ["Button.tsx"]);

const sized: string[] = [];
const loose: string[] = [];
for (const file of files(SRC)) {
  const text = stripComments(readFileSync(new URL(file, SRC), "utf8"));
  for (const one of text.matchAll(/<(?:Kit)?Button\b[^>]*?(?:kind|tone)="finish"[^>]*>/g)) if (/\b(?:size|flush)=/.test(one[0].replace(/size="sm"/, "")) || /\bsize=/.test(one[0])) sized.push(file);
  if (/<Dialog\b/.test(text)) {
    const outside = text.replace(/<DialogFoot>[\s\S]*?<\/DialogFoot>/g, "");
    if (/<(?:Kit)?Button\b[^>]*?(?:(?:kind|tone)="(?:primary|finish)"|\bsolid\b)/.test(outside)) loose.push(file);
  }
}
const SIZED_LEFT = new Set(sized).size;
check(`a finish button carries no size: ${SIZED_LEFT} screens still small, and no more than 27`, SIZED_LEFT <= 27, true);
const LOOSE_LEFT = new Set(loose).size;
check(`a dialog's main act stands in its foot: ${LOOSE_LEFT} dialogs still hold one outside it, and no more than 6`, LOOSE_LEFT <= 6, true);

{
  const views = new URL("../src/team/views/", import.meta.url);
  const list = stripComments(readFileSync(new URL("List.tsx", views), "utf8"));
  check("a List row keeps the priority's place when a task has no priority", /<span className="flex w-4 shrink-0 justify-center">\{task\.priority === "none" \? <PriorityMark/.test(list), true);
  check("no view writes the browser's own ellipsis", readdirSync(views).filter((name) => /\.tsx$/.test(name) && /text-ellipsis/.test(readFileSync(new URL(name, views), "utf8"))), []);
}

{
  const props = stripComments(readFileSync(new URL("Properties.tsx", UI), "utf8"));
  check("a property in a card takes the row's spare width, ends at the card's inner edge (no hidden chevron holds room), so a value melts only when the row has no room (`tools/ends.mjs` and `cut.mjs` measure it)", [/min-w-0 flex-1 flex-col items-end/.test(props), /\[&>\*\]:max-w-\[calc\(100%\+1rem\)\]/.test(props), /\[&_button>svg\]:hidden/.test(props)], [true, true, true]);
}
