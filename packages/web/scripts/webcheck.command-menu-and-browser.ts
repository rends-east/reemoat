import { readFileSync, readdirSync } from "node:fs";
import { check } from "./webcheck.env.js";
import { srcFile, srcFiles, stripComments } from "./webcheck.source.js";
import { displayCwd, folderLabel, sessionLabel } from "./webcheck.modules.js";

// Tailwind v4 emits utilities alphabetically, so a utility appended to a shared class string (MENU_ROW, menuRow) never overrides one it already sets.
process.stdout.write("\nwhat a call site may append to a shared class string\n");
{
  const WEB_SRC = new URL("../src/", import.meta.url);
  const sources: { file: string; text: string }[] = [];
  const walk = (dir: URL, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        walk(new URL(`${entry.name}/`, dir), `${prefix}${entry.name}/`);
      } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
        sources.push({
          file: `${prefix}${entry.name}`,
          text: readFileSync(new URL(entry.name, dir), "utf8"),
        });
      }
    }
  };
  walk(WEB_SRC, "");

// `(?<![\w:-])` excludes variants such as `sm:hidden`, which do win over their bare form.
  const FAMILIES: [string, RegExp][] = [
    ["align-items", /(?<![\w:-])items-(?:start|end|center|baseline|stretch)\b/g],
    ["justify-content", /(?<![\w:-])justify-(?:start|end|center|between|around|evenly)\b/g],
    ["font-size", /(?<![\w:-])text-(?:2xs|xs|sm|base|lg|xl|2xl|3xl)\b/g],
    // The whole token: `\b` stops at a hyphen, so `flex-wrap` read as the display utility `flex`.
    ["display", /(?<![\w:-])(?:flex|grid|block|inline-flex|inline-block|hidden)(?![\w-])/g],
    ["white-space", /(?<![\w:-])whitespace-[a-z-]+\b/g],
    ["text-align", /(?<![\w:-])text-(?:left|center|right)\b/g],
  ];
  const familiesOf = (text: string): Map<string, string[]> => {
    const found = new Map<string, string[]>();
    for (const [name, pattern] of FAMILIES) {
      const hits = [...new Set(text.match(pattern) ?? [])];
      if (hits.length > 0) found.set(name, hits);
    }
    return found;
  };

  const defined = new Map<string, { where: string; sets: Map<string, string[]> }>();
  const CONST_DEF = /export const ([A-Z][A-Z0-9_]*)\s*=\s*(`[^`]*`|"[^"]*")/g;
  const FN_DEF = /export function ([a-z][A-Za-z0-9]*)\([^)]*\): string \{([\s\S]*?)\n\}/g;
  for (const { file, text } of sources) {
    for (const match of text.matchAll(CONST_DEF)) {
      const sets = familiesOf(match[2] ?? "");
      if (sets.size > 0) defined.set(match[1] ?? "", { where: file, sets });
    }
    for (const match of text.matchAll(FN_DEF)) {
      const sets = familiesOf(match[2] ?? "");
      if (sets.size > 0) defined.set(match[1] ?? "", { where: file, sets });
    }
  }

  // `[^`]*` assumes no call site nests a template literal inside another.
  const clashes: string[] = [];
  let sites = 0;
  const names = [...defined.keys()];
  if (names.length > 0) {
    const CALL = new RegExp(`\\$\\{(${names.join("|")})(?:\\([^)]*\\))?\\}([^\`]*)`, "g");
    for (const { file, text } of sources) {
      for (const match of text.matchAll(CALL)) {
        const def = defined.get(match[1] ?? "");
        if (def === undefined) continue;
        sites += 1;
        const added = familiesOf(match[2] ?? "");
        for (const [family, addedHits] of added) {
          const ownHits = def.sets.get(family);
          if (ownHits === undefined) continue;
          // Any overlap in the family is a clash, even when the shared string already names the same member.
          clashes.push(`${file}: ${match[1]} decides ${family} (${ownHits.join("/")}), the call site adds ${addedHits.join("/")}`);
        }
      }
    }
  }

  check("the sweep found the shared class strings", defined.size >= 5, true);
  check("and found call sites interpolating them", sites >= 10, true);
  check("no call site appends a utility the shared string already decides", clashes, []);
}

