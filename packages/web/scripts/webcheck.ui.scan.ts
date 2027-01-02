import { readdirSync, readFileSync, statSync } from "node:fs";

export interface Hit {
  line: number;
  text: string;
}

export interface Found {
  classes: Hit[];
  tags: Hit[];
}

const ROOT = new URL("../src/", import.meta.url);

export const KIT_DIRS = ["ui/kit/", "gallery/"];

export const EXCEPTIONS: Record<string, { may: "classes" | "all"; why: string }> = {
  "team/usage/Chart.tsx": { may: "all", why: "a chart's axes and bars are measured in its data" },
  "team/views/Gantt.tsx": { may: "all", why: "the Dates grid is a day-wide grid of its own" },
  "ui/DiffView.tsx": { may: "all", why: "a diff's gutter and hunks are a grid of their own" },
  "ui/TerminalPanel.tsx": { may: "all", why: "the terminal is xterm's box" },
  "ui/Markdown.tsx": { may: "all", why: "markdown is drawn from tags the author wrote" },
};

const FORBIDDEN = new RegExp(
  [
    String.raw`-?m[xytblrse]?-[\w\[\].\/%-]+`,
    String.raw`p[xytblrse]?-[\w\[\].\/%-]+`,
    String.raw`(?:gap|gap-x|gap-y|space-x|space-y|size|h|min-h|max-h)-[\w\[\].\/%-]+`,
    String.raw`text-(?:2xs|xs|sm|base|lg|xl|\[[^\]]+\]|fg|muted|faint|danger|brand|add-ink|del-ink|caution|code|link|on-brand|label-[a-z]+|syn-[a-z]+)`,
    String.raw`font-(?:normal|medium|semibold|bold|mono|light)`,
    String.raw`(?:leading|tracking)-[\w\[\].-]+`,
    String.raw`bg-[\w\[\].\/-]+`,
    String.raw`border(?:-[\w\[\].\/-]+)?`,
    String.raw`divide(?:-[\w\[\].\/-]+)?`,
    String.raw`ring(?:-[\w\[\].\/-]+)?`,
    String.raw`rounded(?:-[\w\[\].\/-]+)?`,
    String.raw`shadow(?:-[\w\[\].\/-]+)?`,
    String.raw`(?:fill|stroke)-[\w\[\].\/-]+`,
  ].map((one) => `(?:${one})`).join("|"),
);

const BARE = new Set(["border", "divide", "ring", "rounded", "shadow"]);
const TAGS = /<(button|input|textarea|table|h[1-6])(?=[\s>/])/g;

const variantless = (token: string): string => {
  let depth = 0;
  let last = -1;
  for (let at = 0; at < token.length; at += 1) {
    const char = token[at];
    if (char === "[" || char === "(") depth += 1;
    else if (char === "]" || char === ")") depth -= 1;
    else if (char === ":" && depth === 0) last = at;
  }
  return token.slice(last + 1).replace(/^!/, "");
};

export function classesOf(literal: string): string[] {
  const tokens = literal.split(/\s+/).filter((one) => one !== "");
  if (tokens.length === 0 || tokens.some((one) => !/^[!\w\[\]\-:./%@()&>*=,#'_+~^]+$/.test(one) || /^[A-Z][a-z]+$/.test(one) || one.endsWith(","))) return [];
  const bare = tokens.map(variantless);
  const hits = bare.filter((one) => FORBIDDEN.test(one) && new RegExp(`^(?:${FORBIDDEN.source})$`).test(one));
  const hyphenated = hits.filter((one) => !BARE.has(one) || bare.some((other) => other.includes("-")));
  return hyphenated.length === 0 ? [] : hyphenated;
}

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, (one) => one.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`])\/\/[^\n]*/g, (_, lead: string) => lead);
}

export function scan(text: string, may: "none" | "classes" | "all" = "none"): Found {
  const source = stripComments(text);
  const found: Found = { classes: [], tags: [] };
  if (may === "all") return found;
  const lineOf = (index: number): number => source.slice(0, index).split("\n").length;
  if (may === "none") {
    for (const match of source.matchAll(TAGS)) found.tags.push({ line: lineOf(match.index ?? 0), text: `<${match[1]}>` });
    for (const match of source.matchAll(/\bstyle=\{\{/g)) found.classes.push({ line: lineOf(match.index ?? 0), text: "style={{" });
  }
  const literals = (text: string, base: number): void => {
    for (const match of text.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)) {
      const body = match[2] ?? "";
      const at = base + (match.index ?? 0);
      for (const one of classesOf(body.replace(/\$\{[^}]*\}/g, " "))) found.classes.push({ line: lineOf(at), text: one });
      if (match[1] === "`") for (const inner of body.matchAll(/\$\{([^}]*)\}/g)) literals(inner[1] ?? "", at);
    }
  };
  literals(source, 0);
  return found;
}

function walk(dir: string, out: string[]): void {
  for (const entry of readdirSync(new URL(dir, ROOT))) {
    const path = `${dir}${entry}`;
    if (statSync(new URL(path, ROOT)).isDirectory()) walk(`${path}/`, out);
    else if (entry.endsWith(".tsx")) out.push(path);
  }
}

export function scanAll(): Map<string, Found> {
  const files: string[] = [];
  walk("", files);
  const out = new Map<string, Found>();
  for (const file of files.sort()) {
    if (KIT_DIRS.some((dir) => file.startsWith(dir))) continue;
    const may = EXCEPTIONS[file]?.may ?? "none";
    out.set(file, scan(readFileSync(new URL(file, ROOT), "utf8"), may));
  }
  return out;
}

export const total = (found: Found): number => found.classes.length + found.tags.length;
