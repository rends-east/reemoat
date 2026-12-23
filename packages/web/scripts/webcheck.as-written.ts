import { createElement } from "react";
import { drawnRuns } from "@reemoat/protocol";
import type { MachineConnection } from "../src/machine.js";
import { check, report } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

// What an agent wrote is drawn as it was written: hidden characters, links, tables and nesting (Q3.774, Q3.775), and the keys and
// pastes a person writes with.

const { otherSite } = await import("../src/ui/links.js");
const { pasteIsText } = await import("../src/attach.js");
const { composing, entered, shouldSend } = await import("../src/keys.js");
const { MAX_MARKDOWN_DEPTH, piledUp } = await import("../src/ui/mdshallow.js");

process.stdout.write("\nwhat a card being approved may not hide\n");
{
  const said = (text: string): string => drawnRuns(text).map((run) => (run.hidden ? `[${run.text}]` : run.text)).join("");
  check("ordinary text is one run, untouched", drawnRuns("rm -rf build\n\tдома 🙂"), [{ text: "rm -rf build\n\tдома 🙂", hidden: false }]);
  check("an order mark is named where it stands", said("safe‮txt"), "safe[U+202E]txt");
  check("and so is a character of no width, and one outside the first plane", said("a​b\u{E0041}c"), "a[U+200B]b[U+E0041]c");
  check("a CRLF is a line's end, a CR alone hides the line before it", [said("one\r\ntwo\r"), said("rm -rf ~\recho hi")], ["one\r\ntwo\r", "rm -rf ~[U+000D]echo hi"]);
  check("and nothing at all is one empty run", drawnRuns(""), [{ text: "", hidden: false }]);

  const card = stripComments(srcFile("ui/PermissionCard.tsx"));
  check("no box on the card is a bare <pre>: each says there is more, and names what it hides", /<pre\b/.test(card), false);
  for (const field of ["context.command", "context.body", "context.target", "context.rawInput"]) {
    report(`${field} goes through that box`, card.includes(`<Verbatim text={${field}}`), "ui/PermissionCard.tsx");
  }
  report("a diff's words are named the same way", (stripComments(srcFile("ui/DiffView.tsx")).match(/<Drawn\b/g) ?? []).length >= 4, "ui/DiffView.tsx");
}

process.stdout.write("\na link that says one site and goes to another\n");
{
  check("is followed by where it goes", otherSite("github.com", "https://evil.example/login"), "evil.example");
  check("with a scheme and a path in its words too", otherSite("https://github.com/a/b", "https://github.com.evil.example/a/b"), "github.com.evil.example");
  check("and nothing is added where the two agree, www or not", [otherSite("www.github.com/a", "https://github.com/a"), otherSite("GitHub.com", "https://github.com/")], [null, null]);
  check("nor to words that name no site", [otherSite("the docs", "https://a.example/"), otherSite("v1.2.3", "https://a.example/"), otherSite("", "https://a.example/")], [null, null, null]);
  check("nor to a file's name that could be one", [otherSite("README.md", "https://github.com/a/README.md"), otherSite("install.sh", "https://a.example/install.sh")], [null, null]);
  check("nor to an address to write to", otherSite("example.com", "mailto:me@other.example"), null);
}

process.stdout.write("\nwhat a message's markdown keeps\n");
{
  const { renderToStaticMarkup } = await import("react-dom/server");
  const React = await import("react");
  (globalThis as Record<string, unknown>)["React"] = React;
  const { Markdown } = await import("../src/ui/Markdown.js");
  const html = (text: string): string => renderToStaticMarkup(createElement(Markdown, { text }));
  const words = (text: string): string => html(text).replace(/<[^>]*>/g, "");

  check("two approximations are not a line through what is between them", [/<del/.test(html("~5 min, then ~10 min")), /<del/.test(html("~~gone~~"))], [false, true]);
  const aligned = "| a | b |\n|---|--:|\n| x | 12 |";
  const broken = "| a |\n|---|\n| one<br>two |";
  const misleading = "[github.com](https://evil.example/x)";
  report("a column keeps the side it was aligned to", /<td[^>]*text-align:\s*right/.test(html(aligned)), html(aligned));
  report("a cell's <br> is a line break", /one<br\/?>\s*two/.test(html(broken)), html(broken));
  report("a link that misleads says so in the message", /github\.com<\/a><span[^>]*> \(evil\.example\)/.test(html(misleading)), html(misleading));

  const quoted = `${"> ".repeat(180)}the end`;
  const nested = html(quoted);
  check("nesting stops at the bound", (nested.match(/<blockquote/g) ?? []).length <= MAX_MARKDOWN_DEPTH, true);
  report("with the words past it still there", words(quoted).includes("the end"), words(quoted).slice(-40));
  check("a line opening hundreds of quotes or lists is never parsed", [piledUp("> ".repeat(300)), piledUp("- ".repeat(300)), piledUp("1. ".repeat(300))], [true, true, true]);
  check("while rules, dividers and long lines are", [piledUp("-".repeat(400)), piledUp("> ".repeat(20)), piledUp("word ".repeat(400))], [false, false, false]);
  const piled = "> ".repeat(8000) + "still here";
  const before = performance.now();
  const there = words(piled).includes("still here");
  const took = Math.round(performance.now() - before);
  report("and it is drawn as it was written, at once", there && took < 1_000, `${took} ms`);
  report("one message that cannot be drawn does not take the screen with it", /<PlainOnError text=\{text\}>/.test(srcFile("ui/Markdown.tsx")), "PlainOnError around the parser");
}

