import { readFileSync } from "node:fs";
import { check } from "./webcheck.env.js";
import { stripComments } from "./webcheck.source.js";

// mdast drops the delimiter character, so the plugin reads it from the source at position.start.offset; hand-built trees make the offsets a claim.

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

  // remark's offset points at the digit, never at the indentation before it.
  check("an offset that is not on a marker marks nothing", classOf(run("  1) a", list(0))), undefined);
  check("and the real offset does", classOf(run("  1) a", list(2))), [PAREN_LIST]);

  // CommonMark caps a list marker at nine digits.
  check("nine digits is still a list marker", classOf(run("123456789) a", list(0))), [PAREN_LIST]);

  // A person's message is drawn as sent and never parsed, so the plugin that gave it back its line breaks is deleted rather than idle (Q3.646 reverses Q3.639).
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
  // The blockquote satisfies both halves of the guard, so this fails the moment the listItem type check is dropped.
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
    // 6 is where remark records the digit in the source below.
    const nested = list(6);
    const root = { type: "root", children: [{ type: "listItem", children: [nested] }] };
    run("- x\n  1) a", root as never);
    check("a nested list is reached", classOf(nested), [PAREN_LIST]);
  }

  check("a node with no position is left alone", classOf(run("1) a", { type: "list", ordered: true })), undefined);
}

