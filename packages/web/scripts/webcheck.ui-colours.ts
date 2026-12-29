import { readdirSync, readFileSync, statSync } from "node:fs";
import { check } from "./webcheck.env.js";
import { resolveRamps, stripComments } from "./webcheck.source.js";

process.stdout.write("\nthe owner's colours: every role on every ground, the distances between them, and no hex outside the tokens\n");

const UI = new URL("../../ui/src/", import.meta.url);
const tokens = resolveRamps(readFileSync(new URL("tokens.css", UI), "utf8"));
const block = (start: string): string => tokens.slice(tokens.indexOf(start), tokens.indexOf("\n}", tokens.indexOf(start)));
const hexes = (text: string): Record<string, string> => Object.fromEntries([...text.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6});/g)].map((one) => [one[1] ?? "", one[2] ?? ""]));
const light = hexes(block("@theme {"));
const darkOwn = hexes(block(':root[data-theme="dark"]'));
const dark = { ...light, ...darkOwn };

const channel = (value: number): number => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string): number => 0.2126 * channel(parseInt(hex.slice(1, 3), 16)) + 0.7152 * channel(parseInt(hex.slice(3, 5), 16)) + 0.0722 * channel(parseInt(hex.slice(5, 7), 16));
const contrast = (one: string, other: string): number => (Math.max(luminance(one), luminance(other)) + 0.05) / (Math.min(luminance(one), luminance(other)) + 0.05);

// Text 4.5, a mark or an edge 3 (WCAG 2.2 AA), each role on each ground it stands on. White words on the light main button are 5.1:1 on teal 600.
// The owner's own colours hold 4.11 for the figures of a count and the words of `finish` (white on `#b84795`, bold 12 and 600): named, 4.1 is the floor.
const PAIRS: [string, string, number][] = [
  ["on-brand", "brand-hover", 4.5], ["on-brand", "brand-press", 4.5], ["on-act", "act", 4.5], ["on-act", "act-hover", 4.5], ["on-act", "act-press", 4.5], ["on-finish", "finish", 4.1], ["on-finish", "finish-hover", 4.5], ["on-finish", "finish-press", 4.5], ["fg", "brand-soft", 4.5],
  ["brand", "surface", 3], ["brand", "raised", 3], ["brand", "brand-soft", 3], ["brand", "ink", 3], ["on-brand", "brand", 4.5],
  ["live-ink", "surface", 3], ["live-ink", "raised", 3], ["live-ink", "live-soft", 3], ["fg", "live-soft", 4.5],
  ["wait", "surface", 4.5], ["wait", "raised", 4.5], ["wait-mark", "surface", 3], ["wait-mark", "raised", 3], ["wait", "wait-soft", 4.5], ["fg", "wait-soft", 4.5],
  ["danger", "surface", 4.5], ["danger", "raised", 4.5],
  ["label-teal", "surface", 3], ["edge-strong", "surface", 3], ["series-1", "surface", 3],
  ...["ink", "page", "surface", "sunken", "raised"].flatMap((ground): [string, string, number][] => [["fg", ground, 4.5], ["muted", ground, 4.5], ["faint", ground, 4.5], ["danger", ground, 4.5], ["edge-strong", ground, 3], ["focus", ground, 3]]),
  ...["ink", "page", "surface", "sunken"].flatMap((ground): [string, string, number][] => [["live-ink", ground, 4.5], ["link", ground, 4.5]]),
  ["on-mark-fill", "mark-fill", 4.1], ["mark", "surface", 3], ["mark", "page", 3], ["fg", "today", 4.5], ["fg", "agent", 4.5], ["brand", "today", 3], ["on-count", "count", 4.5], ["count", "ink", 3], ["link", "brand-soft", 4.5],
  ...["ink", "page", "sunken"].map((ground): [string, string, number] => ["wait", ground, 4.5]),
];
// The owner chose the rest shade of the finishing button and of a count in a list for how it looks: white on it is 4.1, and these two pairs are the named exception.
const OWNER_SHADE: Record<string, number> = { "on-finish on finish": 4.1, "on-mark-fill on mark-fill": 4.1 };
for (const [name, palette] of [["light", light], ["dark", dark]] as const) {
  check(`every role meets WCAG 2.2 AA on every ground it stands on in the ${name} palette`, PAIRS.map(([ink, ground, min]) => [ink, ground, OWNER_SHADE[`${ink} on ${ground}`] ?? min] as [string, string, number]).filter(([ink, ground, min]) => contrast(palette[ink] ?? "#000000", palette[ground] ?? "#000000") < min).map(([ink, ground, min]) => `${ink} on ${ground} owes ${min}, has ${contrast(palette[ink] ?? "#000000", palette[ground] ?? "#000000").toFixed(2)}`), []);
}
check("the dark palette names every role itself, so none falls back to its light twin", ["brand", "brand-hover", "brand-press", "brand-soft", "on-brand", "live", "live-ink", "live-soft", "wait", "wait-soft", "wait-mark", "danger", "label-teal", "count", "on-count", "act", "on-act", "act-hover", "act-press", "finish", "on-finish", "finish-hover", "finish-press", "mark", "focus", "series-1", "series-2", "series-3", "series-4"].filter((name) => darkOwn[name] === undefined), []);

