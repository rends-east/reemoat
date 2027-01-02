import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const { place, inTriangle, swallowsPress } = await import("../src/ui/kit/place.js");
const days = await import("../src/ui/kit/days.js");
const { resolvePath, searchItems, searchMenu, tidy, typeahead } = await import("../src/ui/kit/menuModel.js");
const { phoneColumns, withGroups, hasContent, visibleColumns, widthPx, HIDE_AT, PHONE_AT } = await import("../src/ui/kit/tableModel.js");

const read = (file: string): string => stripComments(srcFile(["Floating.tsx", "ActionMenu.tsx", "Popover.tsx", "RowActions.tsx", "Table.tsx", "QuietPick.tsx", "DayField.tsx", "Calendar.tsx"].includes(file) ? `../../ui/src/${file}` : `ui/kit/${file}`));
const view = { width: 1000, height: 800 };
const size = { width: 200, height: 300 };
const rect = (left: number, top: number, w = 80, h = 32) => ({ left, top, right: left + w, bottom: top + h });

process.stdout.write("\nthe kit: where a popover goes, by table\n");
{
  check("under its anchor when it fits", place({ anchor: rect(100, 100), size, view }), { left: 100, top: 136, maxHeight: 656, side: "down" });
  check("a DOMRect, which has x and y of its own, is a rectangle and not a point", place({ anchor: { ...rect(100, 100), x: 100, y: 100 }, size, view }).top, 136);
  check("right-aligned to the anchor's right edge", place({ anchor: rect(600, 100), size, view, align: "right" }).left, 480);
  check("flipped up where below is too short and above has more", place({ anchor: rect(100, 600), size, view }), { left: 100, top: 296, maxHeight: 588, side: "up" });
  check("stays down when neither side holds it but below has more", place({ anchor: rect(100, 300), size: { width: 200, height: 900 }, view }).side, "down");
  check("pushed back inside the window with 8px to spare, right", place({ anchor: rect(950, 100), size, view }).left, 792);
  check("and left", place({ anchor: rect(-30, 100), size, view }).left, 8);
  check("a panel taller than the room takes the room as its height cap", place({ anchor: rect(100, 600), size: { width: 200, height: 900 }, view }).maxHeight, 588);
  check("a point opens down and right, pushed back at the corner", place({ anchor: { x: 990, y: 790 }, size, view }), { left: 792, top: 490, maxHeight: 790 - 8, side: "up" });
  check("a point near the top left keeps its place", place({ anchor: { x: 20, y: 20 }, size, view }), { left: 20, top: 20, maxHeight: 772, side: "down" });
  const tall = { width: 200, height: 540 };
  check(
    "a menu the window holds but neither side does stands beside a point, pushed up until whole",
    [place({ anchor: { x: 500, y: 400 }, size: tall, view }), place({ anchor: { x: 900, y: 400 }, size: tall, view })],
    [{ left: 500, top: 252, maxHeight: 784, side: "right" }, { left: 700, top: 252, maxHeight: 784, side: "left" }],
  );
  check(
    "and beside a button, to the right where there is room and else to the left, or the other way for a right-aligned one",
    [place({ anchor: rect(300, 380), size: tall, view }), place({ anchor: rect(850, 380), size: tall, view }), place({ anchor: rect(300, 380), size: tall, view, align: "right" })].map((one) => [one.side, one.left, one.top]),
    [["right", 384, 252], ["left", 646, 252], ["left", 96, 252]],
  );
  check("a menu taller than the window still scrolls, and one that fits below or above is not moved beside", [place({ anchor: { x: 500, y: 400 }, size: { width: 200, height: 900 }, view }).side, place({ anchor: rect(100, 100), size: tall, view }).side], ["down", "down"]);
  check("a window narrower than the panel starts at the margin", place({ anchor: rect(100, 100), size: { width: 400, height: 100 }, view: { width: 300, height: 800 } }).left, 8);
  check(
    "a flyout opens beside its row and flips to the left at the right edge",
    [place({ anchor: rect(100, 100, 200), size, view, mode: "beside" }), place({ anchor: rect(700, 100, 280), size, view, mode: "beside" })].map((one) => [one.side, one.left]),
    [["right", 304], ["left", 496]],
  );
  check("a flyout taller than the window is held to it", place({ anchor: rect(100, 400), size: { width: 200, height: 2000 }, view, mode: "beside" }).top, 8);
  check(
    "the pointer is inside the triangle to a flyout's near edge, or not",
    [
      inTriangle({ x: 10, y: 50 }, { x: 10, y: 50 }, { x: 100, y: 0 }, { x: 100, y: 200 }),
      inTriangle({ x: 60, y: 60 }, { x: 10, y: 50 }, { x: 100, y: 0 }, { x: 100, y: 200 }),
      inTriangle({ x: 60, y: 190 }, { x: 10, y: 50 }, { x: 100, y: 0 }, { x: 100, y: 200 }),
      inTriangle({ x: 50, y: 400 }, { x: 10, y: 50 }, { x: 100, y: 0 }, { x: 100, y: 200 }),
    ],
    [true, true, false, false],
  );
}

