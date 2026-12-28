import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "tailwindcss";
import { check } from "./webcheck.env.js";

process.stdout.write("\na scrollbar moves nothing: what scrolls reserves its bar's room\n");

const WEB = new URL("../src/", import.meta.url);
const KIT = new URL("../../ui/src/", import.meta.url);

const bare = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, (one) => one.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");

function walk(root: URL, dir: string, out: string[]): string[] {
  for (const entry of readdirSync(new URL(dir, root))) {
    const path = `${dir}${entry}`;
    if (statSync(new URL(path, root)).isDirectory()) walk(root, `${path}/`, out);
    else if (/\.(tsx?|css)$/.test(entry)) out.push(path);
  }
  return out;
}

/** Where one of these may stand all the same, and why. */
const MAY: Record<string, { what: RegExp; why: string }> = {
  "ui/scroll.css": { what: /./, why: "the classes are written here" },
  "ui/bar.ts": { what: /./, why: "the probe that measures the bar" },
  "ui/Grow.tsx": { what: /field-sizing|height/, why: "the one growing field" },
};

const UPRIGHT = /(?<![\w-])overflow(?:-y)?-(?:auto|scroll)(?![\w-])/;
const SIDEWAYS = /(?<![\w-])overflow-x-(?:auto|scroll)(?![\w-])/;
const END = /(?<![\w-])(?:p|px|pr|pe)-(?!bar-|0(?![\w.]))[\w.[\]]+/;

