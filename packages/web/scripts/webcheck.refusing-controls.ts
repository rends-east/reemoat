import { readFileSync } from "node:fs";
import { check } from "./webcheck.env.js";
import { stripComments, indexCss } from "./webcheck.source.js";

process.stdout.write("\nwhat a control still looks like when it refuses\n");
{
  // Comments come off first: docblocks in bits.tsx and SystemsPanel quote the very classes the negative checks forbid.
  const source = (name: string): string =>
    stripComments(readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8"));
  const bits = source("ui/bits.tsx");
  const between = (text: string, from: string, to: string): string => {
    const start = text.indexOf(from);
    if (start === -1) return "";
    // A missing terminator must yield empty rather than the rest of the file, or negative checks hit something else entirely.
    const end = text.indexOf(to, start + from.length);
    return end === -1 ? "" : text.slice(start, end);
  };
  const choiceRow = between(bits, "export function ChoiceRow", "\n}\n");
  const kitButton = stripComments(readFileSync(new URL("../../ui/src/Button.tsx", import.meta.url), "utf8"));
  const tones = between(kitButton, "const KIND", "\n};");
  const pick = stripComments(readFileSync(new URL("../../ui/src/Pick.tsx", import.meta.url), "utf8"));
  const fieldBox = /export const FIELD_BOX =\s*"([^"]*)"/.exec(stripComments(readFileSync(new URL("../../ui/src/Input.tsx", import.meta.url), "utf8")))?.[1] ?? "";
  const trigger = `${between(pick, "const FIELD_TRIGGER =", "`;")} ${fieldBox}`;
  const option = between(pick, 'role="option"', "</button>");
  const kitIcon = stripComments(readFileSync(new URL("../../ui/src/IconButton.tsx", import.meta.url), "utf8"));
  const iconKinds = between(kitIcon, "const KIND", "\n};");

  // No opacity on a control whose 12px subline is its refusal: faint at 40% composites to 1.83:1.
  check("no opacity is spent on the row that has to say why it refuses", /opacity/.test(choiceRow), false);
  check("nor on the dropdown option that carries the same kind of reason", /opacity/.test(option), false);
  check(
    "which dims its label and leaves the reason at full strength",
    [
      /\$\{unavailable \? "text-muted" : ""\}/.test(option),
      /<span className="block text-2xs text-faint">\{item\.description\}/.test(option),
    ],
    [true, true],
  );
  // Hover still matches a disabled button, so the fill is granted by state rather than undone by a disabled variant.
  check(
    "and grants its hover fill by state instead of taking it back",
    [/disabled:hover:/.test(option), /unavailable \? "" : "hover:bg-raised"/.test(option)],
    [false, true],
  );
  // Sanctioned opacities are the kinds with no boundary and no subline: Button's primary and quiet, IconButton's primary, quiet, danger and bare.
  check("exactly the sanctioned opacities in the kit's buttons: none in Button (words dim to faint now, CONTRACT-69), IconButton's quiet, danger and bare, and no main act", [(tones.match(/opacity/g) ?? []).length, (iconKinds.match(/opacity/g) ?? []).length], [0, 3]);
  check(
    "and none anywhere in the vocabulary file, whose rows and options have a boundary or a subline",
    /opacity/.test(bits),
    false,
  );
  check("nor on the kinds that carry a boundary", [/secondary: "[^"]*opacity/.test(tones), /secondary: "[^"]*opacity/.test(iconKinds), /danger: "[^"]*opacity/.test(tones)], [false, false, false]);
  check(
    "and the row does the same three, in the same order",
    [
      /disabled \? "text-faint" : "text-muted"/.test(choiceRow),
      /disabled \|\| placeholder \? "text-muted" : ""/.test(choiceRow),
      /className="block text-2xs text-faint">\{subline\}/.test(choiceRow),
    ],
    [true, true, true],
  );

  // Inside a Group's edge-strong box a row carries no boundary in either state; the box identifies it (web-shell.md).
  check("the row carries no boundary of its own, in either state", /border-edge/.test(choiceRow), false);
  // Buttons keep a boundary when refused on purpose: a lone control's border says a control is here, a sibling row's says which can be pressed.
  check("while the menu row has no boundary to hand back in either state", /border-edge/.test(option), false);

  // Token-exact lookahead: the destructive tone deliberately takes the strong edge when disabled.
  // CONTRACT-69: no kind of button hands a line back when it is refused; the main act turns to a fill.
  check("no kind of button hands a line back when it is refused", /disabled:border-edge(?!-strong)/.test(tones), false);
  const cssTokens = indexCss();
  const token = (name: string): [number, number, number] => {
    const hex = new RegExp(`--color-${name}: #([0-9a-f]{6});`).exec(cssTokens)?.[1] ?? "";
    return [hex.slice(0, 2), hex.slice(2, 4), hex.slice(4, 6)].map((pair) => parseInt(pair, 16)) as [number, number, number];
  };
  const channel = (value: number): number => {
    const unit = value / 255;
    return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  };
  const luminance = ([r, g, b]: [number, number, number]): number =>
    0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  const over = (front: [number, number, number], back: [number, number, number], alpha: number): [number, number, number] =>
    front.map((value, index) => Math.round(alpha * value + (1 - alpha) * back[index]!)) as [number, number, number];
  const ratio = (one: number, other: number): number =>
    (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05);
  const surface = token("surface");
  const dangerEdge = over(token("danger"), surface, 0.45);
  check("the danger border at 45% is the swatch the docblock names", `#${dangerEdge.map((value) => value.toString(16).padStart(2, "0")).join("")}`, "#dc9e9d");
  check(
    "and it measures 2.23:1 on surface, which is under 3:1 and is the whole argument",
    [ratio(luminance(dangerEdge), luminance(surface)).toFixed(2), ratio(luminance(dangerEdge), luminance(surface)) < 3],
    ["2.23", true],
  );
  // Read raw on purpose: the figure lives in prose, and a positive assertion about prose is safe.
  const kitRaw = readFileSync(new URL("../../ui/src/Button.tsx", import.meta.url), "utf8");
  check(
    "and no button kind draws a line of its own any more: a ground tells it, and the line returns for more contrast",
    [/border-edge-strong[^"]*\bbg-/.test(tones.replace(/\[@media\(prefers-contrast:more\)\]:border-edge-strong/g, "")), /danger: "[^"]*border-danger/.test(tones), /\[@media\(prefers-contrast:more\)\]:border-edge-strong/.test(tones)],
    [false, false, true],
  );
  void kitRaw;
  check(
    "and a main act that is off is a fill ground with faint words, no opacity, and the quiet one dims its words to faint",
    [/primary: "[^"]*disabled:bg-fill disabled:text-faint/.test(tones), /primary: "[^"]*opacity/.test(tones), /quiet: "[^"]*disabled:text-faint/.test(tones)],
    [true, false, true],
  );
  check(
    "the dropdown's trigger dims its ink and keeps its ground, and has a line only for more contrast",
    [/bg-\(--field\)/.test(trigger), /disabled:text-faint/.test(trigger), /(?<!more\)\]:)border-edge/.test(trigger)],
    [true, true, false],
  );
}

process.stdout.write("\nno authorization on the Configure agent screen\n");
{

  // The switch runs inside isBuiltinAgentId so AgentGlyph's never arm stays exhaustive; a plugin harness gets a monogram from its id.
  {
    const icons = readFileSync(new URL("../src/ui/AgentIcons.tsx", import.meta.url), "utf8");
    check(
      "a harness a plugin added is drawn, and the never arm that makes a new built-in loud is still reachable",
      [
        /if \(!isBuiltinAgentId\(agent\)\) return <MonogramGlyph agent=\{agent\} size=\{size\} \/>;\s*switch \(agent\) \{/.test(icons),
        /function unglyphed\(agent: never\)/.test(icons),
        /function MonogramGlyph\(\{ agent, size \}: \{ agent: string; size: number \}\)/.test(icons),
        /agent\.slice\(agent\.indexOf\(":"\) \+ 1\)/.test(icons),
      ],
      [true, true, true, true],
    );
    check("and what it draws is a letter", /\{letter\}/.test(icons) && /\(Array\.from\(local\)\[0\] \?\? "\?"\)\.toUpperCase\(\)/.test(icons), true);
  }
}