process.stdout.write("\nthe kit: days are strings and the arithmetic is UTC\n");
{
  const { addDays, addMonths, weekday, monthGrid, parseDay, todayOf, dayText, nextWeek, weekStart, weekEnd } = days;
  check("a leap February has a 29th and a common one does not", [days.isDay("2024-02-29"), days.isDay("2026-02-29"), days.isDay("2100-02-29"), days.isDay("2000-02-29")], [true, false, false, true]);
  check("what is not a day is refused, not rolled over", ["2026-13-01", "2026-04-31", "26-1-1", "2026-1-01", "", "2026-02-30"].map((one) => parseDay(one)), [null, null, null, null, null, null]);
  check("a day after the leap day, and a year of them", [addDays("2024-02-28", 1), addDays("2024-02-29", 1), addDays("2024-02-29", 366), addDays("2026-03-01", -1)], ["2024-02-29", "2024-03-01", "2025-03-01", "2026-02-28"]);
  check("across a year's end", [addDays("2026-12-31", 1), addDays("2027-01-01", -1), addDays("2026-12-26", 7)], ["2027-01-01", "2026-12-31", "2027-01-02"]);
  check("across the clock changes of either side of the Atlantic", [addDays("2026-03-07", 2), addDays("2026-03-28", 2), addDays("2026-10-24", 2), addDays("2026-11-01", -1)], ["2026-03-09", "2026-03-30", "2026-10-26", "2026-10-31"]);
  check("a month on holds the date to a shorter month", [addMonths("2026-01-31", 1), addMonths("2024-01-31", 1), addMonths("2026-12-15", 1), addMonths("2026-01-15", -1), addMonths("2026-03-31", -1)], ["2026-02-28", "2024-02-29", "2027-01-15", "2025-12-15", "2026-02-28"]);
  check("Monday is the first day", [weekday("2026-12-28"), weekday("2026-12-27"), weekday("2024-02-29")], [0, 6, 3]);
  check("the week's ends and next week's Monday", [weekStart("2026-12-30"), weekEnd("2026-12-30"), nextWeek("2026-12-26"), nextWeek("2026-12-28")], ["2026-12-28", "2027-01-03", "2026-12-28", "2027-01-04"]);
  const grid = monthGrid("2026-02-10");
  check("a month is six weeks from a Monday", [grid.length, grid[0], grid[41], weekday(grid[0] ?? "")], [42, "2026-01-26", "2026-03-08", 0]);
  check("a month that starts on a Monday starts its grid there", monthGrid("2026-06-15")[0], "2026-06-01");
  check("the person's own today is the local date, not the instant's", [todayOf(new Date(2026, 2, 29, 23, 30)), todayOf(new Date(2026, 9, 25, 0, 5)), todayOf(new Date(2026, 11, 31, 23, 59))], ["2026-03-29", "2026-10-25", "2026-12-31"]);
  check("said as words, with the year only when it is another", [dayText("2026-12-28", "2026-12-26"), dayText("2027-01-02", "2026-12-26"), dayText("2024-02-29", "2026-12-26"), dayText("nope", "2026-12-26")], ["Dec 28", "Jan 2, 2027", "Feb 29, 2024", ""]);
  check("the labels a reader hears", [days.monthTitle("2026-12-28"), days.dayLabel("2026-12-28")], ["December 2026", "Monday, December 28, 2026"]);
}