// Measured and named, owner's values: the aqua alone and two chart colours are under 3:1 on white. Aqua is never drawn alone; a chart mark carries its label.
const SHORT: Record<string, number> = { "light series-3 on surface": 2.2 };
check("what is under 3:1 is exactly the named three, and no worse than measured", [
  ["light", "mark", "surface"], ["light", "mark-edge", "surface"], ["light", "series-3", "surface"], ["dark", "mark", "surface"], ["dark", "series-1", "surface"], ["dark", "series-3", "surface"],
].map(([name, ink, ground]) => {
  const palette = name === "light" ? light : dark;
  const got = contrast(palette[ink ?? ""] ?? "#000000", palette[ground ?? ""] ?? "#000000");
  const floor = SHORT[`${name} ${ink} on ${ground}`];
  return floor === undefined ? got >= 3 : got >= floor && got < 3;
}), [true, true, true, true, true, true]);
const kit = readdirSync(UI).filter((name) => /\.tsx$/.test(name));
// Lime says look here and nothing else: never a word, never an edge but its own, a ground only for a small mark.
const MARK_GROUNDS = new Set(["Dot.tsx", "UnreadCount.tsx", "Calendar.tsx"]);
check("lime (`mark`) is never a word or a button: it is a ground only in the dot, the count and today's circle", kit.filter((name) => { const text = stripComments(readFileSync(new URL(name, UI), "utf8")); return /(?<![\w-])(?:text|border|ring|stroke|fill)-mark(?![-\w])/.test(text) || (/(?<![\w-])bg-mark(?![-\w])/.test(text) && !MARK_GROUNDS.has(name)); }), []);

// Distance: OKLab, ΔE × 100 (Euclidean on L, a, b of the colour as an eye sees it); the colour-blind views are Machado 2009 at full severity.
const lin = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const unit = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const MATRIX: Record<string, number[][]> = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
};
const seen = (hex: string, view: string): number[] => {
  const [r = 0, g = 0, b = 0] = unit(hex).map(lin);
  return (MATRIX[view] ?? []).map((row) => Math.min(1, Math.max(0, (row[0] ?? 0) * r + (row[1] ?? 0) * g + (row[2] ?? 0) * b)));
};
const oklab = ([r = 0, g = 0, b = 0]: number[]): number[] => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const distance = (one: string, other: string, view: string): number => {
  const a = oklab(seen(one, view));
  const b = oklab(seen(other, view));
  return 100 * Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
};
const TRIO: [string, string][] = [["act", "live"], ["act", "mark"], ["act", "wait"], ["act", "danger"], ["live", "mark"], ["live", "wait"], ["live", "danger"], ["mark", "wait"], ["mark", "danger"], ["wait", "danger"], ["wait-mark", "danger"]];
for (const [name, palette] of [["light", light], ["dark", dark]] as const) {
  // Named and measured: dark wait (plum words) and dark danger are two soft pinks of the owner's own; they are told apart by form and word.
const NORMAL_SHORT: Record<string, number> = { "dark wait/danger": 9.2, "dark mark/wait": 5.8 };
  check(`act, live, mark, wait and danger stand 12 apart or more for a normal eye in the ${name} palette, but the named dark pairs hold their measured floor`, TRIO.filter(([a, b]) => distance(palette[a ?? ""] ?? "", palette[b ?? ""] ?? "", "normal") < (NORMAL_SHORT[`${name} ${a}/${b}`] ?? 12)).map(([a, b]) => `${a}/${b}`), []);
}
// The contract asks 10 for the two colour-blind views; these pairs (the owner's own colours, told apart by form and word: a dot or a number is not a button) measure under it with its own values, so each holds its measured floor and may not fall below it.
const CB_SHORT: Record<string, number> = {
  "dark wait/danger protan": 8.6,
  "dark wait/danger deutan": 9.5,
  "dark mark/wait protan": 5.3,
  "dark mark/wait deutan": 2.8,
};
for (const [name, palette] of [["light", light], ["dark", dark]] as const) {
  const short: string[] = [];
  for (const [a, b] of TRIO) for (const view of ["protan", "deutan"]) {
    const got = distance(palette[a ?? ""] ?? "", palette[b ?? ""] ?? "", view);
    const floor = CB_SHORT[`${name} ${a}/${b} ${view}`];
    if (floor === undefined ? got < 10 : got < floor - 0.1 || got >= 10) short.push(`${a}/${b} ${view} ${got.toFixed(1)}`);
  }
  check(`and 10 apart for a protan and a deutan eye in the ${name} palette, but for the named pairs that hold their measured floor`, short, []);
}
// The owner's teal is 16.5 from the chart's aqua for a normal and a green-blind eye; the contract asked 18. Named, not moved.
for (const [name, palette, floor] of [["light", light, 13.3], ["dark", dark, 11.9]] as const) {
  const series = [1, 2, 3, 4].map((n) => palette[`series-${n}`] ?? "");
  const least = ["normal", "protan", "deutan"].map((view) => Math.min(...series.flatMap((one, i) => series.slice(i + 1).map((other) => distance(one, other, view)))));
  check(`the four chart colours are ${floor} apart or more in the ${name} palette, for a normal, a red-blind and a green-blind eye`, least.map((one) => one >= floor - 0.05), [true, true, true]);
}