// Q3.705: a short column beside prose wrapped `≈ 61` onto two lines, since auto layout gives it only its longest word.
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

  // A class glued to `${…}` is not a token to Tailwind's scan; `align-top` vanished from the build that way.
  const { readdirSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const root = new URL("../src/", import.meta.url).pathname;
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

  // Every animating view-transition rule is keyed on data-nav, so a width gate at equal specificity overrules it by source order.
  const transitionCss = readFileSync(new URL("../src/index.css", import.meta.url), "utf8").replace(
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
  // Named as well, because the rule above also passes on a file that deleted them.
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
  const { resolvedByText, stopReasonText } = await import("../src/ui/tail.js");
  // Every AnswerResolvedBy member but client, written out because a union cannot be enumerated at runtime.
  const every = [
    "agent_withdrew",
    "agent_gone",
    "session_stopped",
    "turn_ended",
    "pump_failed",
    "no_turn",
    "turn_cancelled",
  ] as const;
  check(
    "no reason a question was taken away is drawn as its identifier",
    every.filter((by) => resolvedByText(by) === by.replace(/_/g, " ")),
    [],
  );
  check("and the one somebody did says who did it", resolvedByText("turn_cancelled"), "you stopped the turn");
  check("an unknown one keeps the old rendering", resolvedByText("some_new_reason" as never), "some new reason");

  check("a cancelled turn says one word", stopReasonText("cancelled"), "cancelled");
  const others = ["max_tokens", "max_turn_requests", "refusal"] as const;
  check(
    "and the rest say what happened rather than naming a constant",
    others.filter((reason) => stopReasonText(reason).includes(reason)),
    [],
  );
  check("an unknown stop reason is drawn as itself", stopReasonText("weather"), "turn ended: weather");

}

process.stdout.write("\nwhat an unsent message carries\n");
{
  const { echoAttachments } = await import("../src/attach.js");
  const chip = (state: string, uploadId: string | null) =>
    ({
      localId: `l_${uploadId ?? "x"}`,
      file: null,
      name: `${uploadId ?? "pending"}.png`,
      size: 11,
      mimeType: "image/png",
      state,
      progress: 1,
      uploadId,
      error: null,
      cancel: null,
    }) as never;

  // The rule sendableAttachments applies: the bubble and the prompt must carry one list.
  check(
    "only what the daemon has answered for",
    echoAttachments([chip("ready", "u_1"), chip("uploading", null), chip("failed", null)]).map((ref) => ref.uploadId),
    ["u_1"],
  );
  check("carrying what the bubble needs to draw it", echoAttachments([chip("ready", "u_1")])[0], {
    uploadId: "u_1",
    name: "u_1.png",
    mime: "image/png",
    bytes: 11,
    inlined: false,
  });
}

process.stdout.write("\nwhere a row says it works\n");
{
  const { displayCwd, pathCrumbs, shortPath } = await import("../src/paths.js");
  const home = ["/Users/rends"];

  check("a directory under a root loses the root", displayCwd("/Users/rends/2026-07-tare-reemoat", home), "~/2026-07-tare-reemoat");
  check("however deep it is", displayCwd("/Users/rends/a/b/c", home), "~/a/b/c");
  check("and the root itself is the root", displayCwd("/Users/rends", home), "~");
  check("a trailing slash on the root changes nothing", displayCwd("/Users/rends/x", ["/Users/rends/"]), "~/x");

  check(
    "the most specific root is the one that is cut",
    displayCwd("/Users/rends/work/api", ["/Users/rends", "/Users/rends/work"]),
    "~/api",
  );
  check("whichever order they arrive in", displayCwd("/Users/rends/work/api", ["/Users/rends/work", "/Users/rends"]), "~/api");

  check("a path under no root keeps the old rendering", displayCwd("/opt/thing/api", home), shortPath("/opt/thing/api"));
  check("and so does one with no roots at all", displayCwd("/Users/rends/x", []), shortPath("/Users/rends/x"));
  check("which is still two segments", displayCwd("/Users/rends/x", []), "…/rends/x");
  check("an empty root is not a prefix", displayCwd("/Users/rends/x", [""]), "…/rends/x");

  const labels = (path: string, roots: readonly string[]): string[] =>
    pathCrumbs(path, roots).map((crumb) => crumb.label);

  check("the crumb bar cuts the prefix a row cuts", labels("/Users/rends/a/b", home), ["~", "a", "b"]);
  check("and the root itself is one crumb", labels("/Users/rends", home), ["~"]);
  check("the most specific root wins here too", labels("/Users/rends/work/api", ["/Users/rends", "/Users/rends/work"]), ["~", "api"]);
  check("whichever order they arrive in", labels("/Users/rends/work/api", ["/Users/rends/work", "/Users/rends"]), ["~", "api"]);
  check("a prefix that is not a segment boundary is not a root", labels("/Users/rends/x", ["/Users/re"]), []);
  check("and a path under no root draws no crumbs at all", labels("/opt/thing", home), []);
  check("nor does an empty root list", labels("/Users/rends/x", []), []);

  const walked = pathCrumbs("/Users/rends/a/b", home);
  check(
    "and every crumb addresses a directory on the way",
    walked.map((crumb) => "/Users/rends/a/b".startsWith(crumb.path) && (crumb.path === "/Users/rends/a/b" || "/Users/rends/a/b"[crumb.path.length] === "/")),
    [true, true, true],
  );
  check("with the last one being the folder itself", walked[walked.length - 1]?.path, "/Users/rends/a/b");

  for (const [path, roots] of [
    ["/Users/rends/2026-07-tare-reemoat", home],
    ["/Users/rends/a/b/c", home],
    ["/Users/rends", home],
    ["/Users/rends/work/api", ["/Users/rends", "/Users/rends/work"]],
  ] as const) {
    check(
      `the crumbs join to the sentence for ${path}`,
      labels(path, roots).join("/"),
      displayCwd(path, roots),
    );
  }

  const { sessionLabel } = await import("../src/ui/bits.js");
  const row = (title: string | null, cwd: string) =>
    ({ snapshot: { title, workspace: { requestedCwd: cwd } } }) as never;

  // A name rather than a path, so no home marker (Q3.581).
  check("an unnamed session is called by where it works", sessionLabel(row(null, "/Users/rends/api"), home), "api");
  check("a named one is called by its name", sessionLabel(row("fix the build", "/Users/rends/api"), home), "fix the build");
  check("and with no roots it is what it always was", sessionLabel(row(null, "/Users/rends/api")), "…/rends/api");

}

