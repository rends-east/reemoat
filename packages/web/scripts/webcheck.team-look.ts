import { readdirSync, readFileSync } from "node:fs";

import { check, report } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

process.stdout.write("\nthe team page: one look\n");
{
  const files: { file: string; text: string }[] = [];
  const walk = (dir: URL, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(new URL(`${entry.name}/`, dir), `${prefix}${entry.name}/`);
      else if (entry.name.endsWith(".tsx") || entry.name.endsWith(".ts")) files.push({ file: `${prefix}${entry.name}`, text: stripComments(readFileSync(new URL(entry.name, dir), "utf8")) });
    }
  };
  walk(new URL("../src/team/", import.meta.url), "");
  report("the team sources were read", files.length > 100, `${files.length} files`);

  const bare: string[] = [];
  for (const { file, text } of files.filter((one) => one.file.endsWith(".tsx"))) {
    for (const found of text.matchAll(/<(Button|DangerButton)(?=[\s>/])/g)) {
      let depth = 0;
      let quote: string | null = null;
      let at = found.index + found[0].length;
      for (; at < text.length; at += 1) {
        const char = text[at]!;
        if (quote !== null) {
          if (char === quote) quote = null;
        } else if (char === "{") depth += 1;
        else if (char === "}") depth -= 1;
        else if (char === '"' || char === "'" || (depth > 0 && char === "`")) quote = char;
        else if (depth === 0 && char === ">") break;
      }
      // The main act across the column (`wide`) has the one size of the main act and carries none (CONTRACT-77).
      if (!/\ssize=|\swide\b/.test(text.slice(found.index, at))) bare.push(`${file}:${text.slice(0, found.index).split("\n").length}`);
    }
  }
  check("every Button and DangerButton says its size", bare, []);
  check("no heading is drawn in capitals, and nothing names the settings' caps constants", files.filter((one) => /\buppercase\b|SETTINGS_HEADING|MENU_HEADING/.test(one.text)).map((one) => one.file), []);
  const parts = files.find((one) => one.file === "parts.tsx")!.text;
  check(
    "the two headings and the link button are written once, in parts",
    [/export const HEADING = "text-sm font-semibold"/.test(parts), /export const SMALL_HEADING = "text-2xs font-semibold text-faint"/.test(parts), /export const LINK_BUTTON =/.test(parts)],
    [true, true, true],
  );
  check("a link drawn as a button takes LINK_BUTTON", files.filter((one) => /<a [^>]*rounded-md border border-edge-strong px-/.test(one.text)).map((one) => one.file), []);
  check("no raw date is written into a message", files.filter((one) => /en-GB/.test(one.text) && /day: "numeric"/.test(one.text)).map((one) => one.file), []);
}

process.stdout.write("\nthe team page: its own lines, light and dark\n");
{
  const strip = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "");
  const css = strip(srcFile("index.css"));
  const own = strip(srcFile("team/team.css"));
  const tokens = (block: string): Map<string, string> => new Map([...block.matchAll(/--color-([a-z-]+):\s*([^;]+);/g)].map((m) => [m[1] ?? "", (m[2] ?? "").trim().toLowerCase()]));
  const at = (text: string, start: string): string => {
    const from = text.indexOf(start);
    return from < 0 ? "" : text.slice(from, text.indexOf("\n}", from));
  };
  const palettes = {
    light: { shared: tokens(at(css, "@theme {")), own: tokens(at(own, ":root {")) },
    dark: { shared: tokens(at(css, ':root[data-theme="dark"] {')), own: tokens(at(own, ':root[data-theme="dark"] {')) },
  };
  const rgb = (hex: string): number[] => [1, 3, 5].map((from) => parseInt(hex.slice(from, from + 2), 16));
  const lum = (hex: string): number => {
    const [r, g, b] = rgb(hex).map((value) => { const unit = value / 255; return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (one: string, other: string): number => (Math.max(lum(one), lum(other)) + 0.05) / (Math.min(lum(one), lum(other)) + 0.05);
  for (const [name, { shared, own: mine }] of Object.entries(palettes)) {
    const line = mine.get("edge-strong") ?? "";
    const old = shared.get("edge-strong") ?? "";
    const valid = /^#[0-9a-f]{6}$/.test(line) && /^#[0-9a-f]{6}$/.test(old);
    report(`${name}: the page's own line and the shared one were read`, valid, `${line} against ${old}`);
    if (!valid) continue;
    const papers = ["ink", "surface", "raised"].map((paper) => shared.get(paper) ?? "#000000");
    check(`${name}: the line clears 3:1 on ink, surface and raised`, papers.filter((paper) => ratio(line, paper) < 3), []);
    check(`${name}: and is no harder than the shared one on every paper`, papers.filter((paper) => ratio(line, paper) > ratio(old, paper)), []);
  }
  check("team.css keys the dark line on data-theme, as index.css does, and nothing else", [/:root\[data-theme="dark"\]/.test(own), /prefers-color-scheme/.test(own)], [true, false]);
  check("team.css is imported by the page's entry after index.css, and by nothing else", [/import "\.\.\/index\.css";\s*import "\.\/team\.css";/.test(srcFile("team/main.tsx")), /team\.css/.test(srcFile("gate-main.tsx"))], [true, false]);
}

process.stdout.write("\nthe team page: a field that saves itself\n");
{
  const kit = stripComments(srcFile("team/settings/kit.tsx"));
  const quiet = stripComments(srcFile("team/automation/QuietSection.tsx"));
  check(
    "a change is compared with the value last sent, and a failed value waits to be sent again",
    [/sent\.current \?\? held/.test(kit), /waiting\.current \?\?= next/.test(kit), /if \(sent\.current === next\) sent\.current = null/.test(kit)],
    [true, true, true],
  );
  check("a timer is set only for what waits, and a draft can drop it", [/after !== null && waiting\.current !== null/.test(kit), /cancel: \(\) =>/.test(kit)], [true, true]);
  check("a failure offers Retry beside its message, and leaving sends what failed once more", [/>Retry<\/Button>/.test(kit), /useEffect\(\(\) => \(\) => flushed\.current\(\), \[\]\)/.test(kit)], [true, true]);
  check("quiet hours are saved by a Save and a Cancel that stand once they differ, not by the hook", [/useAutosave/.test(quiet), />Save<\/KitButton>/.test(quiet), /label: "Cancel"/.test(quiet), /disabled=\{problem !== null\}/.test(quiet)], [false, true, true, true]);
  const users = ["team/settings/GeneralPage.tsx", "team/settings/LimitsPage.tsx", "team/account/AccountPage.tsx"].map((file) => [file, stripComments(srcFile(file))] as const);
  check("every page that autosaves draws the mark with its Retry", users.filter(([, text]) => /useAutosave/.test(text) && !/<SaveMark (\{\.\.\.mark\}|state=\{name\.state\} retry=)/.test(text)).map(([file]) => file), []);
}