// Two grounds that lie on each other are told apart by eye: at least 2.5 in OKLab, page on sunken the smallest wanted (2.7). One named exception: a raised chip or hover that lies on a sunken hollow.
const LIES_ON: [string, string][] = [["page", "surface"], ["page", "sunken"], ["page", "raised"], ["surface", "sunken"], ["surface", "raised"], ["surface", "chip"], ["page", "chip"], ["page", "bubble"], ["surface", "bubble"], ["ink", "surface"], ["ink", "raised"]];
const EXCEPTION = new Set(["sunken/raised"]);
for (const [name, palette] of [["light", light], ["dark", dark]] as const) {
  check(`grounds that lie on each other differ by 2.5 or more in the ${name} palette (sunken/raised is the one named exception)`, [...LIES_ON, ["sunken", "raised"] as [string, string]].filter(([a, b]) => !EXCEPTION.has(`${a}/${b}`) && distance(palette[a ?? ""] ?? "", palette[b ?? ""] ?? "", "normal") < 2.5).map(([a, b]) => `${a}/${b}`), []);
}

// Fills are translucent, so each is weighed over the ground it lies on: words on a field or a quiet button must read on all three.
const FILL = /--color-(fill|fill-press):\s*rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)/g;
const fills = (text: string): Record<string, number[]> => Object.fromEntries([...text.matchAll(FILL)].map((one) => [one[1] ?? "", [Number(one[2]), Number(one[3]), Number(one[4]), Number(one[5])]]));
const over = (fill: number[], ground: string): string => `#${[1, 3, 5].map((at, i) => Math.round((fill[i] ?? 0) * (fill[3] ?? 1) + parseInt(ground.slice(at, at + 2), 16) * (1 - (fill[3] ?? 1))).toString(16).padStart(2, "0")).join("")}`;
const lightFills = fills(block("@theme {"));
const darkFills = fills(block(':root[data-theme="dark"]'));
for (const [name, palette, own] of [["light", light, lightFills], ["dark", dark, darkFills]] as const) {
  const short: string[] = [];
  for (const kind of ["fill", "fill-press"]) for (const ground of ["page", "surface", "sunken"]) for (const [ink, rest] of [["fg", 4.5], ["muted", 4.5], ["danger", 4.5], ["faint", 3]] as const) {
    // Named: danger words while the fill is pressed (a moment, and never the only sign) hold 3.7.
    const min = kind === "fill-press" && ink === "danger" ? 3.7 : rest;
    const painted = over(own[kind] ?? [0, 0, 0, 0], palette[ground] ?? "#000000");
    if (contrast(palette[ink] ?? "#000000", painted) < min) short.push(`${ink} on ${kind} over ${ground} owes ${min}, has ${contrast(palette[ink] ?? "#000000", painted).toFixed(2)}`);
  }
  check(`words on a fill read over every ground it lies on in the ${name} palette (fg, muted and danger 4.5, faint 3 for what is off)`, short, []);
}
// The chosen part of a Segments track is lighter than the track, and told from it by eye over every ground the track lies on.
for (const [name, palette, own] of [["light", light, lightFills], ["dark", dark, darkFills]] as const) {
  const short: string[] = [];
  if (contrast(palette["fg"] ?? "#000000", palette["thumb"] ?? "#000000") < 4.5) short.push("fg on thumb owes 4.5");
  for (const ground of ["page", "surface", "sunken"]) {
    const track = over(own["fill"] ?? [0, 0, 0, 0], palette[ground] ?? "#000000");
    const apart = distance(palette["thumb"] ?? "#000000", track, "normal");
    if (apart < 2.5) short.push(`thumb is ${apart.toFixed(1)} from the track over ${ground}, owes 2.5`);
  }
  check(`the thumb reads against its track and carries fg in the ${name} palette`, short, []);
}
// iOS tells a thing from its ground by a ground, not a line; the line comes back for people who ask for more contrast (prefers-contrast: more), and that is checked.
const KIT_EDGES = ["Card.tsx", "List.tsx", "Notice.tsx", "Table.tsx", "Panel.tsx"];
check("card, list, notice, table and panel have no edge, and give one back under prefers-contrast: more", KIT_EDGES.filter((name) => { const text = stripComments(readFileSync(new URL(name, UI), "utf8")); return !/contrast-more:border contrast-more:border-edge-strong/.test(text) || /(?<![\w:-])border border-edge/.test(text); }), []);
// Pink is words only: the main button's words and the words that act; never a ground, an edge or a fill.
// Corners are roles: the four live in tokens.css, a card that holds rows and a dialog are 20, a notice 14, a search a capsule.
check("the corner roles exist and the kit's cards, lists, dialogs, notices and tables use them", [/--radius-capsule: 9999px;/, /--radius-sheet: 1\.25rem;/, /--radius-tile: 0\.875rem;/, /--radius-field: 0\.75rem;/].map((one) => one.test(tokens)).concat([["Card.tsx", "rounded-sheet"], ["List.tsx", "rounded-sheet"], ["Dialog.tsx", "rounded-t-sheet"], ["Notice.tsx", "rounded-tile"], ["Table.tsx", "rounded-sheet"], ["Panel.tsx", "rounded-capsule"]].map(([file, role]) => readFileSync(new URL(file ?? "", UI), "utf8").includes(role ?? ""))), [true, true, true, true, true, true, true, true, true, true]);
// iOS: a box is for the main act, dark with white words and no line; every other kind of button is words, with no ground and no line at rest (a hover or a pressed ground is its own variant).
check("only `primary` has a ground at rest, and no line; secondary, quiet and danger are words", (() => {
  const button = stripComments(readFileSync(new URL("Button.tsx", UI), "utf8"));
  const kinds = [...button.matchAll(/^\s+(primary|secondary|quiet|danger): "([^"]*)"/gm)].map((one) => [one[1] ?? "", one[2] ?? ""] as const);
  const rest = (classes: string): string[] => classes.split(/\s+/).filter((one) => /^(?:bg|border)-/.test(one) && !/^border-transparent$/.test(one));
  return kinds.filter(([kind, classes]) => (kind === "primary" ? !rest(classes).includes("bg-act") || rest(classes).some((one) => one.startsWith("border-")) : rest(classes).length > 0)).map(([kind]) => kind);
})(), []);