/** What one file writes that would let a scrollbar move something. */
export function moves(file: string, text: string): string[] {
  const out: string[] = [];
  const source = bare(text);
  const add = (index: number, why: string, found: string): void => {
    if (MAY[file]?.what.test(found) === true) return;
    out.push(`${file}:${source.slice(0, index).split("\n").length} ${why}`);
  };
  const each = (pattern: RegExp, why: string): void => {
    for (const match of source.matchAll(pattern)) add(match.index ?? 0, why, match[0]);
  };
  if (file.endsWith(".css")) each(/(?<![\w-])overflow(?:-[xy])?\s*:\s*[^;}]*\b(?:auto|scroll)\b/g, "scrolls by a rule of its own: use the class");
  else {
    each(/\boverflow(?:X|Y)?\s*[:=]\s*["'](?:auto|scroll)/g, "scrolls by a style: use the class");
    each(/\[overflow(?:-[xy])?:(?:auto|scroll)/g, "scrolls by an arbitrary class: use the class");
    each(/\[&::-webkit-scrollbar\]|\[scrollbar-(?:width|gutter)|scroll-stable/g, "treats the bar by hand: `no-scrollbar`, or nothing");
    each(/field-sizing/g, "a growing field made by hand: use `Grow`");
    each(/\.style\.height\s*=\s*[^;\n]*scrollHeight/g, "a field that measures itself: use `Grow`");
    for (const match of source.matchAll(/(["'])((?:\\.|(?!\1)[^\\\n])*)\1|`((?:\\.|[^\\`])*)`/g)) {
      const words = match[2] ?? match[3] ?? "";
      // Two backticks of different strings with markup between them are no class list.
      if (/<\/?[a-zA-Z]|=>/.test(words)) continue;
      if (SIDEWAYS.test(words) && UPRIGHT.test(words)) add(match.index ?? 0, "scrolls both ways by two classes: `overflow-auto`", words);
      if (UPRIGHT.test(words) && !/(?<![\w-])no-scrollbar(?![\w-])/.test(words) && END.test(words)) add(match.index ?? 0, `the end padding does not hold the bar (${END.exec(words)?.[0]}): \`pe-bar-\``, words);
    }
  }
  return out;
}

check("the check tells right from wrong", [
  moves("a.tsx", `"min-h-0 flex-1 overflow-y-auto"`).length,
  moves("a.tsx", `"overflow-y-auto pl-4 pe-bar-4 sm:pl-6 sm:pe-bar-6 py-2"`).length,
  moves("a.tsx", `"overflow-y-auto p-4"`).length,
  moves("a.tsx", `"overflow-y-auto sm:px-6"`).length,
  moves("a.tsx", `"no-scrollbar overflow-y-auto px-2"`).length,
  moves("a.tsx", `"overflow-x-auto overflow-y-auto"`).length,
  moves("a.tsx", `"overflow-x-auto px-4"`).length,
  moves("a.tsx", `"max-h-40 [field-sizing:content]"`).length,
  moves("a.tsx", "box.style.height = `${box.scrollHeight}px`;").length,
  moves("a.tsx", `<div style={{ overflowY: "auto" }} />`).length,
  moves("a.tsx", "<p className=\"overflow-y-auto\">it's</p>\n<p className=\"px-4\">it's</p>").length,
  moves("a.tsx", "`overflow-y-auto ${on ? \"a\" : \"b\"}\n px-4`").length,
  moves("a.css", ".a { overflow-y: auto; }").length,
  moves("a.css", ".a { overflow: hidden; } /* overflow: auto */").length,
], [0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 0, 1, 1, 0]);

{
  const files = [...walk(WEB, "", []).map((path) => ({ name: path, at: new URL(path, WEB) })), ...walk(KIT, "", []).map((path) => ({ name: `ui/${path}`, at: new URL(path, KIT), kit: true }))];
  const found = files.flatMap((one) => moves(one.name, readFileSync(one.at, "utf8")));
  check("no screen and no part of the kit makes a thing scroll, or a field grow, past the classes that reserve the room", found, []);
  // An older WebKit is told `scroll` by a block of its own, which comes last: what a breakpoint changes has to be said there again.
  const late = readFileSync(new URL("scroll.css", KIT), "utf8");
  const said = files.filter((one) => !one.name.endsWith(".css")).flatMap((one) =>
    [...bare(readFileSync(one.at, "utf8")).matchAll(/(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g)]
      .map((match) => match[2] ?? "")
      .filter((words) => UPRIGHT.test(words))
      .flatMap((words) => [...words.matchAll(/(?<![\w-])((?:[\w-]+:)+overflow(?:-y)?-[a-z]+)/g)].map((match) => match[1] ?? "")),
  );
  check("and what a breakpoint makes of a scroller holds in an older WebKit too", [...new Set(said)].filter((one) => !late.includes(`.${one.replaceAll(":", "\\:")}`)), []);
}

// The classes as they come out, so that neither a new Tailwind nor a new style file takes the room back in silence.
{
  const need = createRequire(import.meta.url);
  const sheet = fileURLToPath(new URL("index.css", WEB));
  const built = await compile(readFileSync(sheet, "utf8"), {
    base: dirname(sheet),
    loadStylesheet: async (id: string, base: string) => {
      const path = id === "tailwindcss" ? need.resolve("tailwindcss/index.css") : resolve(base, id);
      return { path, base: dirname(path), content: readFileSync(path, "utf8") };
    },
  });
  const css = built.build(["overflow-y-auto", "overflow-y-scroll", "overflow-auto", "overflow-x-auto", "md:overflow-y-auto", "no-scrollbar", "pe-bar-4"]);
  const ruleOf = (name: string): string => {
    const head = `.${name.replace(":", "\\:")} {`;
    let out = "";
    for (let at = css.indexOf(head); at !== -1; at = css.indexOf(head, at + 1)) {
      let depth = 0;
      for (let i = at + head.length - 1; i < css.length; i += 1) {
        if (css[i] === "{") depth += 1;
        else if (css[i] === "}" && (depth -= 1) === 0) {
          out += css.slice(at + head.length, i);
          break;
        }
      }
    }
    return out.replace(/\s+/g, " ");
  };
  check("what scrolls upright keeps the bar's room, at every width", ["overflow-y-auto", "overflow-y-scroll", "overflow-auto", "md:overflow-y-auto"].map((one) => /scrollbar-gutter: stable/.test(ruleOf(one))), [true, true, true, true]);
  check("what scrolls sideways grows no upright bar", /overflow-y: (hidden|clip)/.test(ruleOf("overflow-x-auto")), true);
  check("a box without a bar has none", /scrollbar-width: none/.test(ruleOf("no-scrollbar")), true);
  check("the end padding holds the bar", /padding-inline-end: max\(0px, calc\(.*var\(--bar/.test(ruleOf("pe-bar-4")), true);
  // Outside a layer a rule on every element beats every class, and no part could take its own bar away.
  const thin = css.search(/scrollbar-width: thin/);
  const layerAt = css.lastIndexOf("@layer", thin);
  let depth = 0;
  for (let i = layerAt; i < thin; i += 1) depth += css[i] === "{" ? 1 : css[i] === "}" ? -1 : 0;
  check("the bar's colour is the one that melts, and unseen at rest", [/scrollbar-color: var\(--thumb\) transparent/.test(css), /--thumb: transparent/.test(css)], [true, true]);
  check("the thin bar is a default that a class may change", thin !== -1 && layerAt !== -1 && depth > 0 && css.slice(layerAt, layerAt + 11) === "@layer base", true);
}
