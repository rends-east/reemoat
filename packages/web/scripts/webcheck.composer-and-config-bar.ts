import { readFileSync } from "node:fs";
import { check, report } from "./webcheck.env.js";
import { changeCounts, diffLines, formatLocation, hasInput, isTerminal, readInput } from "./webcheck.modules.js";
import { indexCss } from "./webcheck.source.js";

process.stdout.write("\nthe diff, before and after the fact\n");
{
  // `diffLines` replaced `lineDiff`: claude sends a fragment, codex whole files on both sides, kimi a fragment then the whole file.
  const shape = (diff: { hunks: readonly { lines: readonly { kind: string; text: string }[] }[] }): string[][] =>
    diff.hunks.map((hunk) =>
      hunk.lines.map((l) => `${l.kind === "add" ? "+" : l.kind === "del" ? "-" : " "}${l.text}`),
    );

  const created = diffLines(null, "first\nsecond");
  check("a created file is all additions", [created.added, created.removed], [2, 0]);
  check("drawn as one hunk", shape(created), [["+first", "+second"]]);
  check("numbered on the new side alone", created.hunks[0]?.lines.map((l) => [l.oldNo, l.newNo]), [
    [null, 1],
    [null, 2],
  ]);
  check("and is not a whole-file replacement", created.wholeFile, false);

  const edited = diffLines("a\nb\nc\nd\ne", "a\nb\nX\nd\ne");
  check("a one-line edit is one line either side", [edited.added, edited.removed], [1, 1]);
  check("with the lines either side of it for context", shape(edited), [
    [" a", " b", "-c", "+X", " d", " e"],
  ]);
  check("numbered in both files", edited.hunks[0]?.lines.map((l) => [l.oldNo, l.newNo]), [
    [1, 1],
    [2, 2],
    [3, null],
    [null, 3],
    [4, 4],
    [5, 5],
  ]);
  check("and it is not a whole-file replacement either", edited.wholeFile, false);

  const twice = diffLines(
    "1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12\n13\n14",
    "1\n2\nX\n4\n5\n6\n7\n8\n9\n10\n11\nY\n13\n14",
  );
  check("two changed regions are two hunks", shape(twice), [
    [" 1", " 2", "-3", "+X", " 4", " 5"],
    [" 10", " 11", "-12", "+Y", " 13", " 14"],
  ]);
  check("counted across both", [twice.added, twice.removed], [2, 2]);
  check("and the eight untouched lines between them are not drawn", twice.wholeFile, false);

  const same = diffLines("a\nb", "a\nb");
  check("identical text has nothing to draw", [same.hunks.length, same.added, same.removed], [0, 0, 0]);

  const replaced = diffLines("a\nb", "x\ny");
  check("nothing lining up is a whole-file replacement", replaced.wholeFile, true);
  check("and every line is shown on both sides", shape(replaced), [["-a", "-b", "+x", "+y"]]);

  const deleted = diffLines("a\nb\nc", "");
  check("a deleted file adds nothing", [deleted.added, deleted.removed], [0, 3]);

  const appended = diffLines("a\n", "a\nb\n");
  check("a trailing newline is not a line", [appended.added, appended.removed], [1, 0]);

  const long = diffLines(null, Array.from({ length: 70 }, (_, i) => `line ${i}`).join("\n"));
  check("an over-long diff is clipped", long.hunks[0]?.lines.length, 60);
  check("and says how much it is not showing", long.omitted, 10);
  check("while the count stays the true one", [long.added, long.removed], [70, 0]);

  // A claude Edit's first location line is the hunk's `newStart`; the fragment carries nothing else.
  const placed = diffLines("c", "X", 24);
  check("a fragment is numbered from where it sits", placed.hunks[0]?.lines.map((l) => l.newNo ?? l.oldNo), [24, 24]);

  const cut = diffLines("old…[truncated 40 bytes]", "new…[truncated 12 bytes]");
  check("a truncated event has no diff", [cut.unavailable, cut.hunks.length, cut.added], ["truncated", 0, 0]);
  check(
    "and no counts either",
    changeCounts({
      type: "file_change",
      path: "/w/a.ts",
      oldText: "old…[truncated 40 bytes]",
      newText: "new…[truncated 12 bytes]",
      source: "diff",
      toolCallId: null,
    } as never),
    null,
  );

  const word = diffLines("const timeout = 30;", "const timeout = 90;");
  check(
    "a rewritten line marks only what changed inside it",
    word.hunks[0]?.lines.map((l) => l.marks),
    [
      [[16, 17]],
      [[16, 17]],
    ],
  );
  check("an inserted line is marked nowhere", created.hunks[0]?.lines.map((l) => l.marks), [null, null]);

  // 700 lines a side is 490 000 cells, past the 250 000 cell budget.
  const wall = (salt: string): string => Array.from({ length: 700 }, (_, i) => `${salt} ${i}`).join("\n");
  const huge = diffLines(wall("a"), wall("b"));
  check("past the cell budget it is one replacement", [huge.wholeFile, huge.added, huge.removed], [true, 700, 700]);
  const nearly = diffLines(wall("a"), wall("a").replace("a 400", "CHANGED"));
  check("while one changed line in a large file is still one hunk", [nearly.hunks.length, nearly.added], [1, 1]);

  const event = {
    type: "file_change",
    path: "/w/a.ts",
    oldText: "a\nb",
    newText: "a\nB",
    source: "diff",
    toolCallId: null,
  } as never;
  check("counts are computed once per event", changeCounts(event) === changeCounts(event), true);
  check("and they are the right ones", changeCounts(event), { added: 1, removed: 1 });
}