process.stdout.write("\nwhat is actually on screen\n");
{
  // A folderless row drops the `~/` root marker but keeps the folder (Q3.581).
  const ROOTS = ["/home/u"];
  check("a row drops the root marker and keeps the folder", folderLabel("/home/u/api", ROOTS), "api");
  check("and the marker is what displayCwd still carries", displayCwd("/home/u/api", ROOTS), "~/api");
  check("a session deeper in keeps every level below the root", folderLabel("/home/u/api/packages/web", ROOTS), "api/packages/web");
  check("the root itself stays the marker rather than becoming empty", folderLabel("/home/u", ROOTS), "~");
  check("and a path under no root is untouched", folderLabel("/opt/srv/thing", []), "…/srv/thing");

  // An unnamed session falls back to folderLabel, and SessionLine suppresses the subline by comparing the two strings.
  const unnamed = { snapshot: { title: null, workspace: { requestedCwd: "/home/u/api" } } };
  check("an unnamed session is named after its folder, with no marker", sessionLabel(unnamed as never, ROOTS), "api");
  check(
    "and the row's own path is the same string, so the duplicate is suppressed",
    sessionLabel(unnamed as never, ROOTS) === folderLabel("/home/u/api", ROOTS),
    true,
  );

  // A chat with no folder (Q3.751): every one in the one group, named for what it is and never by its tmp directory.
  {
    check(
      "and an unnamed one is called No folder, never after its tmp directory",
      sessionLabel({ snapshot: { title: null, workspace: { requestedCwd: "/private/tmp/reemoat-501/s_one", scratch: true } } } as never, ROOTS),
      "No folder",
    );
    check("while a title still leads", sessionLabel({ snapshot: { title: "Quick", workspace: { requestedCwd: "/x", scratch: true } } } as never), "Quick");
  }

}

process.stdout.write("\nsession labels\n");
{
  const labelOf = (title: unknown) =>
    sessionLabel({
      snapshot: { title, workspace: { requestedCwd: "/home/u/work/proj" } },
    } as never);

  check("a name wins", labelOf("Fix the reconnect"), "Fix the reconnect");
  check("an unnamed session falls back to its path", labelOf(null), "…/work/proj");
  check("and so does one from a daemon that has no titles", labelOf(undefined), "…/work/proj");
  check("a whitespace-only name falls back too", labelOf("   "), "…/work/proj");
  check("the result is always a plain string", typeof labelOf("x"), "string");
}

{
  // Every menu takes its direction from bits.tsx's menuPlacement, which measures the scroller rather than the viewport.
  const files = srcFiles();

  const homegrown = files.filter((f) => {
    const body = stripComments(srcFile(f));
    return [...body.matchAll(/setPlacement\(/g)].some(
      (m) => !body.slice(m.index + m[0].length).startsWith("menuPlacement("),
    );
  });
  check("every menu takes its direction from the one helper", homegrown, []);

  {
    // Q3.759: a session's menu opens at a point, down and right, and is pushed back inside the window rather than flipped.
    const { menuSpot } = await import("../src/ui/bits.js");
    const view = { width: 1000, height: 800 };
    const size = { width: 208, height: 260 };
    check(
      "a session's menu opens down and right of the point, and slides back in at an edge instead of flipping",
      [
        menuSpot({ x: 100, y: 100 }, size, view),
        menuSpot({ x: 950, y: 100 }, size, view),
        menuSpot({ x: 100, y: 700 }, size, view),
        menuSpot({ x: 100, y: 700 }, { width: 208, height: 900 }, view),
      ],
      [
        { left: 100, top: 100 },
        { left: 784, top: 100 },
        { left: 100, top: 532 },
        { left: 100, top: 8 },
      ],
    );
  }

  const bits = stripComments(srcFile("../../ui/src/menuBox.ts"));
  const cap = /export const MENU_MAX_PX = (\d+);/.exec(bits)?.[1] ?? "";
  check("one cap holds every list, and its layer is given it", [cap, /cap=\{MENU_MAX_PX\}/.test(stripComments(srcFile("../../ui/src/Pick.tsx"))), /MENU_MAX_PX/.test(stripComments(srcFile("ui/bits.tsx")))], ["288", true, true]);
}