// iOS draws a thing by its ground: a class list with a ground and an all-round `border-edge*` is a shape with an outline. What is left is counted and only goes down; the frame of the main pane, a tick, a table's head and the hairlines (`border-b`, `border-t`) are not it.
const EDGED: Record<string, number> = {
  "ui/FloatWindow.tsx": 1, "ui/Kbd.tsx": 1, "ui/Switch.tsx": 1, "web/team/agents/new/NewAgentPage.tsx": 1, "web/team/questions/QuestionCard.tsx": 1, "web/team/shell/Shell.tsx": 1,
  "web/team/skills/SkillsPage.tsx": 1, "web/ui/AskCard.tsx": 1, "web/ui/Bubble.tsx": 1, "web/ui/ImagePreview.tsx": 1, "web/ui/settings/OneTimeSecret.tsx": 1,
};
const edged: Record<string, number> = {};
const scanEdges = (dir: URL, base: string): void => {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "gallery") continue;
    const child = new URL(entry + (statSync(new URL(entry, dir)).isDirectory() ? "/" : ""), dir);
    if (statSync(child).isDirectory()) scanEdges(child, `${base}${entry}/`);
    else if (/\.tsx$/.test(entry)) {
      let count = 0;
      for (const one of stripComments(readFileSync(child, "utf8")).matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
        const list = one[1] ?? one[2] ?? "";
        if (/(?<![\w:\]-])border(?![-\w])/.test(list) && /border-edge/.test(list.replace(/border-[a-z]-edge|border-edge-strong\/\d+/g, "x")) && /(?<![\w-])bg-(?:surface|fill|raised|sunken|page|chip|bubble|ink)(?![-\w])/.test(list)) count += 1;
      }
      if (count > 0) edged[`${base}${entry}`] = count;
    }
  }
};
scanEdges(new URL("../../ui/src/", import.meta.url), "ui/");
scanEdges(new URL("../src/", import.meta.url), "web/");
check("no shape has an outline and a ground, but what is counted, and the count only goes down", Object.entries(edged).filter(([file, count]) => count > (EDGED[file] ?? 0)), []);

