import { check } from "./webcheck.env.js";
import type { Node } from "@tiptap/pm/model";

const { canon, parse, schema, write } = await import("../src/team/editor/codec.js");

process.stdout.write("\nthe team page: a document's text through the editor and back\n");

const WHOLE = `# A plan

Some **bold**, *slanted*, ~~gone~~, \`code\`, ==lit== and a [link](https://a.example/x "t").
A second line of it.

* one
* two
    * deep, indented by four
    - other marker

3) third
4) fourth

- [ ] open
- [x] done [@Ann](mention://member/u_1)

> quoted
> on

> [!WARNING]
> Mind the gap.

<details open>
<summary>More</summary>

Inside, a list:

- a

</details>

~~~~js
const a = "\`\`\`";
~~~~

| a | b |
|:--|--:|
| 1 \\| 2 | \`x\` |

***

![shot](attachment://f_1)
!file[notes.pdf](attachment://f_2)

$$
x^2
$$

Setext
======

A footnote[^1] and [ref][r].

[^1]: Said below.

[r]: https://b.example "T"

<div align="center"><b>raw</b></div>

Costs $5 and $6. Snake_case_name, 2 * 3 * 4, a\\*b.  
Broken by two spaces.
`;

const corpus: Record<string, string> = {
  whole: WHOLE,
  "windows lines": WHOLE.replaceAll("\n", "\r\n"),
  empty: "",
  "blank lines alone": "\n\n  \n",
  "no last line end": "# a\n\ntext",
  "many blank lines": "\n\n\na\n\n\n\nb\n\n\n",
  "tight blocks": "# a\ntext\n- x\n- y\n```\ncode\n```\nafter\n***\n",
  "an open fence": "a\n\n```js\nnever closed\n",
  tabs: "-\ta\n\n\tb\n\n\tcode\n",
  "a loose list": "- a\n\n- b\n\n  more of b\n\n      code in b\n",
  "a task in a quote": "> - [ ] a\n>   - [X] b\n",
  "odd html": "<details>\n<summary>a</summary>\nno blank line\n</details>\n\n<!-- hidden -->\n\n<script>alert(1)</script>\n",
  "entities and escapes": "&amp; &lt;b&gt; \\# no \\- no &nbsp;x\n",
  "unicode": "﻿Привет, **мир** 👩‍👩‍👧 ​здесь\n",
  "a table with holes": "a|b\n-|-\n1\n|2|3|4|\n",
};

const kindsOf = (doc: Node): string[] => {
  const out: string[] = [];
  doc.forEach((node) => out.push(canon(node)));
  return out;
};
/** Every block as if somebody had changed it. */
const stripped = (doc: Node): Node => {
  const blocks: Node[] = [];
  doc.forEach((node) => blocks.push(node.type.create({ ...node.attrs, src: null }, node.content, node.marks)));
  return doc.type.create(doc.attrs, blocks);
};
const saidOf = (doc: Node): string => kindsOf(doc).filter((one) => one !== canon(schema.nodes["paragraph"]!.create())).join("\n");

check("a text nobody touched comes back byte for byte", Object.entries(corpus).filter(([, text]) => write(parse(text)) !== text).map(([name]) => name), []);
check("written anew it means the same, and writing it again changes nothing", Object.entries(corpus).filter(([, text]) => {
  const doc = stripped(parse(text));
  const anew = write(doc);
  const again = parse(anew);
  return saidOf(again) !== saidOf(doc) || write(stripped(again)) !== anew;
}).map(([name]) => name), []);

/** The text of one top block changed as typing does it: a word at its first text. */
function typed(doc: Node, at: number, word: string): { doc: Node; from: number; to: number } | null {
  const block = doc.child(at);
  let done = false;
  const put = (node: Node): Node => {
    // A raw block is its own source: a word there may make anything of it.
    if (done || node.type.name === "rawBlock") return node;
    if (node.isText) {
      done = true;
      return schema.text(word + node.text!, node.marks);
    }
    if (node.isLeaf) return node;
    const children: Node[] = [];
    node.forEach((child) => children.push(put(child)));
    return node.type.create(node.attrs, children, node.marks);
  };
  const next = put(block);
  if (!done) return null;
  const blocks: Node[] = [];
  let before = (doc.attrs["lead"] as string).length;
  doc.forEach((node, _offset, index) => {
    if (index < at) before += (node.attrs["src"] as string).length + (node.attrs["gap"] as string).length;
    blocks.push(index === at ? next : node);
  });
  return { doc: doc.type.create(doc.attrs, blocks), from: before, to: before + (block.attrs["src"] as string).length };
}