process.stdout.write("\nwhere a tool call happened\n");
{
  check("a location with no line is just the path", formatLocation({ path: "a.ts", line: null }), "a.ts");
  check("and one with a line carries it", formatLocation({ path: "a.ts", line: 12 }), "a.ts:12");
}

process.stdout.write("\ntool arguments\n");
{
  for (const [name, value] of [
    ["an empty object", {}],
    ["an empty array", []],
    ["an empty string", ""],
    ["whitespace", "   "],
    ["null", null],
    ["undefined", undefined],
  ] as const) {
    const got = readInput(value);
    check(`${name} yields no detail at all`, [got.command, got.target, got.pretty, got.truncated], [null, null, null, false]);
  }

  check("a command is lifted out of the JSON", readInput({ command: "ls -la" }).command, "ls -la");
  check("and the JSON is not shown beside it", readInput({ command: "ls -la" }).pretty, null);
  check("a bare string is a command", readInput("git status").command, "git status");
  check("trimmed", readInput("  git status  ").command, "git status");

  const cut = readInput({ truncated: true, bytes: 9000 });
  check("the truncation stand-in is reported as truncated", [cut.truncated, cut.command], [true, null]);

  check("an unrecognised shape falls back to JSON", readInput({ depth: 3 }).pretty, '{\n  "depth": 3\n}');

  const cyclic: Record<string, unknown> = { name: "x" };
  cyclic["self"] = cyclic;
  check("a cyclic value is no detail rather than an exception", readInput(cyclic).pretty, null);
  check("and a throwing toJSON is too", readInput({ toJSON() { throw new Error("no"); } }).pretty, null);

  check("an empty object has no input", hasInput({}), false);
  check("nor does null", hasInput(null), false);
  check("nor whitespace", hasInput("  "), false);
  check("a command does", hasInput({ command: "ls" }), true);
  check("a path does", hasInput({ file_path: "/a" }), true);
  check("and so does the truncation stand-in", hasInput({ truncated: true, bytes: 9000 }), true);
  check("and so does a body alone", [hasInput({ content: "hi" }), hasInput({ new_string: "b" }), hasInput({ text: "t" })], [true, true, true]);
  const found = (value: unknown): boolean => Object.values(readInput(value)).some((field) => field !== null && field !== false);
  const shapes: unknown[] = [
    {}, [], "", "  ", null, undefined, "ls",
    { command: "ls" }, { file_path: "/a" }, { content: "hi" }, { newText: "b" }, { content: "  " },
    { truncated: true, bytes: 9000 }, { depth: 3 }, { description: "d" }, { plan: "p" },
  ];
  check("hasInput is readInput finding anything, for every shape", shapes.map(hasInput), shapes.map(found));
  report(
    "so a later update's arguments win over an empty call",
    !hasInput({}) && hasInput({ command: "echo hi" }),
    "tool_call {} → tool_call_update {command}",
  );
}