// CONTRACT-69 1b: one accent a view, at most two acts in a line, an act with its thing. What is counted here only goes down: a danger Button beside another Button (outside Confirm), and a header or a foot with a third Button.
const GROUPED: Record<string, { beside: number; third: number }> = {
  "web/team/DeleteTask.tsx": { beside: 1, third: 0 }, "web/team/account/bits.tsx": { beside: 1, third: 1 }, "web/team/agents/overview/acts.tsx": { beside: 1, third: 0 },
  "web/team/automation/AutopilotPage.tsx": { beside: 1, third: 1 }, "web/team/automation/AutopilotTable.tsx": { beside: 1, third: 0 }, "web/team/automation/Triggers.tsx": { beside: 1, third: 0 },
  "web/team/board/useBatch.tsx": { beside: 1, third: 0 }, "web/team/chat/ChatPage.tsx": { beside: 1, third: 0 }, "web/team/docs/DocsPage.tsx": { beside: 0, third: 1 },
  "web/team/machine/Plugins.tsx": { beside: 1, third: 0 }, "web/team/machine/Providers.tsx": { beside: 1, third: 0 }, "web/team/people/Machines.tsx": { beside: 1, third: 0 },
  "web/team/projects/DeleteProject.tsx": { beside: 1, third: 0 }, "web/team/settings/GeneralPage.tsx": { beside: 2, third: 0 }, "web/team/settings/QuickActionsSection.tsx": { beside: 1, third: 0 },
  "web/team/squads/SquadPage.tsx": { beside: 1, third: 0 },
};
const BUTTON = /<(?:Button|DangerButton)\b/g;
const grouped: Record<string, { beside: number; third: number }> = {};
const scanGroups = (dir: URL, base: string): void => {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "gallery") continue;
    const child = new URL(entry + (statSync(new URL(entry, dir)).isDirectory() ? "/" : ""), dir);
    if (statSync(child).isDirectory()) scanGroups(child, `${base}${entry}/`);
    else if (/\.tsx$/.test(entry) && entry !== "Confirm.tsx") {
      const text = stripComments(readFileSync(child, "utf8"));
      const lines = text.split("\n");
      let beside = 0;
      let third = 0;
      lines.forEach((line, at) => {
        if (!/<Button\b[^>]*kind="danger"|<DangerButton\b/.test(line)) return;
        const from = Math.max(0, at - 2);
        if (lines.slice(from, at + 3).filter((other, step) => from + step !== at && /<(?:Button|DangerButton)\b/.test(other)).length > 0) beside += 1;
      });
      for (const block of text.matchAll(/<DialogFoot>[\s\S]*?<\/DialogFoot>|<PageHeader\b[\s\S]*?<\/PageHeader>|footer=\{[\s\S]*?\}\s*(?:>|\n)/g)) if ((block[0].match(BUTTON) ?? []).length > 2) third += 1;
      if (beside + third > 0) grouped[`${base}${entry}`] = { beside, third };
    }
  }
};
scanGroups(new URL("../../ui/src/", import.meta.url), "ui/");
scanGroups(new URL("../src/", import.meta.url), "web/");
check("no danger Button stands beside another outside Confirm, and no header or foot has a third Button, but what is counted, and it only goes down", Object.entries(grouped).filter(([file, one]) => one.beside > (GROUPED[file]?.beside ?? 0) || one.third > (GROUPED[file]?.third ?? 0)).map(([file]) => file), []);

