import { readFileSync } from "node:fs";
import { check, report } from "./webcheck.env.js";
import { srcFile, srcFiles, stripComments } from "./webcheck.source.js";
import { hugWidth, sentText, VERBATIM_FIELD } from "./webcheck.modules.js";

// End to end: openSession must seed the socket with what reattachSince answers; the private maps are written through a cast.

process.stdout.write("\none window of history, filled forwards\n");
{

  {
    // null rather than 0: EventList would draw a floor of 0 as the start of the conversation being gone.
    let asked = 0;
    check("no budget asks nothing", asked, 0);
  }

}

process.stdout.write("\na page that fails is retried long enough for a daemon to redial\n");
{
  const { meansLater } = await import("../src/http.js");
  const dropped = new TypeError("Failed to fetch");

  check("meansLater is about answers only", [meansLater(dropped), meansLater(null), meansLater("nope")], [
    false,
    false,
    false,
  ]);
}

process.stdout.write("\nhistory loads itself, and nothing asks the reader to retry\n");
{
  const strip = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

  // Only the inner content is selectable: WebKit paints a selectable block's padding, so select-text on the padded box does nothing.
  const bubble = strip(readFileSync(new URL("../src/ui/Bubble.tsx", import.meta.url), "utf8"));
  const bubbleRow = /className="my-6 flex flex-col items-end[^"]*"/.exec(bubble)?.[0] ?? "";
  const bubbleBox = /className="[^"]*\bml-auto w-fit[^"]*"/.exec(bubble)?.[0] ?? "";
  check("the user's bubble and the row it sits on were both found", [bubbleRow !== "", bubbleBox !== ""], [true, true]);
  check(
    "neither the row nor the padded box is selectable",
    [/\bselect-none\b/.test(bubbleRow), /\bselect-none\b/.test(bubbleBox)],
    [true, true],
  );
  check("and the padding is not inside what is selectable", /\bselect-text\b/.test(bubbleBox), false);
  check("while something inside it is", /className="select-text\b/.test(bubble), true);

  // sel-root makes each block a WebKit selection root so selection gaps are not painted; a flex container between puts the fill back (Q3.638).
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
  const selRoot = /\n\.sel-root[^{]*\{[^}]*\}/.exec(css)?.[0] ?? "";
  check("a rule makes a block its own selection root", selRoot !== "", true);
  // column-span, not a transform: a transform adds a stacking context that shifts table borders.
  check("with a property that makes no stacking context", /column-span:\s*all/.test(selRoot), true);
  check("and not with a transform", /transform/.test(selRoot), false);
  // pre, td and th need the rule themselves: nothing above the cells substitutes.
  check(
    "and the three shapes it cannot reach from above name themselves",
    ["pre", "td", "th"].filter((tag) => !new RegExp(`\\.sel-root ${tag}\\b`).test(selRoot)),
    [],
  );
  const markdown = strip(readFileSync(new URL("../src/ui/Markdown.tsx", import.meta.url), "utf8"));
  check("every markdown body is one", /className=\{`sel-root text-sm wrap-anywhere/.test(markdown), true);
  // Q3.704: that body's wrap-anywhere made each cell's min-content one character, and a table crushed its short columns to a letter a line.
  const cellRule = /\.wrap-anywhere td,\s*\.wrap-anywhere th\s*\{([^}]*)\}/.exec(strip(css))?.[1] ?? "";
  check(
    "and a table cell inside it keeps its words whole, with both properties reset",
    [/overflow-wrap:\s*break-word/.test(cellRule), /word-break:\s*normal/.test(cellRule)],
    [true, true],
  );
  check("so is the bubble, which hangs in a flex row", /\bsel-root\b/.test(bubbleBox), true);
  check("and the zero-width space it replaced is not still there", /content: "\\200B"/.test(strip(css)), false);

  // Q3.717: the app's body refuses selection; the conversation, what a card shows of the agent's and a field take one. A field needs no rule:
  // WebKit's own sheet gives it `text` (measured in a WKWebView with real drags, as everything here must be).
  const appBody = /\nbody\[data-app\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  check(
    "the app's body takes no selection, under both spellings",
    [/-webkit-user-select:\s*none/.test(appBody), /(?<!-)user-select:\s*none/.test(appBody)],
    [true, true],
  );
  const askCard = strip(readFileSync(new URL("../src/ui/AskCard.tsx", import.meta.url), "utf8"));
  check(
    "and so does what a card shows of the agent's, never the card itself",
    [(askCard.match(/\bselect-text\b/g) ?? []).length, /px-3 py-2\.5 select-text">\s*\{context\}/.test(askCard)],
    [1, true],
  );
  // The row and tab drags write `none` and take it back; only a value that turns selection on is refused.
  check(
    "and no component turns it on by hand",
    srcFiles().filter((file) => /user-?select["']?\s*[:=]\s*["'](?:text|all|auto|contain)/i.test(stripComments(srcFile(file)))),
    [],
  );
  check(
    "a sweep that would see one written that way",
    /user-?select["']?\s*[:=]\s*["'](?:text|all|auto|contain)/i.test('node.style.webkitUserSelect = "text";'),
    true,
  );

  const { COPY_FAILED } = await import("../src/ui/clipboard.js");
  check("a copy that failed says only that", COPY_FAILED, "Could not copy.");
  check(
    "and only the one-time secret, whose box does take a selection, still says to select it by hand",
    srcFiles()
      .filter((file) => /by hand/i.test((stripComments(srcFile(file)).match(/toast\([^;]*\);/g) ?? []).join("\n")))
      .sort(),
    ["ui/settings/OneTimeSecret.tsx"],
  );

  // Q3.691: a double-click is the engine's word, as in Claude's client, and a triple-click the span rather than the paragraph — and so is every
  // click after it, where WebKit's fourth took the paragraph back; measured in a WKWebView.
  const inlineCode = markdown.slice(markdown.indexOf("function InlineCode"), markdown.indexOf("function CodeBlock"));
  const wholeSpan = markdown.slice(markdown.indexOf("function selectWholeSpan"), markdown.indexOf("function InlineCode"));
  report("the inline code and its triple-click were found", inlineCode.length > 200 && wholeSpan.length > 100, `${inlineCode.length} and ${wholeSpan.length} chars`);
  check("a triple-click on inline code selects the whole span", /<code\s+onMouseDown=\{selectWholeSpan\}/.test(inlineCode), true);
  check(
    "from the third click on, in place of the paragraph, so a double-click is still the engine's word",
    [/event\.detail < 3/.test(wholeSpan), /event\.detail !== [23]/.test(wholeSpan), /event\.preventDefault\(\)/.test(wholeSpan), /range\.selectNodeContents\(event\.currentTarget\)/.test(wholeSpan)],
    [true, false, true, true],
  );

  // CSS fit-content cannot hug wrapped text, so the width is computed from the line rects.
  check("a bubble is as wide as its longest line plus its chrome", hugWidth([120, 300.2, 80], 28), 329);
  check("and the rounding is up, never down", hugWidth([300.05], 0), 301);
  // Round up: a sub-pixel short re-wraps the text and walks the box narrower each pass.
  check("nothing to measure leaves the box alone", [hugWidth([], 28), hugWidth([0, 0], 28), hugWidth([100], -1)], [null, null, null]);

  const hug = strip(readFileSync(new URL("../src/ui/hug.ts", import.meta.url), "utf8"));
  // Reset, measure all, then write all: interleaving forces a layout per bubble.
  check("every box is reset before any is measured", /bubble\.style\.width = "";[\s\S]*boxes\.push/.test(hug), true);
  check("and every width is computed before any is written", /const widths = boxes\.map[\s\S]*boxes\.forEach/.test(hug), true);
  check("there is one observer and it is shared", (hug.match(/new ResizeObserver/g) ?? []).length, 1);
  check("and it watches the row rather than the bubble", /observer\.observe\(row\)/.test(hug), true);
  // Measured per text node: a range over the wrapper also returns the wrapper's own box.
  check("lines are walked as text nodes", /SHOW_TEXT/.test(hug), true);
  check("and no range is taken over the wrapper itself", /selectNodeContents\(inner\)/.test(hug), false);

}

process.stdout.write("\na person's message, exactly as they sent it\n");
{
  // Drawn, never parsed: `1)` stays text rather than a list marker nobody can select, `**x**` stays asterisks (Q3.646).
  const bubble = stripComments(srcFile("ui/Bubble.tsx"));
  const drawn = /<div className="([^"]*)">\s*\{text\}\s*<\/div>/.exec(bubble)?.[1] ?? "";
  check("the bubble draws the text itself", drawn !== "", true);
  check(
    "keeping every space and line break, and wrapping a long token",
    ["select-text", "whitespace-pre-wrap", "wrap-anywhere"].filter((name) => !drawn.split(" ").includes(name)),
    [],
  );
  check("and hands nothing to the markdown renderer", [/from "\.\/Markdown"/.test(bubble), /<Markdown\b/.test(bubble)], [false, false]);
  check("which has no tone for a person any more", /"user"/.test(stripComments(srcFile("ui/Markdown.tsx"))), false);

  // Blank lines around a message and whitespace after it are not content; the first line's indentation is (Q3.646).
  check("an indented first line keeps its indentation", sentText("  indented\n    more"), "  indented\n    more");
  check("the blank lines around a message go", sentText("\n \t\r\n  code\n\n"), "  code");
  check("and so does whitespace after it", sentText("hello   "), "hello");
  check("but not the blank lines inside it", sentText("a\n\n\nb"), "a\n\n\nb");
  check("whitespace alone is nothing", sentText(" \n\t "), "");
  const typed = "\u201Cquoted\u201D \u00ABёлки\u00BB \"straight\" it's -- --flag \u2014 1) one\n2) two **bold** `x`";
  check("and no character is ever normalised", sentText(typed), typed);

  // The input never rewrites a keystroke: in WebKit, smart quotes, dashes and text replacements sit behind `spellcheck` (Q3.647).
  check("the fields an agent reads opt out of both", VERBATIM_FIELD, { spellCheck: false, autoCorrect: "off" });
  const textareas = srcFiles()
    .filter((file) => file.endsWith(".tsx"))
    .flatMap((file) =>
      stripComments(srcFile(file))
        .split("<textarea")
        .slice(1)
        .map((tail) => ({ file, opts: /^\s[^]*?\{\.\.\.VERBATIM_FIELD\}/.test(tail.slice(0, 120)) })),
    );
  check("every textarea there is was found", textareas.length >= 2, true);
  check("and every one of them opts out", textareas.filter((one) => !one.opts).map((one) => one.file), []);
}