const wrong: string[] = [];
for (const [name, text] of Object.entries(corpus)) {
  const doc = parse(text);
  for (let at = 0; at < doc.childCount; at += 1) {
    const change = text.trim() === "" ? null : typed(doc, at, "Word ");
    if (change === null) continue;
    const out = write(change.doc);
    if (!out.startsWith(text.slice(0, change.from)) || !out.endsWith(text.slice(change.to))) wrong.push(`${name} ${at}: ${JSON.stringify(out.slice(Math.max(0, change.from - 20), change.from + 60))}`);
    else if (saidOf(parse(out)) !== saidOf(change.doc)) wrong.push(`${name} ${at} means another thing: ${JSON.stringify(out.slice(change.from, change.from + 80))}`);
  }
}
check("a word typed in one block changes that block's lines alone, and is read back as written", wrong.slice(0, 6), []);

/** A seeded run, so a failure can be had again. */
let seed = 20261229;
const rand = (n: number): number => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return Math.floor((seed / 0x80000000) * n);
};
const PIECES = ["a", "b c", "**b**", "*i*", "`c`", "~~s~~", "==h==", "[l](u)", "![p](attachment://f)", "\\*", "_", "*", "**", "`", "~~", "==", "$$", "$", "<b>", "</b>", "<!--", "-->", "&amp;", "|", "[", "]", "(", ")", "[^1]", "[^1]: n", "[r]: u", "#", "##", "-", "+", "1.", "2)", "- [ ]", "- [x]", ">", "> [!NOTE]", "```", "~~~", "---", "===", "***", "<details>", "<summary>s</summary>", "</details>", "  ", "    ", "\t", "http://a.example", "mention", "!file[a](attachment://f)", "| a | b |", "|-|-|", "\\", "é", "👍", " "];
const GLUE = [" ", " ", " ", "", "\n", "\n", "\n\n", "\n\n", "\n\n\n", "\r\n"];
const soup = (): string => Array.from({ length: 2 + rand(22) }, () => PIECES[rand(PIECES.length)]! + GLUE[rand(GLUE.length)]!).join("");
const lost: string[] = [];
const moved: string[] = [];
const spread: string[] = [];
for (let n = 0; n < 6000; n += 1) {
  const text = soup();
  const doc = parse(text);
  if (write(doc) !== text) lost.push(JSON.stringify(text));
  if (n % 2 === 0) {
    const anew = stripped(doc);
    const out = write(anew);
    if (saidOf(parse(out)) !== saidOf(anew)) moved.push(`${JSON.stringify(text)} -> ${JSON.stringify(out)}`);
  } else if (doc.childCount > 0 && text.trim() !== "") {
    const change = typed(doc, rand(doc.childCount), "Word ");
    if (change === null) continue;
    const out = write(change.doc);
    if (!out.includes(text.slice(0, change.from).trimEnd()) || saidOf(parse(out)) !== saidOf(change.doc)) spread.push(`${JSON.stringify(text)} -> ${JSON.stringify(out)}`);
  }
}
const shown = (list: string[]): [number, string[]] => [list.length, [...list].sort((a, b) => a.length - b.length).slice(0, 5)];
check("6000 texts of any marks in any order come back byte for byte", shown(lost), [0, []]);
check("written anew they mean what they meant", shown(moved), [0, []]);
check("a word typed in one of them leaves the rest as it was", shown(spread), [0, []]);

const { EditorState } = await import("@tiptap/pm/state");
const { bring } = await import("../src/team/editor/bring.js");
const { locate, passageAt, readText } = await import("../src/team/editor/textView.js");

/** The open document after somebody else's text has come in, and where a caret in it went. */
const arrive = (from: string, to: string, caret = 0): { text: string; valid: boolean; caret: number } => {
  let state = EditorState.create({ doc: parse(from) });
  const TextSelection = state.selection.constructor as unknown as { near($at: unknown): typeof state.selection };
  state = state.apply(state.tr.setSelection(TextSelection.near(state.doc.resolve(Math.min(caret, state.doc.content.size)))));
  const editor = { get state() { return state; }, view: { dispatch: (tr: typeof state.tr) => void (state = state.apply(tr)) } };
  bring(editor as never, parse(to).toJSON());
  let valid = true;
  try {
    state.doc.check();
  } catch {
    valid = false;
  }
  return { text: write(state.doc), valid, caret: state.selection.from };
};
const strayed: string[] = [];
const names = Object.keys(corpus);
for (const a of names) for (const b of names) if (arrive(corpus[a]!, corpus[b]!).text !== corpus[b]) strayed.push(`${a} -> ${b}`);
for (let n = 0; n < 2500; n += 1) {
  const from = soup();
  // Half the time the newcomer is the same text with one piece changed, as an agent's edit is.
  const cut = rand(from.length + 1);
  const to = n % 2 === 0 ? soup() : from.slice(0, cut) + PIECES[rand(PIECES.length)]! + from.slice(cut + rand(4));
  try {
    const got = arrive(from, to, rand(40));
    if (got.text !== to || !got.valid) strayed.push(`${JSON.stringify(from)} -> ${JSON.stringify(to)}: ${JSON.stringify(got.text)}`);
  } catch (cause) {
    strayed.push(`${JSON.stringify(from)} -> ${JSON.stringify(to)}: ${(cause as Error).message.slice(0, 80)}`);
  }
}
check("somebody else's text put into an open document is written as it came", shown(strayed), [0, []]);
{
  const before = "# Plan\n\nfirst\n\nsecond here\n";
  const at = readText(parse(before)).from[readText(parse(before)).text.indexOf("here")]!;
  check("a caret stays by its word when a block is added above it", arrive(before, "# Plan\n\nnew one\n\nfirst\n\nsecond here\n", at).caret - at, "new one".length + 2);
}