process.stdout.write("\nthe kit: a menu's rows, by table\n");
{
  const act = (label: string) => ({ kind: "act" as const, label, onPick: () => {} });
  const items = [{ kind: "heading" as const, label: "H" }, act("Rename"), { kind: "line" as const }, act("Archive"), { kind: "sub" as const, label: "Assignee", items: [] }, { kind: "pick" as const, label: "Alpha", checked: true, onPick: () => {} }];
  check("a query keeps rows whose label has it, flat", searchMenu(items, " AR ").shown.map((one) => ("label" in one ? one.label : "-")), ["Archive"]);
  check("no query keeps everything and takes nothing", [searchMenu(items, "  ").shown.length, searchMenu(items, "").take], [items.length, null]);
  const people = [
    { label: "Release crew", description: "Led by Builder" },
    { label: "Ana" },
    { label: "Sub-builder" },
    { label: "Builder" },
    { label: "Builder two", disabled: true },
  ];
  const pick = (query: string) => {
    const got = searchItems(people, query);
    return [got.shown.map((one) => one.label), got.take === null ? null : got.shown[got.take]?.label];
  };
  check("labels that match are the list, in its own order, and descriptions are not read", pick("bui"), [["Sub-builder", "Builder", "Builder two"], "Builder"]);
  check("Enter takes a label that begins with the words over one that contains them", pick("build")[1], "Builder");
  check("descriptions are read only when no label matches", pick("led by"), [["Release crew"], "Release crew"]);
  check("a refused item is listed and never taken", [pick("builder two"), searchItems([{ label: "Z", disabled: true }], "z").take], [[["Builder two"], null], null]);
  check("nothing matches, nothing is taken", pick("zzz"), [[], null]);
  const tree = (ticked: boolean) => [{ kind: "sub" as const, label: "Status", items: [{ kind: "sub" as const, label: "Deep", items: [] }, { kind: "pick" as const, label: "A", checked: ticked, onPick: () => {} }] }];
  check(
    "a submenu path is read from the items as they are now, and stops at the last level that exists",
    [resolvePath(tree(false), ["Status", "Deep"]).map((one) => one.label), resolvePath(tree(true), ["Status", "Gone", "Deep"]).map((one) => one.label), resolvePath([], ["Status"]).length, resolvePath(tree(true), ["Status"])[0]?.items.length],
    [["Status", "Deep"], ["Status"], 0, 2],
  );
  check("the level drawn is the present one, not a snapshot", [/resolvePath\(items, path\)/.test(read("ActionMenu.tsx")), /useState<Extract<MenuItem/.test(read("ActionMenu.tsx"))], [true, false]);
  check("a quiet button's width cap counts its own negative margin", [/max-w-\[calc\(100%\+1rem\)\]/.test(read("QuietPick.tsx")), /max-w-\[calc\(100%\+1rem\)\]/.test(read("DayField.tsx"))], [true, true]);
  check("a headless table keeps its columns by a colgroup and its head for a reader", [/<colgroup>/.test(read("Table.tsx")), /headless \? "sr-only"/.test(read("Table.tsx"))], [true, true]);
  check("a line is kept only between two rows", tidy([{ kind: "line" }, act("a"), { kind: "line" }, { kind: "line" }, act("b"), { kind: "line" }]).map((one) => one.kind), ["act", "line", "act"]);
  const labels = ["Rename", "Archive", "Assignee", "Delete"];
  check(
    "type-ahead: a prefix, the same letter again, and nothing",
    [typeahead(labels, 0, "a"), typeahead(labels, 1, "a"), typeahead(labels, 2, "a"), typeahead(labels, 0, "ass"), typeahead(labels, 0, "x"), typeahead(labels, 0, "")],
    [1, 2, 1, 2, null, null],
  );
}