process.stdout.write("\nthe session lists\n");
{

  check("isTerminal agrees with the split", [isTerminal("running"), isTerminal("exited")], [false, true]);
}

process.stdout.write("\nthe composer's send key\n");
{
  const { shouldSend, isTypingInto, isBareKey } = await import("../src/keys.js");

  check("a bare Enter sends", shouldSend({ key: "Enter" }), true);
  check("Shift+Enter is a new line", shouldSend({ key: "Enter", shiftKey: true }), false);
  check("and so is any other modifier", [
    shouldSend({ key: "Enter", metaKey: true }),
    shouldSend({ key: "Enter", ctrlKey: true }),
    shouldSend({ key: "Enter", altKey: true }),
  ], [false, false, false]);
  check("an ordinary letter does nothing", shouldSend({ key: "a" }), false);

  check("Enter while an IME is composing does not send", shouldSend({ key: "Enter", isComposing: true }), false);

  check("a textarea counts as typing", isTypingInto({ tagName: "TEXTAREA" }), true);
  check("as does an input", isTypingInto({ tagName: "INPUT" }), true);
  check("and a contenteditable", isTypingInto({ tagName: "DIV", isContentEditable: true }), true);
  check("a plain div does not", isTypingInto({ tagName: "DIV" }), false);
  check("and neither does nothing at all", isTypingInto(null), false);
  check("a modifier disqualifies a bare shortcut", isBareKey({ key: "j", metaKey: true }), false);

  const { optionShortcut } = await import("../src/keys.js");

  check("a digit picks the answer with that number", optionShortcut({ key: "3" }, null, 4), 2);
  check("counting from one, so 1 is the first", optionShortcut({ key: "1" }, null, 4), 0);
  check("past the end it picks nothing", optionShortcut({ key: "5" }, null, 4), null);
  check("and there is no option zero", optionShortcut({ key: "0" }, null, 4), null);
  check("a digit typed into the composer is a digit", optionShortcut({ key: "3" }, { tagName: "TEXTAREA" }, 4), null);
  check("as is one typed into a form field on the card itself", optionShortcut({ key: "3" }, { tagName: "INPUT" }, 4), null);
  check(
    "and every chord is left alone — Shift+1 is a character somebody typed",
    [
      optionShortcut({ key: "3", metaKey: true }, null, 4),
      optionShortcut({ key: "3", ctrlKey: true }, null, 4),
      optionShortcut({ key: "3", altKey: true }, null, 4),
      optionShortcut({ key: "1", shiftKey: true }, null, 4),
      optionShortcut({ key: "3", isComposing: true }, null, 4),
    ],
    [null, null, null, null, null],
  );
  check("a card with no answers has no shortcuts", optionShortcut({ key: "1" }, null, 0), null);
  check("a letter is not a shortcut here", optionShortcut({ key: "j" }, null, 4), null);

  const { completionKey } = await import("../src/keys.js");

  check("the menu walks on the arrows", [completionKey({ key: "ArrowDown" }), completionKey({ key: "ArrowUp" })], ["next", "prev"]);
  check("Enter and Tab both choose", [completionKey({ key: "Enter" }), completionKey({ key: "Tab" })], ["choose", "choose"]);
  check("Escape dismisses", completionKey({ key: "Escape" }), "dismiss");
  check("an ordinary letter is left to the textarea", completionKey({ key: "a" }), null);

  check("Enter while an IME is composing chooses nothing", completionKey({ key: "Enter", isComposing: true }), null);
  check("and a shifted Enter or Tab is left alone", [
    completionKey({ key: "Enter", shiftKey: true }),
    completionKey({ key: "Tab", shiftKey: true }),
  ], [null, null]);

  check("Enter is the one key both claim", [shouldSend({ key: "Enter" }), completionKey({ key: "Enter" })], [true, "choose"]);
  check("and the menu's other keys never send", [
    shouldSend({ key: "ArrowDown" }),
    shouldSend({ key: "ArrowUp" }),
    shouldSend({ key: "Tab" }),
    shouldSend({ key: "Escape" }),
  ], [false, false, false, false]);

  const { composerKey } = await import("../src/keys.js");

  check("with the menu open, Enter completes", composerKey({ key: "Enter" }, true, true), "choose");
  check("with it closed, Enter sends", composerKey({ key: "Enter" }, false, true), "send");
  check("the arrows only mean anything to the menu", [
    composerKey({ key: "ArrowDown" }, true, true),
    composerKey({ key: "ArrowDown" }, false, true),
  ], ["next", null]);
  check("and Escape likewise", [
    composerKey({ key: "Escape" }, true, true),
    composerKey({ key: "Escape" }, false, true),
  ], ["dismiss", null]);
  check("an IME candidate neither completes nor sends", [
    composerKey({ key: "Enter", isComposing: true }, true, true),
    composerKey({ key: "Enter", isComposing: true }, false, true),
  ], [null, null]);
  check("a shifted Enter is left to the textarea, menu or no menu", [
    composerKey({ key: "Enter", shiftKey: true }, true, true),
    composerKey({ key: "Enter", shiftKey: true }, false, true),
  ], [null, null]);

  check("on a soft keyboard Enter is a newline rather than a send", composerKey({ key: "Enter" }, false, false), null);
  check("but the menu still takes it there", composerKey({ key: "Enter" }, true, false), "choose");
  check("and so do the keys the menu owns", [
    composerKey({ key: "ArrowDown" }, true, false),
    composerKey({ key: "Escape" }, true, false),
  ], ["next", "dismiss"]);

  {

    {
      const css = indexCss();
      // Each exit needs keyframes of its own: swapping the class on one node never restarts a finished animation.
      check(
        "the sheet's exit has keyframes of its own",
        [/--animate-sheet-out: sheet-out /.test(css), /@keyframes sheet-out \{/.test(css)],
        [true, true],
      );
      check(
        "and so does the scrim's",
        [/--animate-scrim-out: scrim-out /.test(css), /@keyframes scrim-out \{/.test(css)],
        [true, true],
      );
      check(
        "neither exit is the arrival's own name replayed",
        /--animate-(?:sheet|scrim)-out: (?:sheet|scrim) /.test(css),
        false,
      );
    }

    {
      const css = indexCss();
      const rule = /\.config-sheet \{([^}]*)\}/.exec(css)?.[1] ?? "";
      check(
        "rest is a default in the stylesheet rather than a class on the panel",
        [/--sheet-max, 60dvh/.test(css), /--sheet-min, 0/.test(css), /--sheet-h, auto/.test(css)],
        [true, true, true],
      );
      // A class transition animated every write, including the one that says the panel is already where it is.
      check("and the stylesheet animates none of that geometry", [rule.length > 0, /transition|transform/.test(rule)], [true, false]);
    }
  }
}

process.stdout.write("\nthe agent config bar reads categories, not ids\n");
{
  const claude = [
    { id: "mode", name: "Mode", description: null, category: "mode", kind: "select", value: "default", choices: [] },
    { id: "model", name: "Model", description: null, category: "model", kind: "select", value: "opus", choices: [] },
    { id: "effort", name: "Effort", description: null, category: "thought_level", kind: "select", value: "high", choices: [] },
  ];
  const kimi = [
    { id: "model", name: "Model", description: null, category: "model", kind: "select", value: "k2", choices: [] },
    { id: "thinking", name: "Thinking", description: null, category: "thought_level", kind: "select", value: "off", choices: [] },
    { id: "mode", name: "Mode", description: null, category: "mode", kind: "select", value: "yolo", choices: [] },
  ];

  const byCategory = (options: typeof claude, category: string) =>
    options.find((option) => option.category === category)?.value ?? null;

  check("effort is found on claude by category", byCategory(claude, "thought_level"), "high");
  check("and on kimi, whose id is different", byCategory(kimi, "thought_level"), "off");
  check(
    "a lookup by claude's id finds nothing on kimi",
    kimi.find((option) => option.id === "effort") ?? null,
    null,
  );
  check("mode is found on both", [byCategory(claude, "mode"), byCategory(kimi, "mode")], ["default", "yolo"]);

}

process.stdout.write("\narrow keys inside a menu that claims to be one\n");
{
  const { listNavKey, nextOptionIndex } = await import("../src/keys.js");

  check("the list walks on the arrows", [listNavKey({ key: "ArrowDown" }), listNavKey({ key: "ArrowUp" })], [
    "next",
    "prev",
  ]);
  check("and jumps on Home and End", [listNavKey({ key: "Home" }), listNavKey({ key: "End" })], ["first", "last"]);

  check("Escape belongs to the overlay arbiter and is not claimed here", listNavKey({ key: "Escape" }), null);
  check("Enter and Space are left to the button", [listNavKey({ key: "Enter" }), listNavKey({ key: " " })], [null, null]);
  check("an ordinary letter means nothing to a list", listNavKey({ key: "j" }), null);
  check("and an arrow while an IME is composing is the IME's", listNavKey({ key: "ArrowDown", isComposing: true }), null);
  check("as is any chord", [
    listNavKey({ key: "ArrowDown", metaKey: true }),
    listNavKey({ key: "ArrowUp", ctrlKey: true }),
    listNavKey({ key: "Home", altKey: true }),
  ], [null, null, null]);

  check("from nowhere, Down takes the first row", nextOptionIndex("next", -1, 4), 0);
  check("and Up takes the last", nextOptionIndex("prev", -1, 4), 3);
  check("otherwise it steps", [nextOptionIndex("next", 1, 4), nextOptionIndex("prev", 2, 4)], [2, 1]);

  check("the end wraps to the start", nextOptionIndex("next", 3, 4), 0);
  check("and the start wraps to the end", nextOptionIndex("prev", 0, 4), 3);
  check("Home and End ignore where focus was", [nextOptionIndex("first", 2, 4), nextOptionIndex("last", 2, 4)], [0, 3]);

  check("an empty list has nowhere to go", [
    nextOptionIndex("next", -1, 0),
    nextOptionIndex("first", -1, 0),
  ], [null, null]);
  check("and no key at all goes nowhere", nextOptionIndex(null, 1, 4), null);

  const bitsRaw = readFileSync(new URL("../src/ui/bits.tsx", import.meta.url), "utf8") + readFileSync(new URL("../../ui/src/Pick.tsx", import.meta.url), "utf8");
  const listRaw = readFileSync(new URL("../../ui/src/listKeys.ts", import.meta.url), "utf8");
  // Comments stripped first: bits.tsx's docblocks quote the very strings counted here.
  const strip = (text: string): string =>
    text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  const bitsSrc = strip(bitsRaw);
  check("both panels take the keys", (bitsSrc.match(/onKeyDown=\{onKeyDown\}/g) ?? []).length, 2);
  check("and neither reaches for a global listener", /window\.addEventListener\("keydown"/.test(bitsSrc), false);

  check("and both can hold focus themselves", (bitsSrc.match(/tabIndex=\{-1\}/g) ?? []).length, 2);

  const listCode = strip(listRaw);
  check("the list's focus calls never scroll the page", [
    // Three that move focus for the reader: opening, restoring, and each arrow.
    (listCode.match(/\.focus\(\{ preventScroll: true \}\)/g) ?? []).length,
    // And one that does not: the body fallback, with nothing to reveal.
    (listCode.match(/\.focus\(\)/g) ?? []).length,
    (listCode.match(/document\.body\.focus\(\)/g) ?? []).length,
  ], [3, 1, 1]);
  check("and a trigger that did not survive falls back like Sheet's", /back\.isConnected/.test(listCode), true);
}
