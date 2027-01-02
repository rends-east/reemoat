import { readdirSync, readFileSync, statSync } from "node:fs";
import { stripComments } from "./webcheck.source.js";
import { check } from "./webcheck.env.js";

process.stdout.write("\nthe kit's distances are on the owner's scale\n");

const ROOT = new URL("../../ui/src/", import.meta.url);

const SCALE = new Set(["0", "1", "2", "4", "6", "8", "10", "12", "16", "20"]);

const TWELVE: Record<string, string> = {
  "Panel.tsx": "sections of a side panel stand 12 apart",
  "LinkCard.tsx": "a template card has 12 inside and 12 between cards",
  "Empty.tsx": "an empty page with a scene keeps 12 above and below, so that it fits a low window",
  "MenuSearch.tsx": "the search of a menu: its magnifier stands over the rows' icons, 4 of the layer and 8 of a row",
  "Section.tsx": "the flush of the head's end words (Button's 12 taken back)",
  "Pill.tsx": "the sides of a starter in a chat",
  "Chip.tsx": "a capsule that holds acts: 12 before its words, 4 after its last act",
  "Properties.tsx": "the role `row`: 12 from a card-row's frame to its words",
  "TaskRow.tsx": "the role `row`: 12 from a card-row's frame to its words",
  "Posts.tsx": "the role `row`: 12 from a comment's card to its face and words",
  "Lines.tsx": "12 over a caption inside its card, so that it belongs to the rows under it",
  "List.tsx": "the role `row`: 12 from a row's frame to its first and last words, however many lines",
  "Notice.tsx": "the role `row`: 12 from a notice's frame to its words",
  "Table.tsx": "the role `row`: 12 from a card-row's frame to its words, however many lines",
  "Input.tsx": "the sides of a text field",
  "Grow.tsx": "the sides of a text field",
  "TextArea.tsx": "the sides of a text field",
  "NumberInput.tsx": "the sides of a text field",
  "SearchInput.tsx": "the sides of a text field",
  "Button.tsx": "the sides of a small button",
  "Dialog.tsx": "the flush of the foot's words (Button's 12 taken back)",
  "FormGroup.tsx": "a row of 44 is 12 above and below a 20 line, and the flush of its end words",
  "Pick.tsx": "the sides of a field's trigger",
  "Field.tsx": "a label, a note and an error start where the field's own words start",
  "DangerRow.tsx": "the sides of a words capsule",
  "FootActs.tsx": "the sides of a words capsule",
  "Foot.tsx": "Cancel stands 12 under the main act",
  "DayField.tsx": "the sides of a capsule field",
  "TimeField.tsx": "the sides of a capsule field",
  "Calendar.tsx": "the space round the foot's line",
};
const TWO: Record<string, string> = {
  "Segments.tsx": "the chosen half stands 2 inside its groove",
  "Panel.tsx": "rows of a side panel stand 2 apart",
  "FormGroup.tsx": "a label above its words stands 2 over them",
};

const MARGIN: Record<string, string> = {
  "Unset.tsx": "the person's visible edge stands on the words' edge, its ground reaches past it",
  "MenuSearch.tsx": "the search of a menu reaches the layer's edges, which pads its rows by 4",
  "Lines.tsx": "a row's ground reaches 8 past the text on both sides",
  "ListLink.tsx": "a row's ground reaches 8 past the text on both sides",
  "Properties.tsx": "a row's ground reaches 8 past the text on both sides",
  "TaskRow.tsx": "a row's ground reaches 8 past the text on both sides",
  "Section.tsx": "the flush of the head's end words (Button's 12 taken back)",
  "Stack.tsx": "a group with a heading stands 24 from what is above it: the column's 16 and these 8",
  "Page.tsx": "a section stands 32 or 48 below what is above it, and the page that holds both says so",
  "Table.tsx": "a row's ground reaches 8 past the text on both sides",
  "DayField.tsx": "a quiet value's ground reaches 8 past its text",
  "QuietPick.tsx": "a quiet value's ground reaches 8 past its text",
  "FootActs.tsx": "the last word ends 16 from the edge: its 12 pad and these 4",
  "Tabs.tsx": "the chosen tab's line lies over the tab bar's own by 1",
  "Button.tsx": "`flush` takes the 12 a words button has at its side back, so that its words end where the line ends",
  "Dialog.tsx": "a dialog's foot ends its words where the line ends: the same flush as Button's",
  "FormGroup.tsx": "a row's end words end where the card's line ends: the same flush as Button's",
  "List.tsx": "a row's act (a button of 36) is taller than the words and stands in the middle without making the row higher: this takes its extra 8 back",
};