process.stdout.write("\nthe kit: a table's phone line and its groups\n");
{
  const columns = [{ id: "t" }, { id: "s" }, { id: "n", hideBelow: "md" as const }, { id: "d" }];
  check("the second line is every column but the first not hidden at some width", phoneColumns(columns).map((one) => one.id), ["s", "d"]);
  check(
    "a group's head stands where the group changes",
    withGroups([{ g: "a" }, { g: "a" }, { g: "b" }, { g: "a" }], (row) => row.g).map((one) => (one.kind === "group" ? `#${one.key}` : one.row.g)),
    ["#a", "a", "a", "#b", "b", "#a", "a"],
  );
  const wide = [
    { id: "n" },
    { id: "a", width: "8rem", hideBelow: "lg" as const },
    { id: "b", width: "6rem", hideBelow: "md" as const },
    { id: "c", width: "5rem", hideBelow: "sm" as const },
    { id: "s", width: "10rem" },
  ];
  const at = (width: number, actions = true) => visibleColumns(wide, width, actions).map((one) => one.id).join("");
  check("a table's columns are dropped by its own width, with sm, md and lg kept as widths of the table", [HIDE_AT.sm < HIDE_AT.md, HIDE_AT.md < HIDE_AT.lg, PHONE_AT <= HIDE_AT.sm], [true, true, true]);
  check("units a column may name, and what none names", [widthPx("8rem"), widthPx("120px"), widthPx(undefined)], [128, 120, 96]);
  check("room enough keeps every column", [at(1400), at(900)], ["nabcs", "nabcs"]);
  check("each threshold is met in turn", [at(700), at(560), at(470)], ["nbcs", "ncs", "ns"]);
  const heavy = wide.map((one) => (one.id === "s" ? { ...one, width: "30rem" } : one));
  const heavyAt = (width: number) => visibleColumns(heavy, width, true).map((one) => one.id).join("");
  check("the first column never gets less than 180px while a column can go: lg first, then md, then sm", [heavyAt(900), heavyAt(800)], ["nbcs", "ncs"]);
  check("where nothing is left to drop the first column is all that cuts", heavyAt(660), "ns");
  check("no grouping is the rows alone", withGroups([1, 2], undefined).map((one) => one.kind), ["row", "row"]);
  check("a cell with nothing to say is left out", [null, undefined, false, "", 0, "x"].map(hasContent), [false, false, false, false, true, true]);
}

