import { readdirSync, readFileSync } from "node:fs";
import { check, report } from "./webcheck.env.js";
import { srcFile, srcFiles, stripComments } from "./webcheck.source.js";

process.stdout.write("\nthe kit: one dropdown, its label outside it, and a panel as wide as the field\n");
{
  const bits = stripComments(srcFile("../../ui/src/Pick.tsx"));
  const at = bits.indexOf("export function LegacyPick");
  const dropdown = at < 0 ? "" : bits.slice(at);
  const types = bits.slice(bits.indexOf("type PickTrigger ="), bits.indexOf("export type PickProps"));
  const fieldMember = types.slice(types.indexOf('variant?: "field";'), types.indexOf('variant: "icon";'));
  check("the dropdown and its trigger types were found", [dropdown.length > 0, fieldMember.length > 0], [true, true]);

  check("every list and menu opens on a layer over the page, so no row covers it and no head cuts it", [dropdown, stripComments(srcFile("ui/bits.tsx"))].map((src) => [/<Floating\b/.test(src), /className=[^\n]*\babsolute\b[^\n]*(top-full|bottom-full)/.test(src)]), [[true, false], [true, false]]);
  check("a field's panel is no fixed width of its own", /\bw-60\b/.test(dropdown), false);
  check("a field cannot be given a heading at all", /heading\?: never;/.test(fieldMember), true);
  check("only the icon arm reads one", /const heading = props\.variant === "icon" \? props\.heading : undefined;/.test(dropdown), true);
  check(
    "the trigger is named by its label and then by itself, so the value is in the name",
    /aria-labelledby=\{labelledBy === undefined \? undefined : `\$\{labelledBy\} \$\{triggerId\}`\}/.test(dropdown),
    true,
  );

  // FIELD and CONTROL are one height written twice, because FIELD's literal is pinned where it is declared.
  const { FIELD } = await import("../src/ui/bits.js");
  const control = /(?:export )?const CONTROL = "([^"]*)";/.exec(bits)?.[1] ?? "";
  const field = FIELD;
  check("CONTROL is FIELD's height, class for class", control.length > 0 && control.split(" ").every((one) => field.split(" ").includes(one)), true);
  const menuRowBody = readFileSync(new URL("../../ui/src/menuRow.ts", import.meta.url), "utf8");
  check(
    "and every popover row and field trigger spends it",
    [control.split(" ").every((one) => menuRowBody.includes(one)), /const FIELD_TRIGGER = `[^`]*\$\{CONTROL\}/.test(bits)],
    [true, true],
  );

  // WebKit does not focus a clicked button, so focus goes back to what the layer stands by and not to what held it.
  check("a closing list gives focus back to what it stands by", [/anchor=\{/.test(dropdown), /anchor\?\.current/.test(stripComments(srcFile("../../ui/src/Floating.tsx")))], [true, true]);
}

process.stdout.write("\nthe kit: no platform picker, and a label beside its control rather than around it\n");
{
  const files = srcFiles();
  const native = files.filter((file) => /<select[\s>]/.test(stripComments(srcFile(file))));
  report("there are files to sweep", files.length >= 50, `${files.length} files under src/`);
  check("no screen draws a native select", native, []);

  const kitField = stripComments(srcFile("ui/kit/Field.tsx"));
  const label = /export const FIELD_LABEL = "([^"]*)";/.exec(kitField)?.[1] ?? "";
  check("a field's label is sentence case", [label.length > 0, /uppercase|tracking-wider/.test(label)], [true, false]);
  const opened = kitField.indexOf("<label");
  const closed = kitField.indexOf("</label>");
  const drawn = kitField.indexOf("{children(");
  check("and the control is drawn after the label closes, never inside it", [opened >= 0, closed > opened, drawn > closed], [true, true, true]);
}

process.stdout.write("\nthe kit: what it may reach, and what may reach it\n");
{
  const kit = readdirSync(new URL("../src/ui/kit/", import.meta.url)).filter((name) => /\.tsx?$/.test(name));
  report("the kit has modules to walk", kit.length >= 1, kit.join(", "));
  check("and bits imports nothing from the kit, so the two can never load in a cycle", /from "\.\/kit\//.test(srcFile("ui/bits.tsx")), false);
}

process.stdout.write("\nthe kit: a settings screen is groups of kit rows, and says little\n");
{
  const screens = readdirSync(new URL("../src/ui/settings/", import.meta.url))
    .filter((name) => name.endsWith(".tsx"))
    .sort()
    .map((name) => [name, stripComments(srcFile(`ui/settings/${name}`))] as const);
  report("there are settings screens to sweep", screens.length >= 2, `${screens.length} files`);

  // A group per band, never a ruled band per fact (Q3.686).
  check("no settings screen draws a SETTINGS_SECTION band", screens.filter(([, src]) => /\bSETTINGS_SECTION\b/.test(src)).map(([name]) => name), []);

  const bits = stripComments(srcFile("ui/bits.tsx"));
  const rowMenu = bits.slice(bits.indexOf("export function RowMenu"), bits.indexOf("export function RowMenu") + 1200);
  check("RowMenu draws the kebab", /as=\{MoreHorizontal\}|icon=\{MoreHorizontal\}/.test(rowMenu), true);

}

process.stdout.write("\nthe kit: pick several is a native box in the palette's ink\n");
{
  const boxes = srcFiles().flatMap((file) =>
    [...stripComments(srcFile(file)).matchAll(/<input\b(?:=>|[^>])*?type="checkbox"(?:=>|[^>])*>/g)].map((hit) => [file, hit[0]] as const),
  );
  report("there are checkboxes to sweep", boxes.length >= 2, `${boxes.length} found`);
  check("every one carries CHECKBOX", boxes.filter(([, tag]) => !/\bCHECKBOX\b/.test(tag)).map(([file]) => file), []);
}