const TWENTY: Record<string, string> = {
  "ConditionChip.tsx": "a view's conditions begin 20 from the panel's edge, where the page's name does",
  "LinkCard.tsx": "the owner set the template cards 20 apart",
  "Page.tsx": "a wide page begins 20 from the panel's edge, where the head's name does",
};

const OPTICAL: Record<string, string> = { "Unset.tsx": "-ml-[0.34375rem]" };

const PENDING: Record<string, number> = {};

const PREFIX = /(?<=^|[\s"'`:])(-?)(p[xytblrse]?(?:-bar)?|m[xytblrse]?|gap(?:-[xy])?|space-[xy])-(\d+(?:\.\d+)?|px|\[[^\]\s]+\])(?![\w.\-/%])/g;

function bare(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
}

export interface Off {
  file: string;
  line: number;
  token: string;
  why: string;
}

export function offScale(file: string, text: string): Off[] {
  const out: Off[] = [];
  const source = bare(text);
  for (const match of source.matchAll(PREFIX)) {
    const [token, neg, kind = "", value = ""] = match;
    const line = source.slice(0, match.index).split("\n").length;
    const margin = kind.startsWith("m");
    if (margin && MARGIN[file] === undefined) out.push({ file, line, token, why: "a margin" });
    else if (neg === "-" && !margin) out.push({ file, line, token, why: "a negative distance" });
    else if (value === "px" && margin) continue;
    else if (OPTICAL[file] === token) continue;
    else if (value === "12" || value === "3") continue;
    else if (value === "0.5") {
      if (TWO[file] === undefined) out.push({ file, line, token, why: "2px outside a named list" });
    } else if (value === "px" && !margin) out.push({ file, line, token, why: "1px is a line, not a distance" });
    else if (value === "5" && TWENTY[file] !== undefined) continue;
    else if (!SCALE.has(value)) out.push({ file, line, token, why: "off the scale" });
  }
  for (const match of source.matchAll(PREFIX)) {
    if (match[3] === "3" && TWELVE[file] === undefined) {
      out.push({ file, line: source.slice(0, match.index).split("\n").length, token: match[0], why: "12px outside a named list" });
    }
  }
  return out;
}

{
  check("a step of the scale, a margin, 2 and 12 are told apart", [
    offScale("A.tsx", `"gap-4 px-6 pt-10 p-0"`).length,
    offScale("A.tsx", `"px-2.5"`).map((one) => one.why),
    offScale("A.tsx", `"mt-4"`).map((one) => one.why),
    offScale("Input.tsx", `"px-3"`).length,
    offScale("A.tsx", `"px-3"`).map((one) => one.why),
    offScale("FormGroup.tsx", `"p-0.5"`).length,
    offScale("A.tsx", `"-mt-2"`).map((one) => one.why),
  ], [0, ["off the scale"], ["a margin"], 0, ["12px outside a named list"], 0, ["a margin"]]);
  const { GAP_PX } = await import("../../ui/src/space.js");
  check("the scale names are the nine, and their pixels are the table's", GAP_PX, { none: 0, "2xs": 4, xs: 8, s: 16, m: 24, l: 32, xl: 48, "2xl": 64, "3xl": 80 });

  const files = readdirSync(ROOT).filter((name) => name.endsWith(".tsx"));
  const rose: string[] = [];
  const fell: string[] = [];
  for (const file of files) {
    const off = offScale(file, readFileSync(new URL(file, ROOT), "utf8"));
    const held = PENDING[file] ?? 0;
    if (off.length > held) rose.push(`${file}: ${held} -> ${off.length} (${off.slice(0, 3).map((one) => `${one.line}:${one.token} ${one.why}`).join("; ")})`);
    else if (off.length < held) fell.push(`${file}: ${held} -> ${off.length}`);
  }
  check("every distance class in the kit is on the scale, or counted as still to move", rose, []);
  check("every file named as pending is still there", Object.keys(PENDING).filter((file) => !files.includes(file)), []);
  if (fell.length > 0) process.stdout.write(`  fewer than the table says, lower it: ${fell.join(", ")}\n`);
}

{
  const NAMED: Record<string, string> = {
    "ConditionChip.tsx div py-2": "the line of a view's conditions: a row of the page from edge to edge, 8 over and under its chips",
    "ActionMenu.tsx div py-1": "the list of rows inside the menu's popover, which is its ground",
    "ActionMenu.tsx p pt-4,pb-1": "a menu heading's own line: the space is what makes it a heading of the rows below",
    "Checkbox.tsx span py-2": "the pressable area of a control, never a distance between things",
    "Radio.tsx span py-2": "the pressable area of a control, never a distance between things",
    "Empty.tsx div py-6": "an empty place's own height: the 24 is what makes it a place that says nothing",
    "FormGroup.tsx div py-3": "a row of the card: the card is its ground",
    "FormGroup.tsx button py-3": "a row of the card: the card is its ground; 12 is the role row",
    "Dialog.tsx div pb-4": "the foot's 16 at the bottom: the dialog is its ground",
    "Posts.tsx div py-3": "a row of the card: the card is its ground; 12 is the role row",
    "Lines.tsx div py-2": "a row of the card: the card is its ground",
    "TaskRow.tsx div py-3": "a row of the card: the card is its ground; 12 is the role row",
    "Table.tsx li py-3": "a row of the table: the card is its ground; 12 is the role row",
    "Panel.tsx div pt-1,pb-2,[@media(pointer:coarse)]:pt-4": "the panel's scroller holds its blocks 4 under the head (16 under a finger) and 8 at the foot: the frame of the column",
  };
  const seen: string[] = [];
  const bad: string[] = [];
  for (const file of readdirSync(ROOT).filter((name) => /\.tsx$/.test(name))) {
    const text = readFileSync(new URL(file, ROOT), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const one of text.matchAll(/return\s*\(?\s*<([A-Za-z.]+)\b[^>]*?className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
      const classes = (one[2] ?? one[3] ?? "").split(/\s+/);
      const margins = classes.filter((name) => /(^|:)-?m[trblxy]?-/.test(name) && !/-m[rl]-3$/.test(name) && !/-mx-2$/.test(name) && !/^\[&>\[data-titled\]/.test(name) && name !== "[@media(pointer:coarse)]:-my-1");
      const pads = classes.filter((name) => /(^|:)p[tb]-|(^|:)py-/.test(name));
      const ground = classes.some((name) => /^(?:bg-|border|rounded)/.test(name));
      const key = `${file} ${one[1]} ${pads.join(",")}`;
      if (margins.length > 0 && file !== "MenuSearch.tsx") bad.push(`${file} ${one[1]} margin ${margins.join(",")}`);
      else if (pads.length > 0 && !ground) {
        seen.push(key);
        if (NAMED[key] === undefined) bad.push(key);
      }
    }
  }
  check("no part's root carries a distance of its own outside it, but what is named with its reason", bad, []);
  check("every named root is still there", Object.keys(NAMED).filter((key) => !seen.includes(key)), []);
}

{
  const FRAMES: Record<string, string> = {
    "ui/ToastHost.tsx fixed inset-x-0 bottom-0": "a transparent lane with the safe area under it: the toasts in it stand 16 off the edge",
    "ui/Floating.tsx fixed inset-x-0 bottom-0": "a sheet from the foot of the window on a phone: a layer that rises from the edge, its act 16 above the safe area",
    "ui/FloatWindow.tsx fixed right-4 bottom-11": "a window over the page: 16 off its side and above the line at the foot",
    "web/ui/TerminalPanel.tsx fixed inset-x-0 bottom-0": "the terminal's sheet from the foot of the window: a layer, 12 or the safe area under its text",
    "web/ui/TerminalPanel.tsx fixed hidden w-2 translate-x-1/2 md:top-6 md:bottom-6": "the terminal's resize handle: no shape, a 24 inset top and bottom",
    "web/team/views/Table.tsx sticky bottom-0": "a table's foot row: it runs from edge to edge with its hairline, a frame",
    "web/team/docs/SuggestArea.tsx sticky bottom-4": "a suggestion list that stands 16 above the foot of its own scroller: it floats with the field, not with the window",
  };
  const seen: string[] = [];
  const loose: string[] = [];
  const scan = (dir: URL, base: string): void => {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry === "gallery") continue;
      const child = new URL(entry + (statSync(new URL(entry, dir)).isDirectory() ? "/" : ""), dir);
      if (statSync(child).isDirectory()) scan(child, `${base}${entry}/`);
      else if (/\.tsx$/.test(entry) && entry !== "Float.tsx") {
        const text = stripComments(readFileSync(child, "utf8"));
        for (const one of text.matchAll(/(?<![\w-])(?:sticky|fixed)(?![-\w])[^"`\n]*?(?<![\w])-?bottom-[\w.[\]-]+/g)) {
          const key = `${base}${entry} ${one[0].slice(0, 70)}`;
          seen.push(key);
          if (FRAMES[key] === undefined) loose.push(key);
        }
      }
    }
  };
  scan(new URL("../../ui/src/", import.meta.url), "ui/");
  scan(new URL("../src/", import.meta.url), "web/");
  check("no `sticky` or `fixed` bottom is written outside Float, but the frames named with their reason", loose, []);
  check("every named frame is still there", Object.keys(FRAMES).filter((key) => !seen.includes(key)), []);
}

{
  const float = stripComments(readFileSync(new URL("../../ui/src/Float.tsx", import.meta.url), "utf8"));
  check("Float stands 16 or the safe area from its edge, and its fade and ground take no room and no pointer", [/max\(1rem,env\(safe-area-inset-bottom\)\)/.test(float), /before:absolute/.test(float), /before:pointer-events-none/.test(float), /before:-z-10/.test(float), /top-4/.test(float)], [true, true, true, true, true]);
}

{
  const dir = new URL("../src/gallery/", import.meta.url);
  check("no gallery page but Rules and Floats draws a wrong example", readdirSync(dir).filter((name) => /\.tsx$/.test(name) && !["Rules.tsx", "Floats.tsx"].includes(name)).filter((name) => /wrong|Wrong/.test(readFileSync(new URL(name, dir), "utf8"))), []);
}

{
  const footActs = new URL("../../ui/src/FootActs.tsx", import.meta.url);
  const present = readdirSync(new URL("../../ui/src/", import.meta.url)).includes("FootActs.tsx");
  if (present) {
    const part = stripComments(readFileSync(footActs, "utf8"));
    check("FootActs puts the danger act first and the quiet one last at the right end, and no margin of its own but the 4 that finishes its 16", [/justify-end/.test(part) || /ml-auto/.test(part), part.search(/danger/) !== -1 && part.search(/danger/) < (part.search(/quiet/) === -1 ? Infinity : part.search(/quiet/)), !/(?<![\w-])-?m[trblxy]?-[0-9]/.test(part.replace(/mr-1/g, ""))], [true, true, true]);
    const ACTS = />\s*(?:Delete[^<]*|Cancel|Discard[^<]*|Leave[^<]*)\s*</;
    const outside: string[] = [];
    const walkActs = (base: URL, rel: string): void => {
      for (const entry of readdirSync(base)) {
        if (entry === "node_modules" || entry === "gallery") continue;
        const child = new URL(entry + (statSync(new URL(entry, base)).isDirectory() ? "/" : ""), base);
        if (statSync(child).isDirectory()) walkActs(child, `${rel}${entry}/`);
        else if (/\.tsx$/.test(entry)) {
          const text = stripComments(readFileSync(child, "utf8"));
          if (!/<Foot>/.test(text)) continue;
          const without = text.replace(/<FootActs>[\s\S]*?<\/FootActs>/g, "").replace(/<(?:Confirm|Dialog|Modal)\b[\s\S]*?<\/(?:Confirm|Dialog|Modal)>/g, "");
          const buttons = [...without.matchAll(/<(?:KitButton|Button)\b[^>]*>[^<]*<\/(?:KitButton|Button)>/g)].filter((one) => ACTS.test(one[0]));
          if (buttons.length > 0) outside.push(`${rel}${entry}`);
        }
      }
    };
    walkActs(new URL("../src/", import.meta.url), "web/");
    const LEFT: Record<string, number> = {};
    check("on a page with Foot, Delete…, Cancel, Discard and Leave… stand only in FootActs", outside.filter((file) => (LEFT[file] ?? 0) < 1), []);
  }
}

{
  const ROWS: Record<string, number> = {
    "ui/Checkbox.tsx": 1, "ui/FormGroup.tsx": 2, "ui/List.tsx": 1, "ui/Radio.tsx": 1, "ui/Table.tsx": 1,
    "team/agents/FolderField.tsx": 1, "team/apps/AppPage.tsx": 1, "team/docs/History.tsx": 1, "team/git/Installations.tsx": 1, "team/processes/ProcessesPage.tsx": 1,
    "team/session/Asks.tsx": 1, "team/settings/QuickActionsSection.tsx": 1, "team/settings/StatusesSection.tsx": 1, "team/shell/Help.tsx": 1, "team/skills/Versions.tsx": 1,
    "team/task/Props.tsx": 2, "team/tools/ToolsPage.tsx": 1,
  };
  const found: Record<string, number> = {};
  const scan = (dir: URL, base: string): void => {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry === "gallery") continue;
      const child = new URL(entry + (statSync(new URL(entry, dir)).isDirectory() ? "/" : ""), dir);
      if (statSync(child).isDirectory()) scan(child, `${base}${entry}/`);
      else if (/\.tsx$/.test(entry)) {
        let count = 0;
        for (const one of stripComments(readFileSync(child, "utf8")).matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
          const classes = (one[1] ?? one[2] ?? "").split(/\s+/);
          if (classes.some((name) => /^min-h-(?:9|10|11|12|14|16)$/.test(name)) && classes.some((name) => /^py-(?:1|2|1\.5)$/.test(name)) && !classes.some((name) => /^(?:truncate|whitespace-nowrap)$/.test(name))) count += 1;
        }
        if (count > 0) found[`${base}${entry}`] = count;
      }
    }
  };
  scan(new URL("../../ui/src/", import.meta.url), "ui/");
  scan(new URL("../src/team/", import.meta.url), "team/");
  check("no row has a minimum height and a padding of 4 or 8 that wrapped words would show, but what is counted, and it only goes down", Object.entries(found).filter(([file, count]) => count > (ROWS[file] ?? 0)).map(([file]) => file), []);
}

{
  const part = (name: string): string => stripComments(readFileSync(new URL(`../../ui/src/${name}`, import.meta.url), "utf8"));
  const group = part("FormGroup.tsx");
  const list = part("List.tsx");
  check("in a form group and a list a row's ground reaches 8 past its words, which stand where the page's title stands, and the end words take their 12 back", [/const ruled = `?"?[^"`]*-mx-2[^"`]*\bpx-2\b/.test(group), /\[&>\[data-words\]:last-child\]:-mr-3/.test(group), /-mx-2 rounded-md/.test(list)], [true, true, true]);
  check("a form row keeps its hairline inside its wrapper, and only the group's last row hides it", [/after:absolute/.test(group), /\[&>:last-child\]:after:hidden/.test(group), /\[&>:last-child>:last-child\]:after:hidden/.test(group)], [true, true, true]);
  const boxes = part("Checkbox.tsx");
  check("an unchecked Checkbox and Radio have the 1px edge-strong outline", [/CHECKBOX_BOX = "[^"]*\[&:not\(:checked\)\]:outline\b/.test(boxes), /\[&:not\(:checked\)\]:outline-1\b/.test(boxes), /\[&:not\(:checked\)\]:outline-edge-strong\b/.test(boxes), (boxes.match(/\$\{CHECKBOX_BOX\}/g) ?? []).length >= 2], [true, true, true, true]);
  const page = part("Page.tsx");
  const titleLine = /<div className="([^"]*)">\{typeof title === "string"/.exec(page)?.[1] ?? "";
  check("a PageHeader title is one line cut with an ellipsis", [/\bmin-w-0\b/.test(titleLine), /\[&>\*\]:truncate/.test(titleLine), !/wrap/.test(titleLine)], [true, true, true]);
}

{
  const DOTS: Record<string, number> = { "web/gallery/Colours.tsx": 5, "web/team/agents/overview/Overview.tsx": 1, "web/team/board/Card.tsx": 1, "web/team/messengers/BotCard.tsx": 1 };
  const ELLIPSIS: Record<string, number> = { "web/team/views/Table.tsx": 1 };
  const dots: Record<string, number> = {};
  const ellipsis: Record<string, number> = {};
  const scan = (dir: URL, base: string): void => {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules") continue;
      const child = new URL(entry + (statSync(new URL(entry, dir)).isDirectory() ? "/" : ""), dir);
      if (statSync(child).isDirectory()) scan(child, `${base}${entry}/`);
      else if (/\.tsx$/.test(entry)) {
        const text = stripComments(readFileSync(child, "utf8"));
        const before = (text.match(/lead=\{<Dot\b/g) ?? []).length + (text.match(/<Dot\b[^>]*\/>\s*<(?:Text|span|label|a)\b/g) ?? []).length + (text.match(/<Dot\b[^>]*\/>\s*\{/g) ?? []).length;
        if (before > 0) dots[`${base}${entry}`] = before;
        const cut = (text.match(/text-ellipsis/g) ?? []).length;
        if (cut > 0) ellipsis[`${base}${entry}`] = cut;
      }
    }
  };
  scan(new URL("../../ui/src/", import.meta.url), "ui/");
  scan(new URL("../src/", import.meta.url), "web/");
  check("no Dot stands before words or as a lead, but what is counted, and it only goes down", Object.entries(dots).filter(([file, count]) => count > (DOTS[file] ?? 0)).map(([file]) => file), []);
  check("nobody writes `text-ellipsis` by hand, but what is counted: a cut line fades by the kit's one utility", Object.entries(ellipsis).filter(([file, count]) => count > (ELLIPSIS[file] ?? 0)).map(([file]) => file), []);
  const tokens = stripComments(readFileSync(new URL("../../ui/src/tokens.css", import.meta.url), "utf8"));
  check("lime is the charts' alone: only the ramp and `series-3` name it", tokens.split("\n").filter((line) => /lime/.test(line) && !/^\s*--lime-\d+:/.test(line) && !/--color-series-3:/.test(line)), []);
}

{
  const found: string[] = [];
  const both: string[] = [];
  const scan = (dir: URL, base: string): void => {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules") continue;
      const child = new URL(entry + (statSync(new URL(entry, dir)).isDirectory() ? "/" : ""), dir);
      if (statSync(child).isDirectory()) scan(child, `${base}${entry}/`);
      else if (/\.tsx$/.test(entry)) {
        const text = stripComments(readFileSync(child, "utf8"));
        for (const one of text.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
          const classes = (one[1] ?? one[2] ?? "").split(/\s+/);
          if (classes.some((name) => /(?:^|:)bg-mark(?:-fill)?$/.test(name)) && classes.some((name) => /(?:^|:)text-(?:on-mark|fg)$/.test(name))) found.push(`${base}${entry}`);
        }
        for (const line of text.split("\n")) if ([/<UnreadCount\b/, /<Dot\b/, /<Spinner\b/].filter((one) => one.test(line)).length > 1) both.push(`${base}${entry}`);
      }
    }
  };
  scan(new URL("../../ui/src/", import.meta.url), "ui/");
  scan(new URL("../src/", import.meta.url), "web/");
  check("no `on-mark` or `fg` stands on a pink ground: a count has white figures on `mark-fill`", [...new Set(found)], []);
  check("a Dot, an UnreadCount and a Spinner are never two in one row", [...new Set(both)], []);
}
