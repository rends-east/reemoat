import { readFileSync } from "node:fs";
import { check } from "./webcheck.env.js";
import { stripComments, indexCss } from "./webcheck.source.js";

process.stdout.write("\nwhich lists keep their delimiter\n");
{
  const { remarkListDelimiter, PAREN_LIST } = await import("../src/ui/mdlist.js");
  const classOf = (node: Record<string, unknown>): unknown =>
    (node["data"] as { hProperties?: { className?: unknown } } | undefined)?.hProperties?.className;
  const list = (offset: number, ordered = true): Record<string, unknown> => ({
    type: "list",
    ordered,
    position: { start: { offset } },
    children: [],
  });
  const run = (source: string, tree: Record<string, unknown>): Record<string, unknown> => {
    remarkListDelimiter()(tree, { value: source });
    return tree;
  };

  check("a paren list is marked", classOf(run("1) a", list(0))), [PAREN_LIST]);
  check("a dotted one is not", classOf(run("1. a", list(0))), undefined);
  check("and a bullet list is not, whatever follows it", classOf(run("- a", list(0, false))), undefined);

  check("an offset that is not on a marker marks nothing", classOf(run("  1) a", list(0))), undefined);
  check("and the real offset does", classOf(run("  1) a", list(2))), [PAREN_LIST]);

  check("nine digits is still a list marker", classOf(run("123456789) a", list(0))), [PAREN_LIST]);

  const mdlist = await import("../src/ui/mdlist.js");
  check("no plugin turns a soft break into a hard one any more", "remarkHardBreaks" in mdlist, false);
  const para = (...children: unknown[]): Record<string, unknown> => ({ type: "paragraph", children });
  const text = (value: string): Record<string, unknown> => ({ type: "text", value });
  const root = (...children: unknown[]): Record<string, unknown> => ({ type: "root", children });

  const { remarkListItemBlocks } = await import("../src/ui/mdlist.js");
  const item = (...children: unknown[]): Record<string, unknown> => ({ type: "listItem", children });
  const bullets = (...children: unknown[]): Record<string, unknown> => ({ type: "list", ordered: false, children });
  const inner = item(para(text("вложенный")), bullets(item(para(text("глубже")))));
  const mixed = item(para(text("третий")), bullets(inner));
  const plain = item(para(text("первый")));
  const blocksOnly = item(bullets(item(para(text("только блок")))));
  const quoted: Record<string, unknown> = {
    type: "blockquote",
    children: [para(text("цитата")), bullets(item(para(text("пункт"))))],
  };
  remarkListItemBlocks()(root(bullets(plain, mixed, blocksOnly), quoted));
  check("an item holding a block under its sentence is made loose", mixed["spread"], true);
  check("and so is one nested inside it", inner["spread"], true);
  check("an item that is only a sentence is left alone", plain["spread"], undefined);
  check("and so is one that is only blocks", blocksOnly["spread"], undefined);
  check("and nothing that is not a list item is touched", quoted["spread"], undefined);
  check("ten is not", classOf(run("1234567890) a", list(0))), undefined);

  {
    const nested = list(6);
    const root = { type: "root", children: [{ type: "listItem", children: [nested] }] };
    run("- x\n  1) a", root as never);
    check("a nested list is reached", classOf(nested), [PAREN_LIST]);
  }

  check("a node with no position is left alone", classOf(run("1) a", { type: "list", ordered: true })), undefined);
}