process.stdout.write("\nan Enter that ends a word, and a paste that is words\n");
{
  const enter = { key: "Enter", shiftKey: false, metaKey: false, ctrlKey: false, altKey: false };
  check("WebKit's 229 is a composition even after it says it ended", [composing({ ...enter, isComposing: false, keyCode: 229 }), composing({ ...enter, keyCode: 13 })], [true, false]);
  check("so it sends nothing", [shouldSend({ ...enter, keyCode: 229 }), shouldSend({ ...enter, keyCode: 13 })], [false, true]);
  const field = (key: string, keyCode: number, isComposing: boolean): boolean => entered({ key, keyCode, nativeEvent: { isComposing } });
  check("and submits no field", [field("Enter", 13, false), field("Enter", 229, false), field("Enter", 13, true), field("a", 65, false)], [true, false, false, false]);
  for (const file of ["ui/AgentBuilder.tsx", "ui/NewSession.tsx", "ui/SessionMenu.tsx", "ui/settings/AgentsPanel.tsx", "ui/board/TaskScreen.tsx"]) {
    const source = stripComments(srcFile(file));
    check(`${file} asks that of every Enter`, [/entered\(/.test(source), /event\.key === "Enter"/.test(source)], [true, false]);
  }

  const picture = [{ type: "image/png" }];
  check("cells copied from a spreadsheet are their text, not the picture beside it", pasteIsText(picture, "1\t2", "<table><tr><td>1</td><td>2</td></tr></table>"), true);
  check("a picture copied from a page is the picture", pasteIsText(picture, "https://a.example/x.png", '<meta charset="utf-8"><img src="https://a.example/x.png">'), false);
  check("a style sheet and a blank are not words", pasteIsText(picture, "x", "<style>p{color:red}</style><p>&nbsp;</p>"), false);
  check("a file copied in Finder is the file", [pasteIsText(picture, "photo.png", ""), pasteIsText([{ type: "application/pdf" }], "a", "<p>a</p>")], [false, false]);
}

process.stdout.write("\na command's output on a link that comes and goes\n");
{
  const { RunAttach } = await import("../src/runSocket.js");
  const real = globalThis.setTimeout;
  const waits: number[] = [];
  const states: string[] = [];
  let dials = 0;
  // Every wait is taken at once, so a minute of retrying is a few ticks.
  globalThis.setTimeout = ((run: () => void, ms?: number) => {
    waits.push(ms ?? 0);
    return real(run, 0);
  }) as typeof setTimeout;
  try {
    const machine = {
      ensureToken: async () => {
        dials += 1;
        throw new Error("offline");
      },
      resolveRoute: async () => null,
    } as unknown as MachineConnection;
    const attach = new RunAttach(machine, "r_1", 0, { hello: () => {}, output: () => {}, exit: () => {}, state: (state) => states.push(state) });
    while (dials < 12) await new Promise((resolve) => real(resolve, 1));
    attach.close();
  } finally {
    globalThis.setTimeout = real;
  }
  check("four misses say it cannot be reached", states.slice(0, 5), ["connecting", "connecting", "connecting", "connecting", "gone"]);
  report("and it goes on asking, never more than eight seconds apart", dials >= 12 && Math.max(...waits) === 8_000, `${dials} dials, longest wait ${Math.max(...waits)} ms`);
}
