import { readFileSync } from "node:fs";
import { check } from "./webcheck.env.js";
import { stripComments } from "./webcheck.source.js";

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
  const tones = between(bits, "const BUTTON_TONE", "\n};");
  const trigger = between(bits, "const FIELD_TRIGGER =", "`;");
  const option = between(bits, 'role="option"', "</button>");
  const iconButton = between(bits, "export function IconButton", "\n}\n");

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
  // Three sanctioned opacities (the primary and ghost tones, IconButton), none with a boundary or subline; a fourth is the defect, not the count.
  check("exactly three sanctioned opacities in the whole vocabulary file", (bits.match(/opacity/g) ?? []).length, 3);
  check(
    "and all three are on controls with no boundary to lose and no subline to composite",
    /opacity/.test(bits.replace(tones, "").replace(iconButton, "")),
    false,
  );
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
  check("neither outlined tone hands its boundary back when it is refused", /disabled:border-edge(?!-strong)/.test(tones), false);
  const cssTokens = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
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
  check("the danger border at 45% is the swatch the docblock names", `#${dangerEdge.map((value) => value.toString(16).padStart(2, "0")).join("")}`, "#c5a5a0");
  check(
    "and it measures 2.27:1 on surface, which is under 3:1 and is the whole argument",
    [ratio(luminance(dangerEdge), luminance(surface)).toFixed(2), ratio(luminance(dangerEdge), luminance(surface)) < 3],
    ["2.27", true],
  );
  // Read raw on purpose: the figure lives in prose, and a positive assertion about prose is safe.
  const bitsRaw = readFileSync(new URL("../src/ui/bits.tsx", import.meta.url), "utf8");
  check(
    "and BUTTON_TONE's own docblock quotes it rather than remembering it",
    bitsRaw.slice(bitsRaw.indexOf("border-danger/45"), bitsRaw.indexOf("const BUTTON_TONE")).includes("2.27:1"),
    true,
  );
  check(
    "and the two tones that keep the opacity are the two with no boundary to lose",
    [/primary: "[^"]*disabled:opacity-40/.test(tones), /ghost: "[^"]*disabled:opacity-40/.test(tones)],
    [true, true],
  );
  check(
    "the dropdown's trigger dims its ink and keeps its box",
    [/border border-edge-strong/.test(trigger), /disabled:text-faint/.test(trigger), /disabled:border-edge(?!-strong)/.test(trigger)],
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
