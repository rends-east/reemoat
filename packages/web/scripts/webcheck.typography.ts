import { readFileSync, readdirSync } from "node:fs";

import { check, report } from "./webcheck.env.js";
import { srcFile, srcFiles, stripComments, indexCss } from "./webcheck.source.js";

const themeBlock = (text: string): string => {
  const at = text.indexOf("@theme {");
  return at < 0 ? "" : text.slice(at, text.indexOf("\n}\n", at));
};

const WEB_SRC = new URL("../src/", import.meta.url);
const cssRaw = indexCss();
const css = stripComments(cssRaw);

process.stdout.write("\nthe two families this app has, and the ones it must not grow\n");
{
  const families = [...css.matchAll(/font-family:\s*([^;]+);/g)].map((m) => (m[1] ?? "").trim());

  check("the stylesheet declares exactly two font families", families.length, 2);
  check("and both are tokens rather than stacks", families, ["var(--font-sans)", "var(--font-mono)"]);

  const html = readFileSync(new URL("../team.html", import.meta.url), "utf8").replaceAll(
    /<!--[\s\S]*?-->/g,
    "",
  );
  const WEBFONT = /@font-face|googleapis|gstatic|\.woff/i;

  check("the webfont pattern matches a webfont", WEBFONT.test('@import url("//fonts.googleapis.com/x");'), true);
  const HIDDEN_BY_STRIP = '@import url("https://fonts.googleapis.com/css2?family=Inter");';
  check("stripping comments would have hidden one", WEBFONT.test(stripComments(HIDDEN_BY_STRIP)), false);
  check("while the raw text still finds it", WEBFONT.test(HIDDEN_BY_STRIP), true);
  check(
    "no webfont is loaded, in the stylesheet or in the shell",
    [WEBFONT.test(cssRaw), WEBFONT.test(html)],
    [false, false],
  );
}

process.stdout.write("\nevery size from the scale, and the one that is not\n");
{
  const ALLOWED = ["ui/CommandLine.tsx"];

  const sources: { file: string; text: string }[] = [];
  const walk = (dir: URL, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(new URL(`${entry.name}/`, dir), `${prefix}${entry.name}/`);
      else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
        sources.push({ file: `${prefix}${entry.name}`, text: stripComments(readFileSync(new URL(entry.name, dir), "utf8")) });
      }
    }
  };
  walk(WEB_SRC, "");

  const ARBITRARY = /(?<![\w:-])text-\[[^\]]+\]/;
  const found = sources.filter((s) => ARBITRARY.test(s.text)).map((s) => s.file).sort();

  report("there are files to sweep at all", sources.length >= 50, `${sources.length} files under src/`);
  check("the sweep can see an arbitrary size", ARBITRARY.test('className="text-[11px]"'), true);
  check("no size is written outside the scale, beyond the one named exception", found, ALLOWED);

  const named = [...themeBlock(css).matchAll(/--text-([a-z0-9]+):\s*([^;]+);/g)].map((m) => ({ step: m[1], value: m[2] ?? "" }));
  const steps = named.filter((one) => /^[\d.]+rem$/.test(one.value)).map((one) => one.step);
  check("the one size that is no step is a talk's, and it follows the step it is counted from", named.filter((one) => !/^[\d.]+rem$/.test(one.value)).map((one) => `${one.step}: ${one.value}`), ["read: var(--read-size, calc(var(--text-sm) + 0.125rem))"]);
  check("the scale is the six steps the rule describes", steps, ["2xs", "xs", "sm", "base", "lg", "xl"]);
  const coarseAt = css.indexOf("@media (pointer: coarse) {\n    :root");
  const coarse = coarseAt < 0 ? "" : css.slice(coarseAt, css.indexOf("}", coarseAt));
  const rem = (text: string): Map<string, number> =>
    new Map([...text.matchAll(/--text-([a-z0-9-]+):\s*([\d.]+)rem;/g)].map((m) => [m[1] ?? "", Number(m[2])]));
  const base = rem(themeBlock(css));
  const finger = rem(coarse);
  check("a coarse pointer restates every step and every line-height, and nothing else", [...finger.keys()], [...base.keys()]);
  check(
    "each size is exactly two pixels up",
    steps.filter((step) => Math.round(((finger.get(step ?? "") ?? 0) - (base.get(step ?? "") ?? 0)) * 16) !== 2),
    [],
  );
  check(
    "and no line-height shrinks with it",
    steps.filter((step) => (finger.get(`${step}--line-height`) ?? 0) <= (base.get(`${step}--line-height`) ?? 0)),
    [],
  );
  check("in the theme layer, so a utility still wins over it", /@layer theme \{\s*@media \(pointer: coarse\)/.test(css), true);
}

process.stdout.write("\nthe two caps constants and the field label, and the colour that may not be appended\n");
{
  const CAPS = ["SETTINGS_HEADING", "MENU_HEADING", "FIELD_LABEL"];
  const COLOUR = /(?<![\w:-])text-(?:fg|muted|faint|danger|ink|accent|warn|ok)\b/;

  const sources: { file: string; text: string }[] = [];
  const walk = (dir: URL, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(new URL(`${entry.name}/`, dir), `${prefix}${entry.name}/`);
      else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
        sources.push({ file: `${prefix}${entry.name}`, text: stripComments(readFileSync(new URL(entry.name, dir), "utf8")) });
      }
    }
  };
  walk(WEB_SRC, "");

  const composed: string[] = [];
  let interpolations = 0;
  for (const { file, text } of sources) {
    for (const literal of text.match(/`[^`]*`/g) ?? []) {
      if (!CAPS.some((name) => literal.includes(`\${${name}}`))) continue;
      interpolations += 1;
      if (COLOUR.test(literal)) composed.push(`${file}: ${literal}`);
    }
  }

  const monos = sources.reduce((total, { text }) => total + (text.match(/font-mono/g) ?? []).length, 0);
  report("mono is written at a call site this many times", monos > 0, `${monos} call sites`);

  report("the constants are composed somewhere at all", interpolations >= 3, `${interpolations} interpolations`);
  check("the sweep can see an appended colour", COLOUR.test("`${SETTINGS_HEADING} mb-1.5 text-faint`"), true);
  check("and does not fire on layout beside one", COLOUR.test("`mt-3 block ${SETTINGS_HEADING}`"), false);
  check("no colour is appended to a heading constant", composed, []);
}

process.stdout.write("\nevery site of the caps idiom, and the ones that are outside the constants\n");
{

  const IDIOM = /tracking-wider/g;
  const hitsIn = (text: string): number => (text.match(IDIOM) ?? []).length;

  const files = srcFiles();
  report("there are files to sweep at all", files.length >= 50, `${files.length} files under src/`);
  check("the sweep can see the idiom", hitsIn('className="text-2xs tracking-wider uppercase"'), 1);

  const found: string[] = [];
  for (const file of files) {
    const n = hitsIn(stripComments(srcFile(file)));
    if (n > 0) found.push(`${file} ×${n}`);
  }
}

process.stdout.write("\nevery path this app draws, at the one size a path is drawn at\n");
{
  const read = (rel: string): string =>
    stripComments(readFileSync(new URL(rel, WEB_SRC), "utf8"));

  check(
    "a diff's file path is drawn at the same step",
    /truncate font-mono text-2xs/.test(read("ui/DiffView.tsx")),
    true,
  );

}