const far: string[] = [];
for (let n = 0; n < 1500; n += 1) {
  const read = readText(parse(n % 10 === 0 ? WHOLE : soup() + soup()));
  if (read.text.trim() === "") continue;
  const a = rand(read.text.length);
  const b = Math.min(read.text.length - 1, a + rand(30));
  const passage = passageAt(read, read.from[a]!, read.to[b]!);
  // Signs alone are nobody's subject.
  if (passage === null || !/[\p{L}\p{N}]/u.test(passage.quote)) continue;
  const found = locate(read, passage);
  if (found === null) far.push(JSON.stringify(passage));
}
check("words a discussion is about are found again where they were taken", shown(far), [0, []]);
{
  const read = readText(parse("red fox here.\n\nBlue: red **fox** there.\n"));
  const second = read.text.lastIndexOf("red fox");
  check("a passage carries the words around it, so the second of two alike is meant", locate(read, passageAt(read, read.from[second]!, read.to[second + 6]!)!)?.from, read.from[second]);
}
{
  const long = Array.from({ length: 900 }, (_, i) => `## Part ${i}\n\nSome **words** of part ${i}, with a [link](https://a.example/${i}).\n\n- one\n- two\n`).join("\n");
  const doc = parse(long);
  write(doc);
  const change = typed(doc, 900, "x")!;
  const start = performance.now();
  const same = write(change.doc).length === long.length + 1;
  const spent = performance.now() - start;
  check(`a letter typed in a text of ${Math.round(long.length / 1000)} thousand signs is written within a frame or two`, [same, spent < 40 ? "in time" : `${Math.round(spent)} ms`], [true, "in time"]);
}

process.stdout.write("\nthe team page: a message box replaces nothing\n");
{
  const { readFileSync } = await import("node:fs");
  const { asTyped } = await import("../src/team/plainLine.js");
  const lines = ["3) do it", "1. x", "- x", "# x", "> x", "**b**", "_c_", "`c`", "```", "[x](http://a.b)", "---", "rm *.log", "C:\\dir\\*", "<b>", "&amp;", "--", "(c)", ":)", "a_b", "~~x~~", "==x=="];
  const { hardBreak, paragraph } = schema.nodes;
  const sent = (rows: string[]): string => write(schema.nodes["doc"]!.create(null, paragraph!.create(null, rows.flatMap((row, at) => [...(at === 0 ? [] : [hardBreak!.create()]), schema.text(row)]))));
  const words = (node: Node): string => node.textBetween(0, node.content.size, "\n", "\n");
  check("each line typed is read back as typed, alone and over another", lines.filter((line) => words(parse(sent([line]))) !== line || words(parse(sent([line, line]))) !== `${line}\n${line}`), []);
  check("and a copy of it carries no backslash", lines.filter((line) => asTyped(sent([line, "end"])).trimEnd() !== `${line}\nend`), []);
  check("code and a mention keep every sign", [asTyped("`a\\*b`"), asTyped("```\n\\*\n```"), asTyped("[@a\\_b](mention://agent/g_1) \\*")], ["`a\\*b`", "```\n\\*\n```", "[@a\\_b](mention://agent/g_1) *"]);
  const pattern = (file: string): string | undefined => /^const ESCAPED = (.+);$/m.exec(readFileSync(new URL(file, import.meta.url), "utf8"))?.[1];
  check("the server takes off the same as the page", [pattern("../../team/src/text.ts") === pattern("../src/team/plainLine.ts"), pattern("../src/team/plainLine.ts") !== undefined], [true, true]);
  const start = performance.now();
  for (const bad of ["[", "[a", "[\\]", "> ", "`", "\\", "&#x1"]) asTyped(bad.repeat(Math.floor(65_536 / bad.length)));
  const spent = performance.now() - start;
  check("the longest message of brackets holds nobody up", spent < 600 ? "in time" : `${Math.round(spent)} ms`, "in time");
  const behaviour = readFileSync(new URL("../src/team/editor/behaviour.ts", import.meta.url), "utf8");
  check("a box has no rule that rewrites what is typed", [/inputRules\(\{ rules: hands\(\)\.box \? \[\] :/.test(behaviour), /keepsEnter/.test(behaviour)], [true, false]);
}