process.stdout.write("\nthe kit: what no browser-less run can drive, read off the files\n");
{
  const floating = read("Floating.tsx");
  check("one layer: Escape through the overlay stack, a press outside, and the anchor leaving", [/useDismissible\("menu"/.test(floating), /addEventListener\("pointerdown"/.test(floating), /isConnected/.test(floating)], [true, true, true]);
  check("a press inside a child layer is inside", [/LayerContext/.test(floating), /parent\?\.add\(inside\)/.test(floating)], [true, true]);
  check("a sheet under 640px, 80dvh at most, with the safe-area padding", [/max-width: 639\.98px/.test(floating), /max-h-\[80dvh\]/.test(floating), /pb-safe/.test(floating)], [true, true, true]);
  check("portalled to the body, above a sheet and below a toast", [/createPortal\(/.test(floating), /z-\[55\]/.test(floating)], [true, true]);
  check("the Popover is a dialog and the ActionMenu a menu", [/role="dialog"/.test(read("Popover.tsx")), /role="menu"/.test(read("ActionMenu.tsx"))], [true, true]);
  const row = read("RowActions.tsx");
  check(
    "the row's dots show on hover, on focus inside and while open, and always under a finger",
    ["group-hover/row:opacity-100", "group-focus-within/row:opacity-100", "[@media(pointer:coarse)]:opacity-100", "aria-expanded:opacity-100"].filter((one) => !row.includes(one)),
    [],
  );
  const table = read("Table.tsx");
  check("a table's row may be current, lead with a face, have no link and have no menu", [/aria-current=\{current\?\.\(row\) === true/.test(table), /lead\(row\)/.test(table), /string \| null/.test(table), /menu\?\.\(row\) \?\? null/.test(table)], [true, true, true, true]);
  const { keysFree } = await import("../src/ui/overlay.js");
  check("a page's keys are heard under no menu or sheet, and under an ask", [keysFree([]), keysFree([{ id: 1, kind: "ask" }]), keysFree([{ id: 1, kind: "menu" }]), keysFree([{ id: 1, kind: "sheet" }])], [true, true, false, false]);
  const heard = ["App.tsx", "inbox/InboxList.tsx", "shell/Shell.tsx", "docs/DocsPage.tsx", "task/TaskPage.tsx"].map((file) => stripComments(srcFile(`team/${file}`)));
  check("every window-level key of the team page asks keysFree, and Cmd+K too", [heard.some((src) => /shortcutsEnabled\(currentLayers/.test(src)), /if \(press === null \|\| !keysFree\(currentLayers\(\)\)\) return;/.test(heard[0] ?? "")], [false, true]);
  check("rows are keyed by what they are, so a row that appears above does not remount the rest", [/const key = `\$\{name\}#\$\{twin\}`/.test(read("ActionMenu.tsx")), /key = `\$\{index\}/.test(read("ActionMenu.tsx"))], [true, false]);
  check("Enter while an input method composes picks nothing, in the menu and in the list", [read("ActionMenu.tsx"), read("QuietPick.tsx")].map((src) => /isComposing \|\| event\.keyCode === 229/.test(src)), [true, true]);
  check("one press away closes the whole chain of menus, and keeps the press and its click from what lies below", [!/currentLayers\(\)\.at\(-1\)\?\.id !== layerId\.current/.test(floating), /stopImmediatePropagation/.test(floating), /addEventListener\("click", swallow/.test(floating)], [true, true, true]);
  check(
    "a press is kept from what lies below only under a finger or pen on a sheet, or on a dialog's grey ground; a mouse goes on to what it pressed",
    [
      swallowsPress({ pointerType: "mouse", sheet: false, onGround: false }),
      swallowsPress({ pointerType: "mouse", sheet: true, onGround: false }),
      swallowsPress({ pointerType: "touch", sheet: true, onGround: false }),
      swallowsPress({ pointerType: "pen", sheet: true, onGround: false }),
      swallowsPress({ pointerType: "touch", sheet: false, onGround: false }),
      swallowsPress({ pointerType: "mouse", sheet: false, onGround: true }),
    ],
    [false, false, true, true, false, true],
  );
  check("the table takes its first cell's link and a real table", [/<a data-open href=/.test(read("Table.tsx")), /<table aria-label/.test(read("Table.tsx"))], [true, true]);
  check("the calendar and the field keep out of team/", [/team\//.test(read("DayField.tsx")), /team\//.test(read("Calendar.tsx")), /team\//.test(read("days.ts"))], [false, false, false]);
  const pick = read("QuietPick.tsx");
  check("the quiet pick is a listbox on the layer, in two looks, and the sessions app's Dropdown is untouched", [/role="listbox"/.test(pick), /look === "chip"/.test(pick), /fit$/m.test(pick), /variant: "quiet"/.test(stripComments(srcFile("ui/bits.tsx")))], [true, true, true, false]);
}