process.stdout.write("\nwhich table columns never wrap\n");
{
  const { remarkShortColumns, SHORT_COLUMN, SHORT_CELL_CHARS } = await import("../src/ui/mdtable.js");
  type Cell = { type: string; children: unknown[]; data?: { hProperties?: { className?: unknown } } };
  const text = (value: string) => ({ type: "text", value });
  const cell = (...children: unknown[]): Cell => ({ type: "tableCell", children });
  const table = (...rows: Cell[][]) => ({
    type: "root",
    children: [{ type: "table", children: rows.map((cells) => ({ type: "tableRow", children: cells })) }],
  });
  const marked = (rows: Cell[][]): boolean[][] => {
    remarkShortColumns()(table(...rows));
    return rows.map((cells) => cells.map((one) => JSON.stringify(one.data?.hProperties?.className) === JSON.stringify([SHORT_COLUMN])));
  };

  check(
    "a column of short values is marked, header included, and a column of prose beside it is not",
    marked([
      [cell(text("Что")), cell(text("ГБ")), cell(text("Главное внутри"))],
      [cell(text("Проекты в домашней папке")), cell(text("≈ 61")), cell({ type: "inlineCode", value: "reemoat-prod" }, text(" 19,9; and more"))],
      [cell(text("Музыка")), cell(text("2,5")), cell(text("скачанный плейлист"))],
    ]),
    [
      [false, true, false],
      [false, true, false],
      [false, true, false],
    ],
  );
  check(
    "a long header unmarks a column of short values",
    marked([[cell(text("Количество файлов"))], [cell(text("3"))]]),
    [[false], [false]],
  );
  check("the bound counts characters, not bytes, and is inclusive", [SHORT_CELL_CHARS, marked([[cell(text("я".repeat(12)))]])[0]?.[0], marked([[cell(text("я".repeat(13)))]])[0]?.[0]], [12, true, false]);
  check(
    "text inside emphasis and code counts",
    marked([[cell({ type: "strong", children: [text("a".repeat(13))] })]]),
    [[false]],
  );

  const markdown = stripComments(readFileSync(new URL("../src/ui/Markdown.tsx", import.meta.url), "utf8"));
  check(
    "the body runs it, and both cell kinds draw it",
    [
      /\[remarkGfm, \{ singleTilde: false \}\],\s*remarkShallow,\s*remarkShortColumns,/.test(markdown),
      /<th style=\{style\} className=\{`[^`]*\$\{shortCell\(className\)\}`\}/.test(markdown),
      /<td style=\{style\} className=\{`[^`]*\$\{shortCell\(className\)\}`\}/.test(markdown),
      /\? "whitespace-nowrap" : ""/.test(markdown),
    ],
    [true, true, true, true],
  );

  const { readdirSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = fileURLToPath(new URL("../src/", import.meta.url));
  const glued: string[] = [];
  let scanned = 0;
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (path.endsWith(".tsx")) {
        for (const literal of stripComments(readFileSync(path, "utf8")).matchAll(/className=\{`([^`]*)`\}/g)) {
          scanned += 1;
          if (/[A-Za-z0-9\]]\$\{/.test(literal[1] ?? "")) glued.push(path.slice(root.length));
        }
      }
    }
  };
  walk(root);
  check("no class in a className template sits against a substitution", glued, []);
  check("over enough templates that the sweep is not silently empty", scanned > 50, true);
}

process.stdout.write("\nwhat a navigation moves\n");
{

  const transitionCss = indexCss().replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  const animatingSelectors = [...transitionCss.matchAll(/([^{}]*::view-transition-[^{}]*)\{([^}]*)\}/g)]
    .filter((rule) => /animation\s*:/.test(rule[2] ?? ""))
    .flatMap((rule) => (rule[1] ?? "").split(",").map((one) => one.trim()))
    .filter((one) => one.length > 0);
  check("there are view-transition animations to check at all", animatingSelectors.length > 8, true);
  check(
    "and every one is keyed on data-nav, so a width gate can overrule it",
    animatingSelectors.filter((one) => !one.startsWith(":root[data-nav")),
    [],
  );
  check(
    "the desktop is exempt from the screen slide",
    /@media \(min-width: 64rem\) \{\s*:root\[data-nav\]::view-transition-old\(root\)/.test(transitionCss),
    true,
  );
  check(
    "and reduced motion from all four",
    /@media \(prefers-reduced-motion: reduce\) \{\s*:root\[data-nav\]::view-transition-old\(root\)/.test(transitionCss),
    true,
  );

  check(
    "a closing sheet takes its contents with it",
    /:root\[data-nav="sheet-close"\] \[data-sheet-body\] \{\s*view-transition-name: none;/.test(transitionCss),
    true,
  );
  check(
    "while a section still has a pane of its own to move",
    /\[data-sheet-body\] \{\s*view-transition-name: sheet-body;/.test(transitionCss),
    true,
  );
}

process.stdout.write("\nwhat a turn says when it stops\n");
{
  const { stopReasonText } = await import("../src/ui/tail.js");

  check("a cancelled turn says one word", stopReasonText("cancelled"), "cancelled");
  const others = ["max_tokens", "max_turn_requests", "refusal"] as const;
  check(
    "and the rest say what happened rather than naming a constant",
    others.filter((reason) => stopReasonText(reason).includes(reason)),
    [],
  );
  check("an unknown stop reason is drawn as itself", stopReasonText("weather"), "turn ended: weather");

}
