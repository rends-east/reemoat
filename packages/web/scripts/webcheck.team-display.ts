import { DEFAULT_DEFINITION } from "@reemoat/protocol";

import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const source = (file: string): string => stripComments(srcFile(`team/views/${file}`));

process.stdout.write("\nthe team page: display and filter at their buttons\n");
{
  const { withLayout, LAYOUT_NAME } = await import("../src/team/views/DisplayMenu.js");
  check("the five layouts are named as the menu says", Object.values(LAYOUT_NAME).sort(), ["Board", "Dates", "List", "Swimlanes", "Table"]);
  check("a layout that has no such grouping takes its first", withLayout({ ...DEFAULT_DEFINITION, layout: "board", group: "status" }, "gantt").group, withLayout(DEFAULT_DEFINITION, "gantt").group);
  check("a layout keeps the grouping it has", withLayout({ ...DEFAULT_DEFINITION, layout: "board", group: "assignee" }, "table").group, "assignee");

  const { ruleWords } = await import("../src/team/views/filter.js");
  const none = { members: [], agents: [], projects: [], labels: [] };
  const said = (...values: { from: string; to: string }[]): string => ruleWords({ field: "created", values }, none, "2026-12-26");
  check(
    "a span of days is said as the page says days",
    [said({ from: "2026-12-26", to: "2026-12-26" }), said({ from: "2026-12-01", to: "2026-12-26" }), said({ from: "2026-12-01", to: "" }), said({ from: "", to: "2026-12-26" }), said({ from: "2027-01-02", to: "2027-01-09" })],
    ["Created: Dec 26", "Created: Dec 1 to Dec 26", "Created: from Dec 1", "Created: until Dec 26", "Created: Jan 2, 2027 to Jan 9, 2027"],
  );

  const display = source("DisplayMenu.tsx");
  const filter = source("FilterMenu.tsx");
  const page = source("TasksPage.tsx");
  check("display is a popover at its button and says no Done", [display.includes("<Popover"), display.includes("<Modal"), />Done</.test(display)], [true, false, false]);
  check("filter is an action menu at the funnel, advanced a popover", [filter.includes("<ActionMenu"), filter.includes("<Popover"), filter.includes("<Modal"), />Done</.test(filter)], [true, true, false, false]);
  check("no native date field in the filter", /type="date"/.test(filter), false);
  check("neither menu is a boxed dropdown", [/<Dropdown/.test(display), /<Dropdown/.test(filter)], [false, false]);
  check("the header opens both at their buttons and makes New task an icon", [page.includes("ref={funnel}"), page.includes("anchor={sliders}"), page.includes('label="New task"'), /<Button tone="primary" size="sm" onClick=\{\(\) => ui\.newTask\(preset\)\}>\s*<Icon as=\{SquarePen\}/.test(page)], [true, true, true, false]);
  check("an empty list of My tasks says which", ["Nothing is assigned to you.", "You have not made a task yet.", "Your agents have no tasks.", "Nothing here is yours yet."].every((words) => page.includes(words)), true);
  check("the inverting row is always drawn, last and after a line", /INVERTIBLE\.has\(field\)\) \{\s*items\.push\(\{ kind: "line" \}\);\s*items\.push\(\{\s*kind: "pick",\s*label: "Is not one of these"/.test(filter), true);
  check("a chip whose last value was unticked stays while its menu is open", [page.includes("nothing chosen"), page.includes("splice(Math.min(chipAt.current")], [true, true]);
}
