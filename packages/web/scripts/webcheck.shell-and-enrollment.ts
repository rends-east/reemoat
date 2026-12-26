import { readFileSync, readdirSync } from "node:fs";
import { check, report } from "./webcheck.env.js";
import { srcFile, srcFiles, stripComments } from "./webcheck.source.js";

process.stdout.write("\nwhat this app says while nobody is looking at it\n");
{
  const html = readFileSync(new URL("../team.html", import.meta.url), "utf8");

  const viewport = /<meta name="viewport" content="([^"]*)"/.exec(html)?.[1] ?? "";
  check("the viewport tag was found", viewport.length > 0, true);
  check("and the safe area is still opted into", /\bviewport-fit=cover\b/.test(viewport), true);
}

process.stdout.write("\nwho owns Escape, and what paints above what\n");
{
  const { LAYER, decisionShortcutsEnabled, escapeAction, isOverlayPath, layerRank, shortcutsEnabled } = await import(
    "../src/ui/overlay.js"
  );

  const ask = { id: 1, kind: "ask" } as const;
  const menu = { id: 2, kind: "menu" } as const;
  const sheet = { id: 3, kind: "sheet" } as const;

  check("nothing open, nothing claimed", escapeAction([], false), { dismiss: null, stop: false });
  check("typing beats an open card", escapeAction([ask], true), { dismiss: null, stop: false });
  check("and beats an open sheet", escapeAction([sheet, menu], true), { dismiss: null, stop: false });

  check("one layer owns it", escapeAction([ask], false).dismiss, ask.id);
  check("a menu over a card takes it first", escapeAction([ask, menu], false).dismiss, menu.id);
  check("a menu inside a sheet, likewise", escapeAction([sheet, menu], false).dismiss, menu.id);
  check("a sheet over a card takes it", escapeAction([ask, sheet], false).dismiss, sheet.id);

  const stacks = [[], [ask], [menu], [sheet], [ask, menu], [sheet, menu], [ask, sheet], [ask, menu, sheet]];
  check(
    "it stops the keystroke exactly when it acts on it",
    stacks.every((stack) =>
      [true, false].every((typing) => {
        const action = escapeAction(stack, typing);
        return action.stop === (action.dismiss !== null);
      }),
    ),
    true,
  );

  check(
    "bare letters survive a menu and a card, and not a sheet",
    [[], [ask], [menu], [ask, menu], [sheet], [ask, sheet], [sheet, menu]].map(shortcutsEnabled),
    [true, true, true, true, false, false, false],
  );

  check(
    "a numbered answer survives only the card's own layer",
    [[], [ask], [menu], [ask, menu], [sheet], [ask, sheet], [ask, menu, sheet]].map(decisionShortcutsEnabled),
    [true, true, false, false, false, false, false],
  );

  const uiRoot = new URL("../src/", import.meta.url);
  const keyListeners: string[] = [];
  const sweep = (dir: URL): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const child = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
      if (entry.isDirectory()) sweep(child);
      else if (/\.tsx?$/.test(entry.name) && entry.name !== "overlay.ts") {
        const text = readFileSync(child, "utf8");
        if (text.includes('window.addEventListener("keydown"')) {
          const guarded =
            text.includes("shortcutsEnabled(currentLayers())") ||
            text.includes("keysFree(currentLayers())") ||
            text.includes("decisionShortcutsEnabled(currentLayers())");
          keyListeners.push(`${entry.name}${guarded ? "" : " (UNGUARDED)"}`);
        }
      }
    }
  };
  sweep(uiRoot);
  check(
    "every window keydown listener outside the arbiter consults it",
    keyListeners.filter((name) => name.includes("UNGUARDED")),
    [],
  );
  check("and there are listeners to have checked", keyListeners.length > 0, true);

  const names = ["header", "menu", "overlay", "toast"] as const;
  const ranks = names.map(layerRank);
  check("the layers are named in ascending order", ranks, [30, 40, 50, 60]);
  check(
    "and each is strictly above the last",
    ranks.every((rank, index) => index === 0 || rank > (ranks[index - 1] ?? 0)),
    true,
  );
  check("a toast outranks the sheet it reports a failure from", layerRank("toast") > layerRank("overlay"), true);
  check("every layer is a class Tailwind can see", names.map((name) => /^z-\d+$/.test(LAYER[name])), [
    true,
    true,
    true,
    true,
  ]);

  const { SHEET_BODY, SHEET_PANEL, SHEET_SCREEN } = await import("../src/ui/bits.js");
  const bodyClasses = SHEET_BODY.split(/\s+/);
  check(
    "a sheet's body is a flex column, so its children's flex-1 means something",
    ["flex", "flex-col", "min-h-0", "flex-1"].map((name) => bodyClasses.includes(name)),
    [true, true, true, true],
  );
  // The sheet body clips and carries no padding: a scroll container overflows by its own end padding and draws bars (Q3.553).
  const unprefixed = (name: string): string => name.replace(/^[a-z0-9-]+:/, "");
  check(
    "and it clips rather than scrolls",
    [bodyClasses.includes("overflow-hidden"), bodyClasses.includes("overflow-y-auto")],
    [true, false],
  );
  check(
    "and pads nothing, so there is no end padding for a child to overflow by",
    bodyClasses.filter((name) => /^p[xytblr]?-/.test(unprefixed(name))),
    [],
  );
  check(
    "and a screen inside it cancels nothing",
    SHEET_SCREEN.split(/\s+/).filter((name) => unprefixed(name).startsWith("-m")),
    [],
  );
  check("and it paints its own ground, so a slide covers what it replaces", bodyClasses.includes("bg-surface"), true);
  check("a sheet's height is definite at both widths", /(^|\s)h-\[/.test(SHEET_PANEL) && /\ssm:h-\[/.test(SHEET_PANEL), true);

  const askCardSrc = readFileSync(new URL("../src/ui/AskCard.tsx", import.meta.url), "utf8");
  check(
    "the ask card's height ceilings are literal classes",
    ["max-h-[min(70dvh,100%)]", "max-h-[min(88dvh,100%)]"].map((cls) => askCardSrc.includes(`"${cls}"`)),
    [true, true],
  );
  check("and neither is built out of an interpolation", /max-h-\[min\(\$\{/.test(askCardSrc), false);
  check("the answer numbers are hidden on a coarse pointer", askCardSrc.includes('"pointer-coarse:hidden"'), true);
  check("and that is asked of the pointer, not of the width", /sm:hidden[^"]*\{index \+ 1\}/.test(askCardSrc), false);
  // Class attributes only: AskCard.tsx's prose may name the word.
  const askCardClasses = [...askCardSrc.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`)/g)].map(
    (m) => m[1] ?? m[2] ?? "",
  );
  check("the scan found the card's class strings", askCardClasses.length >= 10, true);
  check("and none of them clips text", askCardClasses.filter((cls) => /\btruncate\b/.test(cls)), []);
  check("the collapsed bar wraps instead", askCardSrc.includes('text-xs font-medium wrap-anywhere">{title}'), true);
  check(
    "the header's cancel keeps its own group behind a rule",
    /border-l border-edge\/60 pl-1/.test(askCardSrc),
    true,
  );
  check(
    "and the collapsed bar draws no cancel while the open card does",
    [askCardSrc.includes("{controls(false)}"), askCardSrc.includes("{controls(true)}")],
    [true, true],
  );
  check("the footer no longer draws a cancel of its own", /\{cancel\}/.test(askCardSrc), false);
  check(
    "and is drawn only where there is something to put in it",
    /\{\(layout === "buttons" \|\| \(actions !== undefined && actions !== null\)\) && \(/.test(askCardSrc),
    true,
  );
  check("the card measures itself for whoever is drawing behind it", /heightOut\.current\?\.\(panel\.offsetHeight\)/.test(askCardSrc), true);
  check("and gives the room back as it goes", /heightOut\.current\?\.\(0\)/.test(askCardSrc), true);
  check("and never a ceiling it can shrink under", /(^|\s)(sm:)?max-h-/.test(SHEET_PANEL), false);

  check(
    "the overlay paths",
    [
      "/settings",
      "/settings/account",
      "/settings/machines/m_1/systems/anthropic",
      "/new",
      "/new/m_1",
      "/agent/m_1",
      "/agent/m_1/%2Fhome%2Fme",
    ].map(isOverlayPath),
    [true, true, true, true, true, true, true],
  );
  check(
    "and the screens that are not overlays",
    ["/", "/m/m_1/s/s_1"].map(isOverlayPath),
    [false, false],
  );
  check("a longer first segment is not one of them", isOverlayPath("/settingsomething"), false);

}

process.stdout.write("\nnothing names a colour that no longer exists\n");
{
  const RETIRED = ["accent", "accent-ink", "warn", "ok", "offer", "offer-ink"];
  const LIVE = ["add", "add-ink", "del", "del-ink", "caution"];
  const root = new URL("../src/", import.meta.url);
  const files: string[] = [];
  const walk = (dir: URL): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const child = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
      if (entry.isDirectory()) walk(child);
      else if (/\.(tsx?|css)$/.test(entry.name)) files.push(child.pathname);
    }
  };
  walk(root);

  const pattern = new RegExp(
    `\\b(?:text|bg|border|ring|from|to|fill|stroke|decoration|outline|shadow|divide|accent)-(?:${RETIRED.join("|")})\\b`,
  );
  // Comments are stripped: a docblock may name a retired class while explaining why it went.
  const stripped = (text: string): string =>
    text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  const offenders = files
    .filter((file) => pattern.test(stripped(readFileSync(file, "utf8"))))
    .map((file) => file.slice(file.indexOf("/packages/web/") + "/packages/web/".length));

  report(
    "no utility class names a retired colour",
    offenders.length === 0,
    offenders.length === 0 ? `${files.length} files` : offenders.join(", "),
  );
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
  check(
    "and the tokens themselves are gone from @theme",
    RETIRED.filter((name) => new RegExp(`^\\s*--color-${name}:`, "m").test(css)),
    [],
  );
  check(
    "and the live ones are really declared",
    LIVE.filter((name) => !new RegExp(`^\\s*--color-${name}:`, "m").test(css)),
    [],
  );
  check("the one exception survives", /--color-danger:\s*#7e362b/.test(css), true);

  const spendsCaution = files.flatMap((file) =>
    (
      stripped(readFileSync(file, "utf8")).match(
        /\b(?:text|bg|border|ring|from|to|fill|stroke|decoration|outline|shadow|divide|accent)-caution\b/g,
      ) ?? []
    ).map((cls) => `${file.slice(file.indexOf("/packages/web/src/") + "/packages/web/src/".length)}: ${cls}`),
  );
  check("nothing on the page spends caution, as a fill or otherwise", spendsCaution, []);

  // No module changes the mouse except the named ones below; `files` includes .css, which srcFiles() does not.
  // The declaration arm needs a cursor value, never a bare `cursor:`, because wire.ts declares `cursor: number`.
  const CURSOR_VALUES =
    "pointer|default|not-allowed|text|move|grab|grabbing|wait|help|crosshair|" +
    "zoom-in|zoom-out|none|auto|progress|cell|alias|copy|context-menu|no-drop|" +
    "all-scroll|[a-z]+-resize";
  const cursorPattern = new RegExp(
    `\\bcursor\\s*[:=]\\s*["'\`]?(?:${CURSOR_VALUES})\\b|\\bcursor-(?:${CURSOR_VALUES})\\b`,
  );
  // The image viewer's picture shows the magnifier (Q3.752).
  const HAND = "src/index.css";
  const CURSOR_ALLOWED: readonly string[] = [
    // The panel edge and the column edge are resize handles, as the pane's is.
    "src/team/shell/Shell.tsx",
    "src/team/views/Table.tsx",
    "src/ui/ImageViewer.tsx",
    "src/ui/PaneHandle.tsx",
  ];
  const cursorOffenders = files
    .filter((file) => cursorPattern.test(stripped(readFileSync(file, "utf8"))))
    .map((file) => file.slice(file.indexOf("/packages/web/") + "/packages/web/".length));
  check("the sweep can see a declaration", cursorPattern.test("cursor: pointer;"), true);
  // Assembled, never written out: Tailwind scans scripts/ too, so a literal class here would compile into both builds.
  const utilityProbe = "cursor" + "-pointer";
  check("and one written as a utility", cursorPattern.test(`className="tap ${utilityProbe}"`), true);
  check("and one written as an inline style", cursorPattern.test('style={{ cursor: "pointer" }}'), true);
  check("and it does not see the wire's byte cursor", cursorPattern.test("  cursor: number;"), false);
  check("nor its assignments", [cursorPattern.test("cursor = next;"), cursorPattern.test("cursor?: string;")], [false, false]);
  check("only the named controls change the mouse, and the one rule for the hand", cursorOffenders.sort(), [HAND, ...CURSOR_ALLOWED].sort());
  const hand = stripped(readFileSync(new URL("../src/index.css", import.meta.url), "utf8")).match(/cursor:[^;]+;/g);
  check("which is one, for what may be pressed", hand, ["cursor" + ": pointer;"]);
  // The utility arm also runs over raw text in src/ and scripts/, since Tailwind's scanner reads comments.
  const rawUtility = new RegExp(`\\bcursor-(?:${CURSOR_VALUES})\\b`);
  const authored: string[] = [...files];
  const scriptsDir = new URL("./", import.meta.url);
  for (const entry of readdirSync(scriptsDir, { withFileTypes: true })) {
    if (entry.isFile() && /\.tsx?$/.test(entry.name)) authored.push(new URL(entry.name, scriptsDir).pathname);
  }
  report("both authored trees are in the second sweep", authored.length > files.length, `${authored.length} files`);
  check("the raw sweep can see the class spelling", rawUtility.test(`x ${utilityProbe} y`), true);
  check(
    "and nobody writes it, comments included, since the scanner reads those too",
    authored
      .filter((file) => rawUtility.test(readFileSync(file, "utf8")))
      .map((file) => file.slice(file.indexOf("/packages/web/") + "/packages/web/".length))
      .sort(),
    [...CURSOR_ALLOWED].sort(),
  );

  // `navigator.clipboard` exists only in a secure context, so only ui/clipboard.ts may name it, and it keeps an execCommand fallback.
  const clipboardFile = "src/ui/clipboard.ts";
  const usesClipboardApi = files
    .filter((file) => /navigator\.clipboard/.test(stripped(readFileSync(file, "utf8"))))
    .map((file) => file.slice(file.indexOf("/packages/web/") + "/packages/web/".length));
  check("the clipboard API is named in one file", usesClipboardApi, [clipboardFile]);
  const clipboardSrc = readFileSync(new URL("../src/ui/clipboard.ts", import.meta.url), "utf8");
  check(
    "and that file still carries the insecure-origin fallback",
    /execCommand\("copy"\)/.test(clipboardSrc),
    true,
  );
}

// router.ts parses the path in its module body, so pathname is set before the import and the import is the assertion.

// Both values are single-quoted: the control-plane URL derives from the request's Host header, so unquoted it is shell source.
// cpctl.ts prints the same lines from its own copy; its body is run below and compared.

process.stdout.write("\nthe three lines cpctl prints, held to the app's quoting rule\n");
{
  const { enrollmentExpiryText } = await import("../src/enrollment.js");

  // Runs a top-level function's body read off disk, because cpctl.ts and app.ts cannot be imported here.
  // Only `: string` is stripped; any other annotation, a rename or nesting must throw rather than skip the comparison.
  const extract = (
    source: string,
    name: string,
    params: readonly string[],
  ): ((...args: string[]) => string) => {
    const lines = source.split("\n");
    const start = lines.findIndex((line) => line.startsWith(`function ${name}(`));
    if (start < 0) throw new Error(`no top-level ${name} to extract`);
    // A top-level declaration in these files ends at a bare `}` in column 0,
    // which is why this does not have to count braces through template literals.
    const end = lines.indexOf("}", start);
    if (end < 0) throw new Error(`${name} has no closing brace in column 0`);
    const body = lines.slice(start + 1, end).join("\n").replaceAll(": string", "");
    return new Function(...params, body) as (...args: string[]) => string;
  };

  // The app shows the installer's command now and prints no export lines of its own, so cpctl's are built here from the
  // app's `shellQuote`, read off disk: three quoting copies stay on one hostile table.
  const quote = extract(readFileSync(new URL("../src/enrollment.ts", import.meta.url), "utf8"), "shellQuote", ["value"]) as (value: string) => string;
  const enrollmentLines = (controlPlaneUrl: string, code: string): string =>
    ["export REEMOAT_AUTH=signed", `export REEMOAT_CONTROL_PLANE=${quote(controlPlaneUrl)}`, `export REEMOAT_ENROLL_CODE=${quote(code)}`].join("\n");

  check(
    "exactly what cpctl prints",
    enrollmentLines("https://cp.example", "ec_abc"),
    "export REEMOAT_AUTH=signed\nexport REEMOAT_CONTROL_PLANE='https://cp.example'\nexport REEMOAT_ENROLL_CODE='ec_abc'",
  );
  check("the constant line carries no quotes", enrollmentLines("https://cp", "ec").split("\n")[0], "export REEMOAT_AUTH=signed");

  const urlLine = (url: string): string | undefined => enrollmentLines(url, "ec_x").split("\n")[1];
  check("a backtick is data", urlLine("http://a`id`b"), "export REEMOAT_CONTROL_PLANE='http://a`id`b'");
  check("so is a command substitution", urlLine("http://a$(id)b"), "export REEMOAT_CONTROL_PLANE='http://a$(id)b'");
  check("so is a semicolon", urlLine("http://a;id"), "export REEMOAT_CONTROL_PLANE='http://a;id'");
  check("and so is an ampersand", urlLine("http://a&id"), "export REEMOAT_CONTROL_PLANE='http://a&id'");
  check(
    "an apostrophe cannot close the quoting",
    urlLine("http://a'b"),
    "export REEMOAT_CONTROL_PLANE='http://a'\\''b'",
  );
  check(
    "the code is quoted by the same rule",
    enrollmentLines("https://cp", "ec_a'b").split("\n")[2],
    "export REEMOAT_ENROLL_CODE='ec_a'\\''b'",
  );

  const callable = (source: string): ((url: string, code: string, baseUrl: string) => string) =>
    extract(source, "enrollmentLines", ["controlPlaneUrl", "code", "BASE_URL"]) as (
      url: string,
      code: string,
      baseUrl: string,
    ) => string;

  const cpctl = callable(
    readFileSync(new URL("../../control-plane/scripts/cpctl.ts", import.meta.url), "utf8"),
  );
  for (const [url, code] of [
    ["https://cp.example", "ec_abc"],
    ["http://a`id`b", "ec_x"],
    ["http://a$(id)b", "ec_x"],
    ["http://a'b", "ec_a'b"],
    ["http://a;id", "ec_$(id)"],
  ] as const) {
    check(`cpctl agrees on ${JSON.stringify(url)}`, cpctl(url, code, "https://unused"), enrollmentLines(url, code));
  }
  check(
    "cpctl's only divergence is its BASE_URL fallback",
    cpctl("", "ec_x", "https://fallback"),
    enrollmentLines("https://fallback", "ec_x"),
  );

  const extractionFails = (source: string): boolean => {
    try {
      callable(source);
      return false;
    } catch {
      return true;
    }
  };
  check("a renamed function is not silently skipped", extractionFails("function enrollLines(a, b) {\n  return a;\n}\n"), true);
  check("nor is a nested one", extractionFails("const x = {\n  function enrollmentLines(a, b) {\n    return a;\n  }\n}\n"), true);
  check(
    "nor is one whose closing brace never reaches column 0",
    extractionFails("function enrollmentLines(a, b) {\n  return a;\n  }\n"),
    true,
  );
  check(
    "and neither is an annotation this cannot strip",
    extractionFails("function enrollmentLines(a, b) {\n  const q = (v: URL) => String(v);\n  return q(a);\n}\n"),
    true,
  );
  check(
    "while the shape cpctl actually has is extracted",
    extractionFails("function enrollmentLines(controlPlaneUrl: string, code: string): string {\n  return controlPlaneUrl;\n}\n"),
    false,
  );

  // app.ts keeps its own `shellQuote` for GET /install.sh (the image carries no web src), so it runs over the same hostile table.
  {
    const quoteOf = (source: string): ((value: string) => string) =>
      extract(source, "shellQuote", ["value"]) as (value: string) => string;
    const webQuote = quoteOf(readFileSync(new URL("../src/enrollment.ts", import.meta.url), "utf8"));
    const appQuote = quoteOf(
      readFileSync(new URL("../../control-plane/src/app.ts", import.meta.url), "utf8"),
    );
    for (const hostile of [
      "https://cp.example",
      "http://a`id`b",
      "http://a$(id)b",
      "http://a'b",
      "http://a;id",
      "http://a$&b",
      "http://a''b",
    ]) {
      check(`app.ts quotes ${JSON.stringify(hostile)} as web does`, appQuote(hostile), webQuote(hostile));
    }
    check("an apostrophe is closed, escaped and reopened", appQuote("a'b"), "'a'\\''b'");
  }

  {
    const { installCommand } = await import("../src/enrollment.js");
    check(
      "the installer command is the literal both READMEs carry",
      installCommand("https://app.reemoat.com"),
      "curl -fsSL 'https://app.reemoat.com/install.sh' | sh",
    );
    check("a trailing slash does not double", installCommand("https://cp/"), installCommand("https://cp"));
    // The setup leaf's command: the same fetch, handed a code the installer takes as a flag and never asks for (Q3.428).
    check(
      "with a code it is the same command, finishing the install on the host it is run on",
      installCommand("https://app.reemoat.com", "ec_abc"),
      "curl -fsSL 'https://app.reemoat.com/install.sh' | sh -s -- --enroll-code 'ec_abc'",
    );
    check(
      "the code is data too, quoted by the same rule as the origin",
      [installCommand("https://cp", "ec_a'b"), installCommand("https://cp", "ec_$(id)"), installCommand("https://cp", "ec_x; rm -rf ~")],
      [
        "curl -fsSL 'https://cp/install.sh' | sh -s -- --enroll-code 'ec_a'\\''b'",
        "curl -fsSL 'https://cp/install.sh' | sh -s -- --enroll-code 'ec_$(id)'",
        "curl -fsSL 'https://cp/install.sh' | sh -s -- --enroll-code 'ec_x; rm -rf ~'",
      ],
    );
    check("and without one it is byte for byte what it was", installCommand("https://cp", undefined), installCommand("https://cp"));
    {
      const bootstrap = readFileSync(new URL("../../../deploy/bootstrap.sh", import.meta.url), "utf8");
      check(
        "the installer still takes that flag, refuses it empty, and re-enrolls an install that is already there",
        [/^\s+--enroll-code\) ENROLL_CODE="\$\{2:-\}"/m.test(bootstrap), bootstrap.includes('die "--enroll-code needs a value"'), /^reenroll\(\) \{$/m.test(bootstrap)],
        [true, true, true],
      );
    }
    check(
      "and the origin is data, not source",
      installCommand("http://a`id`b"),
      "curl -fsSL 'http://a`id`b/install.sh' | sh",
    );
  }

  // NewSession.tsx's empty machine line leaves the command out: its Add a machine button already leads to Settings → Machines, which prints it.
  {

    // docs/DECISIONS.md cites these names, and docscheck resolves them from this list (Q1.650).
    const GONE = ["MachineOffer", "machineOffer", "machineOfferHref"];
    check(
      "nothing in the client draws or builds a machine offer",
      srcFiles().filter((file) => GONE.some((name) => stripComments(srcFile(file)).includes(name))),
      [],
    );
  }

  const now = 1_700_000_000_000;
  check("time left is said in minutes", enrollmentExpiryText(now + 58 * 60_000, now), "expires in 58m");
  check("and in hours when there are some", enrollmentExpiryText(now + 61 * 60_000, now), "expires in 1h 1m");
  check("a spent code says so", enrollmentExpiryText(now - 1, now), "expired");
}

// The rail width reaches the DOM as a custom property: a React-owned width snaps back whenever the store publishes.

process.stdout.write("\nhow wide the rail is\n");
{

  const paneHandle = stripComments(readFileSync(new URL("../src/ui/PaneHandle.tsx", import.meta.url), "utf8"));
  check("the drag writes the pane's property directly", /style\.setProperty\(pane\.prop,/.test(paneHandle), true);
  check(
    "the handle is bounded by the same helper the store is",
    /pane\.clamp\(origin\.width \+ sign \* \(event\.clientX - origin\.x\)\)/.test(paneHandle),
    true,
  );
  check(
    "a press that never moved commits no width",
    [/moved\.current = false;/.test(paneHandle), /if \(commit && moved\.current\)/.test(paneHandle)],
    [true, true],
  );
  check("and a pane that unmounts mid-drag gives its property back", /\(\) => \(\) => \{\s*if \(from\.current === null\) return;/.test(paneHandle), true);
  check("a focusable separator always has a position to announce", /aria-valuenow=\{announced \?\? declared\(\)\}/.test(paneHandle), true);
  check("the drag captures its pointer", /setPointerCapture\(event\.pointerId\)/.test(paneHandle), true);
  check(
    "the separator asks CSS what it declared rather than asking how wide the window is",
    [/getComputedStyle\(document\.documentElement\)/.test(paneHandle), /matchMedia|innerWidth|clientWidth/.test(paneHandle)],
    [true, false],
  );
  check(
    "a cancelled gesture on a pane with no committed width gives the property back",
    /if \(settled === null\) document\.documentElement\.style\.removeProperty\(pane\.prop\);/.test(paneHandle),
    true,
  );

  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
  check("and nothing declares it in a unit that depends on the reader's font size", /--rail-w:\s*[\d.]+r?em/.test(css), false);
  check(
    "the handle is in the one focus rule rather than styling its own",
    /\[role="separator"\]\[tabindex\]/.test(css),
    true,
  );
}

process.stdout.write("\nthe menu, the machines and the build\n");
{
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
  const { shortcutsEnabled } = await import("../src/ui/overlay.js");

  check("so a drawer on the stack silences the bare-letter shortcuts", shortcutsEnabled([{ id: 91, kind: "sheet" }]), false);
  const overlaySrc = stripComments(readFileSync(new URL("../src/ui/overlay.ts", import.meta.url), "utf8"));
  check(
    "the app behind a sheet goes inert once it has slid, loses the focus at once, and is live again the moment it has gone",
    [
      /inertTimer = window\.setTimeout\(\(\) => root\.setAttribute\("inert", ""\), INERT_AFTER_MS\);/.test(overlaySrc),
      Number(/const INERT_AFTER_MS = (\d+);/.exec(overlaySrc)?.[1]) > 260,
      /if \(held instanceof HTMLElement && root\.contains\(held\)\) held\.blur\(\);/.test(overlaySrc),
      /window\.clearTimeout\(inertTimer\);\s+if \(!covering\) \{\s+root\.removeAttribute\("inert"\);/.test(overlaySrc),
    ],
    [true, true, true, true],
  );

  // No close button in the drawer head, by the owner's call; the remaining exits are asserted to work (Q3.628).
  const CLOSER = /<IconButton[^>]*?label="Close[^"]*"[\s\S]{0,240}?\/>/;
  report(
    "the close-control sweep can see one",
    CLOSER.test('<IconButton icon={X} label="Close menu" onClick={onClose} size="nav" />'),
    "positive control",
  );

  const sheetMs = /--animate-sheet:\s*sheet\s+(var\(--sheet-ms\) var\(--sheet-ease\))/.exec(css)?.[1] ?? "";
  const drawerMs = /--animate-drawer:\s*drawer\s+(var\(--sheet-ms\) var\(--sheet-ease\))/.exec(css)?.[1] ?? "";
  report("both movements were found in the stylesheet", sheetMs.length > 0 && drawerMs.length > 0, `sheet ${sheetMs}, drawer ${drawerMs}`);
  check("and the drawer travels on the sheet's clock and curve", drawerMs, sheetMs);
  check("its keyframe moves on the inline axis", /@keyframes drawer \{\s*from \{\s*transform: translateX\(-100%\);/.test(css), true);
  const outMs = /--animate-drawer-out:\s*drawer-out\s+var\(--sheet-ms\)[^;]*\bboth\b/.test(css)
    ? (/--sheet-ms:\s*(\d+)ms;/.exec(css)?.[1] ?? "")
    : "";
  report("the departure was found, and it fills forwards", outMs.length > 0, `${outMs}ms both`);
  const leaving = stripComments(readFileSync(new URL("../src/ui/leaving.ts", import.meta.url), "utf8"));
  check(
    "the exit is derived during render rather than scheduled after the commit",
    [/if \(open !== wasOpen\.current\)/.test(leaving), /\}, \[open\]\);/.test(leaving)],
    [true, false],
  );
  check(
    "and it ends on the element's own movement, with the constant only as a backstop",
    [
      /event\.target !== event\.currentTarget/.test(leaving),
      /animationName/.test(leaving),
      /window\.setTimeout\(\(\) => \{\s*setLeaving\(false\);?\s*\}, backstopMs\)|setTimeout\(\(\) => setLeaving\(false\), backstopMs\)/.test(leaving),
    ],
    [true, false, true],
  );

  report(
    "the button reader sees a face inside a button written with an arrow",
    [...'<button onClick={() => x}>\n<Monogram size="lg" />\n</button>'.matchAll(/<button\b[\s\S]*?<\/button>/g)].some((m) =>
      /size="lg"/.test(m[0]),
    ),
    "positive control",
  );

  const { personEmoji } = await import("../src/ui/bits.js");
  const faces = ["admin", "rends", "someone else", "Ада", "🙂 leading emoji"].map((n) => personEmoji(n));
  check("a face is the same one every time it is asked", faces, ["admin", "rends", "someone else", "Ада", "🙂 leading emoji"].map((n) => personEmoji(n)));
  check("an empty name still gets one rather than a blank circle", personEmoji(null).length > 0 && personEmoji("").length > 0, true);
  report("and the names tried here do not all land on one face", new Set(faces).size > 1, `${new Set(faces).size} of ${faces.length}`);
  const bitsSrc = stripComments(readFileSync(new URL("../src/ui/bits.tsx", import.meta.url), "utf8"));
  check("and nothing rolls it", /Math\.random/.test(bitsSrc), false);
  const faceList = /const FACES = \[([^\]]*)\]/.exec(bitsSrc)?.[1] ?? "";
  report("the face list was found", faceList.length > 0, `${(faceList.match(/"/g) ?? []).length / 2} faces`);
  check("every face is one code point", [/\u200d/.test(faceList), /\ufe0f/.test(faceList)], [false, false]);

  const TRIGGER = /(?:<IconButton[^>]*label="Menu"|aria-label="Menu")[\s\S]{0,320}?(?:\/>|<\/button>)/;
  report(
    "the trigger sweep can see both spellings",
    TRIGGER.test('<IconButton icon={MenuIcon} label="Menu" size="chip" />') &&
      TRIGGER.test('<button aria-label="Menu" className="x"><Icon /></button>'),
    "positive control",
  );

  report("the call sweep can see one", /machineTabs\(/.test("machineTabs(groups, view)"), "positive control");
  const client = srcFiles().map((rel) => [rel, stripComments(srcFile(rel))] as const);
  report("every sweep here is over the whole client", client.length > 100, `${client.length} files`);
  const sheet = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
  const tapAt = sheet.indexOf(".tap {");
  const slidesAt = sheet.indexOf(".slides {");
  report("both transition opt-ins were found", tapAt > 0 && slidesAt > 0, `tap at ${String(tapAt)}, slides at ${String(slidesAt)}`);
  check("the sliding opt-in is declared after the one it has to beat", slidesAt > tapAt, true);
  const wire = stripComments(readFileSync(new URL("../src/wire.ts", import.meta.url), "utf8"));
  check("and the predicate it ORs stays a pure reading of the snapshot", /echo|Echo/.test(wire), false);

  check("and it carries the transform the other refuses", /\.slides \{[^}]*transform \d+ms/.test(sheet), true);
  const decls = (block: string): string[] =>
    (/\{([\s\S]*?)\}/.exec(block)?.[1] ?? "")
      .split(",")
      .map((one) => one.trim().replace(/^transition:\s*/, "").replace(/;$/, ""))
      .filter((one) => one.length > 0);
  const tapDecls = decls(sheet.slice(tapAt));
  const slideDecls = decls(sheet.slice(slidesAt));
  check("and it still says everything the other one does", slideDecls.slice(0, tapDecls.length), tapDecls);

  report("the refusal sweep can see one", /label="Search everything/.test('label="Search everything — not built yet"'), "positive control");
}
