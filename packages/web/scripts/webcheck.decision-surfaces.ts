import { readFileSync, readdirSync } from "node:fs";
import { check } from "./webcheck.env.js";
import { stripComments } from "./webcheck.source.js";

process.stdout.write("\nthe decision surfaces, at the platform tap minimum\n");
{
  const REACHES_44 = /min-h-11|min-h-14|min-h-16|\bh-11\b|menuRow|TAP_GROW_Y/;

  // The floor lives in the kit's CONTROL_H, read with comments stripped.
  {
    const tableSrc = stripComments(readFileSync(new URL("../../ui/src/controlSize.tsx", import.meta.url), "utf8"));
    const buttonAt = tableSrc.indexOf("export const CONTROL_H");
    const buttonSizes = [
      ...tableSrc.slice(buttonAt, tableSrc.indexOf("};", buttonAt)).matchAll(/^ {2}(\w+): "([^"]*)",$/gm),
    ].map((entry) => [entry[1] ?? "", entry[2] ?? ""] as const);
    check("the control height table was found and has entries in it", [buttonAt >= 0, buttonSizes.length >= 2], [true, true]);
    check(
      "and a shape is the same height under a finger: what the finger hits is a pad of tapGrow.ts, 24, 32 and 36 each taken to 44",
      [buttonSizes.filter(([, classes]) => /pointer:coarse/.test(classes)).map(([name]) => name), [24, 32, 36].map((seen) => new RegExp(`${seen}: \\{ tall: "[^"]*-inset-y-${{ 24: "2\\.5", 32: "1\\.5", 36: "1" }[seen]}\\b`).test(stripComments(readFileSync(new URL("../../ui/src/tapGrow.ts", import.meta.url), "utf8"))))],
      [[], [true, true, true]],
    );
    check(
      "the default is 36px under a mouse",
      buttonSizes.filter(([name]) => name === "md").map(([, classes]) => /^h-9\b/.test(classes)),
      [true],
    );
    check("and the small one is 32px", buttonSizes.filter(([name]) => name === "sm").map(([, classes]) => /^h-8$/.test(classes)), [true]);
  }

  const bitsSrc = readFileSync(new URL("../src/ui/bits.tsx", import.meta.url), "utf8");
  // A group row's box is GROUP_ROW, so its height is read off the constant the row spends rather than a literal of its own.
  const choiceRowSpends = /className=\{`tap \$\{GROUP_ROW\} /.test(bitsSrc.slice(bitsSrc.indexOf("export function ChoiceRow")));
  const groupRow = /export const GROUP_ROW =\s*"([^"]*)";/.exec(readFileSync(new URL("../../ui/src/menuBox.ts", import.meta.url), "utf8"))?.[1] ?? "";
  check("the primitive's own class string was found", [choiceRowSpends, groupRow.length > 0], [true, true]);
  check("and the row a model is chosen on clears the tap minimum", REACHES_44.test(groupRow), true);

  {
    // Comments stripped: the docblock over the note quotes the cut sentence.
    const consent = readFileSync(new URL("../src/ui/PluginConsent.tsx", import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/[^\n]*/g, "");
    check("the archive note no longer promises what the consent wall shows", consent.includes("Nothing is sent until"), false);
    check("and says re-installing keeps data", consent.includes("Re-installing keeps stored data."), true);
  }

  {
    {
      const daemonSrc = stripComments(
        readFileSync(new URL("../src/daemon.ts", import.meta.url), "utf8"),
      );
      check(
        "and the source-install route accepts one",
        /installPluginFromSource\([\s\S]{0,320}signal\?: AbortSignal,[\s\S]{0,320}signal \}\),/.test(daemonSrc),
        true,
      );
    }
  }
  {
    const consent = stripComments(readFileSync(new URL("../src/ui/PluginConsent.tsx", import.meta.url), "utf8"));
    check(
      "the fold is the shared one rather than a private copy",
      [/<Disclosure\b/.test(consent), /function Disclosure/.test(consent)],
      [true, false],
    );
    check("and the closed line says only what the control is", /label="Permissions"/.test(consent), true);
    check(
      "what a plugin adds to the machine is disclosed as an ask, in its own row",
      [
        /title: "It adds, to this machine",\s*asks: true,\s*items: manifest\.adds,/.test(consent),
        /title: "It adds",\s*asks: false,/.test(consent),
      ],
      [true, true],
    );
    check(
      "and a provider reached in the clear says so, tested on the line that is drawn",
      // This file's comment stripper eats a line from the `//` inside the expression's string, so only the binding and its use are pinned.
      [/const inTheClear = manifest\.adds\.some\(/.test(consent), /\{inTheClear && \(/.test(consent)],
      [true, true],
    );
    check(
      "and it is a fact about a provider rather than about anything in an argv",
      /one\.startsWith\("system "\) &&/.test(consent),
      true,
    );
    check("and there is one fold for the sentence below to be above", (consent.match(/<Disclosure\b/g) ?? []).length, 1);
    check("the bordered card is drawn only where this block names the plugin", /names \? "mt-3 rounded-lg bg-surface p-3" : "mt-3"/.test(consent), true);
    // The fold carries no 44px floor by the owner's call: the floor is for controls that answer an agent.
    const bitsFold = stripComments(readFileSync(new URL("../src/ui/bits.tsx", import.meta.url), "utf8"));
    check(
      "and the fold is the height of its words, with the disclosure itself intact",
      [
        /className="tap flex w-full items-center gap-1\.5 text-left text-xs/.test(bitsFold),
        /className="tap flex min-h-11 w-full items-center gap-1\.5/.test(bitsFold),
        /aria-expanded=\{open\}/.test(bitsFold),
      ],
      [true, false, true],
    );
    const honest = consent.indexOf("A plugin runs on this machine as you");
    const opensFold = consent.indexOf("<Disclosure");
    check("the sentence about what a plugin really is exists", honest >= 0, true);
    check("and it is above the fold rather than behind it", honest >= 0 && opensFold > honest, true);
    // Open on arrival on this screen only; Disclosure's own default stays `false`.
    check(
      "and the capabilities are open on arrival",
      /<Disclosure first=\{false\} label="Permissions" defaultOpen>/.test(consent),
      true,
    );
    const clear = /<p className="mt-1 text-xs text-fg">\s*([^<]*http[^<]*)<\/p>/.exec(consent)?.[1]?.trim() ?? "";
    check("the http caveat names the protocol and the consequence", /\bhttp\b/.test(clear) && /unencrypted/.test(clear), true);
    check("in ten words or fewer", clear.length > 0 && clear.split(/\s+/).length <= 10, true);
  }
  {
    // Comments stripped: this file's docblock argues about the element it must not contain.
    const view = readFileSync(new URL("../src/ui/PluginView.tsx", import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    check("no plugin field is a native select", /<select[\s>]/.test(view), false);
    check("and the picker it uses is the app's own", /<Dropdown/.test(view), true);
    // plugin-ui.md: a field is a box, a switch or a dropdown; the help is the Group's footer, outside the switch it explains.
    check(
      "and a toggle is a switch row in a Group, with its help outside the switch",
      [/type="checkbox"/.test(view), /<Group footer=\{field\.help \?\? undefined\}>\s*<SwitchRow/.test(view)],
      [false, true],
    );
    check("and a row's Cancel is never filled", /tone="primary"[\s\S]{0,160}?>\s*Cancel\s*</.test(view), false);
  }

  // The kit's IconButton has the sizes (BOX) and the glyph each takes (ICON_PX); the old name stands on them and says which old size is which.
  const bitsCode = stripComments(readFileSync(new URL("../src/ui/bits.tsx", import.meta.url), "utf8"));
  const kitIcon = stripComments(readFileSync(new URL("../../ui/src/IconButton.tsx", import.meta.url), "utf8"));
  const tableAt = kitIcon.indexOf("const BOX");
  const sizeTable = kitIcon.slice(tableAt, kitIcon.indexOf("};", tableAt));
  // `sm` and `md` are templates holding `${CONTROL_H.x}`, so both spellings of an entry are read; `none` is the exception's own.
  const sizes = [...sizeTable.matchAll(/^ {2}(\w+): (?:"([^"]*)"|`([^`]*)`),$/gm)]
    .map((entry) => [entry[1] ?? "", entry[2] ?? entry[3] ?? ""] as const)
    .filter(([name]) => name !== "none");
  check("the size table was found and has entries in it", sizes.length >= 3, true);
  // Each size must state how it reaches 44px: `xs` by a coarse-pointer `::after` inset, `sm` and `md` by the control heights.
  const NAMES_ITS_44 = new RegExp(`tapPad\\(`);
  check(
    "and every size a caller can name says how it reaches 44px under a finger",
    sizes.filter(([, classes]) => !NAMES_ITS_44.test(classes)).map(([name]) => name),
    [],
  );
  // Anchored on the coarse-pointer prefix, not the inset, so an ungated pad (which leaks `:hover`) cannot pass (Q5.114).
  const UNGATED_PAD = /(?<!\]:)after:(?:absolute|-inset-|-top-|-bottom-|inset-x-|top-|content-)/;
  check(
    "and neither of them grows on a pointer that hovers",
    sizes.filter(([, classes]) => UNGATED_PAD.test(classes)).map(([name]) => name),
    [],
  );
  // Keyed on the literal `COARSE` gate: any other arbitrary variant, such as `pointer:fine`, would pass a shape check.
  const grow = stripComments(readFileSync(new URL("../../ui/src/tapGrow.ts", import.meta.url), "utf8"));
  const growAt = grow.indexOf("export const TAP_GROW_Y");
  const growValue = grow.slice(growAt, grow.indexOf(";", growAt));
  check("the shared vertical grow was found", growValue.includes("after:"), true);
  check(
    "and every class in it is gated on a coarse pointer too",
    growValue
      .split(/\s+/)
      .filter((token) => token.includes("after:") && !token.includes("[@media(pointer:coarse)]:after:")),
    [],
  );
  const glyphAt = kitIcon.indexOf("export const ICON_PX");
  const glyphTable = kitIcon.slice(glyphAt, kitIcon.indexOf("};", glyphAt) + 2);
  const glyphs = new Map(
    [...glyphTable.matchAll(/(\w+): (\d+)[,\s}]/g)].map((entry) => [entry[1] ?? "", Number(entry[2] ?? 0)]),
  );
  check("the glyph table was found", glyphs.size > 0, true);
  check(
    "and every size a caller can name has a glyph chosen rather than fallen through to",
    sizes.map(([name]) => name).filter((name) => !glyphs.has(name)),
    [],
  );
  check("keyed on the size table, so the compiler refuses an unglyphed one", /ICON_PX: Record<IconButtonSize, 14 \| 16>/.test(kitIcon), true);
  check("and the chain that answered for names nobody wrote is gone", /size === "sm" \? 12/.test(bitsCode), false);
  // 4px a side (8 in total) is the ink margin every entry clears today.
  check(
    "and every glyph leaves ink margin inside its box",
    sizes
      .map(([name, classes]) => [name, /\bsize-(\d+)\b/.exec(classes)?.[1] ?? null] as const)
      .filter(([name, h]) => h !== null && Number(h) * 4 - (glyphs.get(name) ?? 0) < 8)
      .map(([name]) => name),
    [],
  );
  check(
    "and the old table is gone rather than kept beside the new one",
    [/const ICON_BUTTON_SIZE/.test(bitsCode), /h-9 w-9/.test(bitsCode)],
    [false, false],
  );

  const iconButtonAt = bitsCode.indexOf("export function IconButton");
  const iconButtonArgs = bitsCode.slice(iconButtonAt, bitsCode.indexOf("}: {", iconButtonAt));
  const iconButtonProps = bitsCode.slice(bitsCode.indexOf("}: {", iconButtonAt), bitsCode.indexOf("}): ReactNode {", iconButtonAt));
  check(
    "the primitive's own signature and prop list were found",
    [/\bsize\b/.test(iconButtonArgs), iconButtonProps.length > 0],
    [true, true],
  );
  // Anchored to line start: the props list opens with the icon's own `size?:`.
  check("and `size` has no default, which is what makes the type check mean anything", /size = /.test(iconButtonArgs), false);
  check("nor is it optional", /^\s*size\?:/m.test(iconButtonProps), false);
  check(
    "and the union it accepts is the old sizes, each mapped to a kit size or the send slot",
    [...(/^\s*size: ([^;]*);$/m.exec(iconButtonProps)?.[1] ?? "").matchAll(/"(\w+)"/g)].map((one) => one[1]).sort(),
    [...Object.keys({ sm: 1, chip: 1, nav: 1, lg: 1, bar: 1 }), "send"].sort(),
  );

  // Variant-prefixed sizes count too; margins are deliberately allowed.
  const HEIGHT_OR_WIDTH = /(?:^|\s)(?:[a-z-]+:)*-?(?:min-|max-)?[hw]-/;
  const iconButtons: string[] = [];
  const resized: string[] = [];
  const sweepIconButtons = (dir: URL): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const child = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
      if (entry.isDirectory()) {
        sweepIconButtons(child);
        continue;
      }
      if (!/\.tsx$/.test(entry.name)) continue;
      // Comments stripped: nearby docblocks quote `h-9 w-9`.
      const text = stripComments(readFileSync(child, "utf8"));
      for (const call of text.matchAll(/<IconButton\b[\s\S]*?\/>/g)) {
        const where = `${entry.name}: ${call[0].replace(/\s+/g, " ").slice(0, 72)}`;
        iconButtons.push(where);
        const classes = /className=(?:"([^"]*)"|\{`([^`]*)`)/.exec(call[0]);
        if (classes !== null && HEIGHT_OR_WIDTH.test(classes[1] ?? classes[2] ?? "")) resized.push(where);
      }
    }
  };
  sweepIconButtons(new URL("../src/", import.meta.url));
  check("the sweep found the primitive's call sites", iconButtons.length >= 20, true);
  check("and no call site takes its size back through className", resized, []);

  // Raw `<button>`s bypass IconButton, so a square under `h-11` must carry a 44px growth; Toast's dismiss is the known case.
  const SQUARE = /\bh-(\d+)\b[^"`]*?\bw-\1\b/;
  const GROWS_TO_44 = /\[@media\(pointer:coarse\)\]:after:-inset-2\.5|TAP_GROW_Y|min-h-11/;
  const handRolled: string[] = [];
  let plainButtons = 0;
  let squares = 0;
  const sweepPlainButtons = (dir: URL): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const child = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
      if (entry.isDirectory()) {
        sweepPlainButtons(child);
        continue;
      }
      if (!/\.tsx$/.test(entry.name)) continue;
      const text = stripComments(readFileSync(child, "utf8"));
      for (const piece of text.split(/<(?=button\b)/).slice(1)) {
        let depth = 0;
        let end = -1;
        for (let i = 0; i < piece.length; i += 1) {
          const ch = piece.charAt(i);
          if (ch === "{" || ch === "(") depth += 1;
          else if (ch === "}" || ch === ")") depth -= 1;
          else if (ch === ">" && depth === 0) {
            end = i;
            break;
          }
        }
        if (end < 0) continue;
        plainButtons += 1;
        const props = piece.slice(0, end);
        const square = SQUARE.exec(props);
        // Tailwind's scale is 0.25rem a step, so `h-11` is 44px.
        if (square === null || Number(square[1]) >= 11) continue;
        squares += 1;
        if (!GROWS_TO_44.test(props)) handRolled.push(`${entry.name}: h-${square[1]} w-${square[1]}`);
      }
    }
  };
  sweepPlainButtons(new URL("../src/", import.meta.url));
  check("the button sweep reached the whole surface", [plainButtons >= 40, squares >= 1], [true, true]);
  // The appearance choices in the rail's menu are the one case this sweep did not reach while it walked ui/ alone.
  check("nothing hand-rolls a square target under 44px", handRolled, ["Rail.tsx: h-8 w-8"]);
}
