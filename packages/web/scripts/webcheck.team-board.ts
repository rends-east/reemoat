import { readFileSync } from "node:fs";
import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
const dark = css.slice(css.indexOf(':root[data-theme="dark"]'));
const tokens = (text: string): Map<string, string> => new Map([...text.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1]!, m[2]!]));
const palettes = { light: tokens(css.slice(0, css.indexOf(':root[data-theme="dark"]'))), dark: new Map([...tokens(css.slice(0, css.indexOf(':root[data-theme="dark"]'))), ...tokens(dark)]) };
const lum = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

const parts = stripComments(srcFile("team/parts.tsx"));
const status = [...parts.matchAll(/^\s+(\w+): \["(\w+)", "text-([a-z-]+)"\],$/gm)].map((m) => ({ key: m[1]!, glyph: m[2]!, token: m[3]! }));
const priority = [...parts.matchAll(/"fill-([a-z-]+)"/g)].map((m) => m[1]!);

process.stdout.write("\nthe marks of the board\n");
check("seven statuses, each its own shape", status.map((one) => one.key), ["backlog", "todo", "in_progress", "in_review", "blocked", "done", "cancelled"]);
check("no two statuses share a shape", new Set(status.map((one) => one.glyph)).size, status.length);
const tones = [...status.map((one) => one.token), ...priority, "danger", "faint"];
for (const [name, palette] of Object.entries(palettes)) {
  for (const token of new Set(tones)) {
    const colour = palette.get(token);
    for (const ground of ["surface", "raised"]) {
      const got = colour === undefined ? 0 : ratio(colour, palette.get(ground)!);
      check(`${name}: ${token} on ${ground} is at least 3:1 (${got.toFixed(2)})`, got >= 3, true);
    }
  }
}
check("an unset priority is drawn only in a list of choices", /WHERE_CHOSEN = "hidden \[\[role=menu\]_&\]:inline-flex/.test(parts), true);
check("a due day never wraps", /DueDate[\s\S]*?whitespace-nowrap/.test(parts), true);
check("an empty column says nothing", srcFile("team/board/Board.tsx").includes("No tasks"), false);
check("the panel of work has no search field of its own", srcFile("team/shell/SidePanel.tsx").includes("Search tasks"), false);
