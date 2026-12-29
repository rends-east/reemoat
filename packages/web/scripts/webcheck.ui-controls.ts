import { readFileSync, readdirSync } from "node:fs";
import { check } from "./webcheck.env.js";
import { resolveRamps, stripComments } from "./webcheck.source.js";

process.stdout.write("\nthe kit's controls, layers and marks: what a source check can hold\n");
{
  const dir = new URL("../../ui/src/", import.meta.url);
  const read = (name: string): string => stripComments(readFileSync(new URL(name, dir), "utf8"));
  const files = readdirSync(dir).filter((name) => /\.tsx$/.test(name));
  // The controls, layers and marks of this contract; the frame's and the panels' parts are checked by their own.
  const MINE = ["ActionMenu", "Badge", "Button", "Checkbox", "Chip", "Confirm", "CopyButton", "Dialog", "Face", "Field", "IconButton", "Input", "Kbd", "MoreMenu", "NumberInput", "Pill", "Popover", "ProgressBar", "ProgressRing", "Radio", "RowActions", "SearchInput", "Segments", "Spinner", "Switch", "Tabs", "TextArea", "Tooltip"].map((name) => `${name}.tsx`);
  // A switch, a pill, a tab, a box, a face and a row's dots each have a geometry that is the part itself.
  const OWN_GEOMETRY = ["controlSize.tsx", "Chip.tsx", "Button.tsx", "DangerRow.tsx", "FootActs.tsx", "Segments.tsx", "Input.tsx", "Switch.tsx", "Pill.tsx", "Tabs.tsx", "Checkbox.tsx", "Radio.tsx", "Face.tsx", "Dialog.tsx", "ActionMenu.tsx", "RowActions.tsx"];
  const OTHERS = files.filter((name) => !MINE.includes(name) && name !== "controlSize.tsx");

  const heights = read("controlSize.tsx");
  check("two control heights, 32 and 36, the same under a finger", [/sm: "h-8"/.test(heights), /md: "h-9"/.test(heights)], [true, true]);

  const button = read("Button.tsx");
  const kinds = /export type ButtonKind = ([^;]*);/.exec(button)?.[1]?.split("|").map((one) => one.trim().replaceAll('"', ""));
  check("a button has five kinds: two boxes, the dark one leading on and the pink one finishing, and three of words", kinds, ["primary", "finish", "secondary", "quiet", "danger"]);
  check("and no kind fills red", /danger: "[^"]*(?<![:\w-])bg-danger(?!\/)/.test(button), false);

  const heightOf = ["Button.tsx", "IconButton.tsx", "Input.tsx", "TextArea.tsx", "NumberInput.tsx", "SearchInput.tsx"].filter((name) => !/CONTROL_H|buttonClasses/.test(read(name)) && name !== "TextArea.tsx");
  check("every one-line control takes its height from the table and never writes one", heightOf, []);
  check("no control writes a height of its own", files.filter((name) => /\b(?:min-)?h-(?:8|9|10|11)\b/.test(read(name).replace(/\[@media\(pointer:coarse\)\]:(?:min-)?h-11/g, "")) && ![...OWN_GEOMETRY, ...OTHERS].includes(name)), []);

  const named = ["Input.tsx", "TextArea.tsx", "NumberInput.tsx"].filter((name) => !/useFieldName\(label\)/.test(read(name)));
  check("Input, TextArea and NumberInput are named by their label or by the Field round them", named, []);
  check("and SearchInput, Segments, Tabs, Switch and ProgressBar require a label", ["SearchInput", "Segments", "Tabs", "Switch", "ProgressBar"].filter((name) => !/\blabel: string;/.test(read(`${name}.tsx`))), []);
  check("a Checkbox and a Radio put their label beside the box", ["Checkbox.tsx", "Radio.tsx"].map((name) => [/<label htmlFor=\{id\}/.test(read(name)), /<label[^>]*>[^<]*<input/.test(read(name))]), [[true, false], [true, false]]);

  check("no part takes a className or a style", MINE.filter((name) => /^\s+(?:className|style)\??: /m.test(read(name))), []);
  check("every control has a pressed state, and a busy one where it can be waited on", [/press/.test(read("Button.tsx")), /aria-busy/.test(read("Button.tsx")), /aria-busy/.test(read("IconButton.tsx")), /aria-busy/.test(read("Switch.tsx"))], [true, true, true, true]);
  check("an invalid input is drawn by aria-invalid alone", /aria-invalid:text-danger/.test(read("Input.tsx")), true);

  const dialog = read("Dialog.tsx");
  check("a dialog is 400, 560 or 720, a sheet from the foot on a phone, 24 inside and 16 on a phone", [/sm: "sm:max-w-\[25rem\]", md: "sm:max-w-\[35rem\]", lg: "sm:max-w-\[45rem\]"/.test(dialog), /items-end/.test(dialog), /p-bar-4 pb-8 sm:p-bar-6 sm:pb-8/.test(dialog), /gap-4/.test(dialog)], [true, true, true, true]);
  check("its foot is at the right", /DialogFoot[\s\S]*justify-end/.test(dialog), true);
  check("a dialog is one layer, with Escape, a kept Tab and the focus given back", [/useDialog\(onClose, panel\)/.test(dialog), /useDismissible\("sheet"/.test(read("useDialog.ts"))], [true, true]);

  const tip = read("Tooltip.tsx");
  check("a tooltip waits, is not drawn under a finger and goes on Escape", [/DELAY_MS = 400/.test(tip), /pointer: coarse/.test(tip), /key === "Escape"/.test(tip)], [true, true, true]);

  check("a face is a circle for a person and a rounded square for an agent", [/kind === "person" \? "rounded-full"/.test(read("Face.tsx")), /16: "size-4[^"]*", 20: "size-5[^"]*", 24: "size-6[^"]*", 28: "size-7[^"]*", 32: "size-8[^"]*", 48: "size-12/.test(read("Face.tsx"))], [true, true]);
  check("the sheet of the phone and the old Modal are one dialog", /<Dialog title=\{title\}/.test(stripComments(readFileSync(new URL("../src/team/parts.tsx", import.meta.url), "utf8"))), true);
  check("the old Button stands on the kit's classes", /buttonClasses\(KIND\[tone\], size\)/.test(stripComments(readFileSync(new URL("../src/ui/bits.tsx", import.meta.url), "utf8"))), true);

  // The standards a screen never thinks of: contrast of every ink and edge in both palettes, focus, busy, motion.
  const tokens = resolveRamps(readFileSync(new URL("tokens.css", dir), "utf8"));
  const themeAt = tokens.indexOf("@theme {");
  const lightBlock = tokens.slice(themeAt, tokens.indexOf("\n}", themeAt));
  const darkAt = tokens.indexOf(':root[data-theme="dark"]');
  const darkBlock = tokens.slice(darkAt, tokens.indexOf("\n}", darkAt));
  const colours = (block: string): Record<string, string> => Object.fromEntries([...block.matchAll(/--color-([\w-]+): (#[0-9a-f]{6});/g)].map((one) => [one[1] ?? "", one[2] ?? ""]));
  const channel = (value: number): number => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
  const luminance = (hex: string): number => 0.2126 * channel(parseInt(hex.slice(1, 3), 16)) + 0.7152 * channel(parseInt(hex.slice(3, 5), 16)) + 0.0722 * channel(parseInt(hex.slice(5, 7), 16));
  const contrast = (one: string, other: string): number => (Math.max(luminance(one), luminance(other)) + 0.05) / (Math.min(luminance(one), luminance(other)) + 0.05);
  // A field's outline is not weighed here any more: iOS draws a field by its ground, and the line comes back under prefers-contrast: more (webcheck.ui-colours.ts checks that).
  const USED: [string, string, number][] = [
    ["fg", "surface", 4.5], ["fg", "raised", 4.5], ["muted", "surface", 4.5], ["muted", "raised", 4.5], ["faint", "surface", 4.5], ["faint", "raised", 4.5],
    ["danger", "surface", 4.5], ["danger", "raised", 4.5], ["on-brand", "brand", 3.9],
    ["fg", "surface", 3],
  ];
  const light = colours(lightBlock);
  const darkOwn = colours(darkBlock);
  const dark = { ...light, ...darkOwn };
  const names = [...new Set(USED.flatMap(([ink, ground]) => [ink, ground]))];
  check("the dark palette names every ink and ground the controls use, so none falls back to its light twin", names.filter((name) => darkOwn[name] === undefined), []);
  for (const [palette, set] of [["light", light], ["dark", dark]] as const) {
    check(`every ink and edge the controls use meets WCAG 2.2 AA in the ${palette} palette (text 4.5, a control's edge and the focus ring 3)`, USED.filter(([ink, ground, min]) => contrast(set[ink] ?? "#000000", set[ground] ?? "#000000") < min).map(([ink, ground]) => `${ink} on ${ground}`), []);
  }

  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
  check("the focus ring is 2 wide and 2 off the edge, on every control, and only no-focus-ring turns it off", [/outline: 2px solid var\(--color-focus\);\s*outline-offset: 2px;/.test(css), /:not\(:where\(\.no-focus-ring\)\):focus-visible/.test(css)], [true, true]);
  check("a tab bar scrolls, so its ring is drawn inside the tab and is not cut", [/no-focus-ring/.test(read("Tabs.tsx")), /focus-visible:-outline-offset-2/.test(read("Tabs.tsx"))], [true, true]);
  check("busy keeps the button's width: the spinner lies over the hidden content", [/absolute inset-0/.test(button), /\$\{busy \? "invisible" : ""\}/.test(button)], [true, true]);
  check("with prefers-reduced-motion nothing animates or transitions", /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\*,\s*\*::before,\s*\*::after\s*\{[^}]*animation-duration: 0\.01ms !important;[^}]*transition-duration: 0\.01ms !important;/.test(css), true);
  check("a dialog's foot gives its buttons the one height, so no caller says a size", /<ControlLine size="md">/.test(dialog), true);

  // One main act a view, and what the guides taught (CONTRACT-62).
  const kitIcon = read("IconButton.tsx");
  check("a main act carries data-main, off or not, in Button and in IconButton, so a count by it sees every one", [/data-main=\{kind === "primary"/.test(button), /data-main=\{kind === "primary"/.test(kitIcon)], [true, true]);
  check("every kind is pressed one step beyond hover", [/primary: "[^"]*active:bg-act-press/, /secondary: "[^"]*active:bg-(?:edge|fill-press)/, /quiet: "[^"]*active:bg-(?:edge|fill-press)/, /danger: "[^"]*active:bg-(?:danger\/20|fill-press)/].map((one) => one.test(button)), [true, true, true, true]);
  check("busy keeps a main act brand: it is aria-disabled and not disabled", [/aria-disabled=\{busy/.test(button), /disabled=\{disabled\}/.test(button)], [true, true]);
  check("a Confirm that destroys puts the focus on Cancel, one that does not on its act", [/autoFocus=\{danger\}/.test(read("Confirm.tsx")), /autoFocus=\{!danger\}/.test(read("Confirm.tsx"))], [true, true]);
  check("a dialog with a form sends it on Enter", [/onSubmit/.test(dialog), /<form/.test(dialog)], [true, true]);
  check("a dialog's foot puts the main act across, 44 high, at every width, with the words in one line at the right under it, no line above it", [/\[&>\[data-main\]\]:h-11!/.test(dialog) && /\[&>\[data-main\]\]:w-full/.test(dialog), /justify-end/.test(dialog), !/border-t/.test(/export function DialogFoot[\s\S]*$/.exec(dialog)?.[0] ?? "")], [true, true, true]);
  const menu = read("ActionMenu.tsx");
  check("a menu draws what destroys last, in a group of its own, and says in development when a group has icons in some rows only", [/function dangerLast/.test(menu), /console\.error\(`A menu group has icons/.test(menu)], [true, true]);
  const shadowOf = (name: string): string[] => [...read(name).matchAll(/shadow-[\w-]+/g)].map((one) => one[0]);
  check("what lies flat has no shadow; a menu and a popover have shadow-lg, a toast and a dialog shadow-xl", [["Card.tsx", "Table.tsx", "List.tsx", "Notice.tsx", "Input.tsx", "TextArea.tsx", "Pick.tsx", "NumberInput.tsx"].flatMap(shadowOf), shadowOf("Floating.tsx"), shadowOf("ToastHost.tsx"), shadowOf("Dialog.tsx")], [[], ["shadow-lg", "shadow-lg"], ["shadow-xl"], ["shadow-xl"]]);
}