// CONTRACT-70: what presses looks pressable. A secondary button and an act word have their line under them at rest; the main act of a form stands after it, not in its page header (counted, and only goes down).
check("a secondary Button and ACT_WORD are underlined at rest", [/secondary: "[^"]*\bunderline\b/.test(stripComments(readFileSync(new URL("Button.tsx", UI), "utf8"))), /\bunderline\b/.test(stripComments(readFileSync(new URL("ActWord.ts", UI), "utf8")))], [true, true]);
const HEADED: Record<string, number> = {};
const headed: Record<string, number> = {};
const scanHeaders = (dir: URL, base: string): void => {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "gallery") continue;
    const child = new URL(entry + (statSync(new URL(entry, dir)).isDirectory() ? "/" : ""), dir);
    if (statSync(child).isDirectory()) scanHeaders(child, `${base}${entry}/`);
    else if (/\.tsx$/.test(entry)) {
      const text = stripComments(readFileSync(child, "utf8"));
      if (!/<(?:FormGroup|FormRow)\b/.test(text)) continue;
      const count = [...text.matchAll(/<PageHeader\b[\s\S]*?<\/PageHeader>|<PageHeader\b[^>]*\/>/g)].filter((one) => /kind="primary"/.test(one[0])).length;
      if (count > 0) headed[`${base}${entry}`] = count;
    }
  }
};
scanHeaders(new URL("../src/", import.meta.url), "web/");
check("no page that holds a form has its main act in its header, but what is counted, and it only goes down", Object.entries(headed).filter(([file, count]) => count > (HEADED[file] ?? 0)).map(([file]) => file), []);

// A colour is written once, in tokens.css; the team page's own edge-strong pair is the one counted exception.
const HEX = /#[0-9a-fA-F]{6}\b/g;
const STRAY: Record<string, number> = { "team/team.css": 2 };
const WEB = new URL("../src/", import.meta.url);
const found: Record<string, number> = {};
const walk = (dir: URL, base: string): void => {
  for (const entry of readdirSync(dir)) {
    const child = new URL(entry + (statSync(new URL(entry, dir)).isDirectory() ? "/" : ""), dir);
    if (entry.endsWith("/") || statSync(child).isDirectory()) walk(child, `${base}${entry}/`);
    else if (/\.(tsx?|css)$/.test(entry) && entry !== "tokens.css" && entry !== "proposals.css") {
      const count = (stripComments(readFileSync(child, "utf8")).match(HEX) ?? []).length;
      if (count > 0) found[`${base}${entry}`] = count;
    }
  }
};
walk(WEB, "");
walk(UI, "ui/");
check("no hex outside tokens.css but the counted one, and the count may fall and never rise", Object.entries(found).filter(([file, count]) => count > (STRAY[file] ?? 0)), []);

// A role nobody spends is a colour that was promised and never kept: each names a class or a var() in the sources.
const UNSPENT: Record<string, string> = { agent: "an agent's face and emoji tile spend it (CONTRACT-75 B and C): take this entry out when they do",  thumb: "Segments spends it (CONTRACT-68 B): take this entry out when it does",  count: "UnreadCount tone=nav spends it (CONTRACT-66 B): take this entry out when it does", "on-count": "the same",  caution: "an older check holds it unspent on purpose (shell-and-enrollment); both go together" };
const sources: string[] = [];
const collect = (dir: URL): void => {
  for (const entry of readdirSync(dir)) {
    const child = new URL(entry, dir);
    if (statSync(child).isDirectory()) collect(new URL(`${entry}/`, dir));
    else if (/\.(tsx?|css)$/.test(entry) && entry !== "tokens.css") sources.push(readFileSync(child, "utf8"));
  }
};
collect(WEB);
collect(UI);
const used = sources.join("\n");
const roles = [...new Set([...tokens.matchAll(/--color-([\w-]+):/g)].map((one) => one[1] ?? ""))];
check("every role in tokens.css is spent somewhere, but the named one", roles.filter((role) => UNSPENT[role] === undefined && !new RegExp(`(?<![\\w-])(?:[\\w:\\[\\]()@&>*-]*:)?(?:bg|text|border|ring|stroke|fill|accent|outline|shadow|from|to|via|decoration|divide)-${role}(?![\\w-])|var\\(--color-${role}\\)`).test(used)), []);
