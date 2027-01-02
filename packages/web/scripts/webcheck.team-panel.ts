import { readFileSync } from "node:fs";
import { carriedSlot, scrollStep, shiftOf, slotAt } from "@reemoat/ui";
import type { ViewPreferences } from "@reemoat/protocol";
import { check } from "./webcheck.env.js";
import { srcFile, srcFiles, stripComments } from "./webcheck.source.js";
import { KIND_NAME, noticeWords } from "../src/team/inbox.js";
import { BOX_WORD, boxOf, leadOf, lineOf, moreRows, rowWords } from "../src/team/inbox/words.js";
import { arranged, movedIn, steppedIn, untitledName } from "../src/team/views/arrange.js";
import { ViewsBox } from "../src/team/views/box.js";
import { demoViews } from "../src/team/views/demo.js";
import { VIEW_ICON, viewIcon } from "../src/team/views/icons.js";
import { BUILTIN } from "../src/team/views/places.js";
import { shelve } from "../src/team/projects/folders.js";
import { ordered, withShelf } from "../src/team/projects/order.js";

const source = (file: string): string => stripComments(srcFile(`team/${file}`));

process.stdout.write("\nthe inbox in the panel: one line a row, no segments\n");
{
  const row = { actor: null, docId: null, autopilotId: null, agentId: null, kind: null as string | null };
  check("a row's words say what, to what, when and whether it is unread", rowWords({ title: "Export a transcript", notice: "Builder finished it", more: "", ago: "2m ago", unread: true }), "Export a transcript: Builder finished it, 2m ago, unread");
  check("a failed or snoozed row's words are in them", [
    rowWords({ title: "T", notice: "The run failed", more: "Out of credit", ago: "1h ago", unread: false }),
    rowWords({ title: "T", notice: "Mentioned", more: "Until 9:00", ago: "now", unread: false }),
  ], ["T: The run failed (Out of credit), 1h ago", "T: Mentioned (Until 9:00), now"]);
  const kinds = Object.keys(KIND_NAME);
  check("every kind of notice has a lead: a task's mark first, then the maker's face, then a glyph of its kind", [
    kinds.every((kind) => leadOf({ ...row, kind }, true) === "status"),
    leadOf({ ...row, actor: { type: "agent", id: "a" } }, false),
    leadOf({ ...row, actor: { type: "user", id: "u" } }, false),
    leadOf({ ...row, actor: { type: "system", id: "s" }, docId: "d" }, false),
    leadOf({ ...row, docId: "d" }, false),
    leadOf({ ...row, autopilotId: "p" }, false),
    leadOf({ ...row, kind: "project_owner_joined" }, false),
    leadOf({ ...row, agentId: "g" }, false),
    leadOf({ ...row, kind: "mentioned" }, false),
  ], [true, "agent", "person", "document", "document", "autopilot", "project", "agent-waiting", "task"]);
  const bare = { docId: null, autopilotId: null, kind: "app_request" };
  check("a row with a title of its own keeps it; one that is only a name says what happened", [
    lineOf({ ...bare, title: "Courier" }, false, "Courier asks for issues"),
    lineOf({ ...bare, kind: "quick_task_failed", title: "Scout" }, false, "Scout could not file your task"),
    lineOf({ ...bare, kind: "mentioned", title: "Export it" }, true, "x"),
    lineOf({ ...bare, docId: "d", title: "A document" }, false, "x"),
    lineOf({ ...bare, autopilotId: "p", title: "Weekly" }, false, "x"),
    lineOf({ ...bare, kind: "project_owner_joined", title: "Web" }, false, "x"),
  ], ["Courier asks for issues", "Scout could not file your task", "Export it", "A document", "Weekly", "Web"]);
  const names = { person: () => "Mira", agent: () => "Reviewer", status: () => "Done" } as never;
  const unnamed = Object.keys(KIND_NAME).flatMap((kind) =>
    [null, { type: "agent", id: "a" }].flatMap((actor) => {
      const line = lineOf({ ...bare, kind, title: "Reviewer" }, false, noticeWords({ kind, actor, details: {} } as never, names, "me"));
      return line.toLowerCase().includes("reviewer") ? [] : [`${kind}/${actor?.type ?? "none"}: ${line}`];
    }),
  );
  check("a line that is only the event's words always names who or what it is about", unnamed, []);
  check("the name stands in front where the words do not carry it", [lineOf({ ...bare, kind: "agent_approval", title: "Reviewer" }, false, "Waits for you to accept what it was given"), lineOf({ ...bare, kind: "quick_task_failed", title: "Scout" }, false, "The task you asked for was not filed")], ["Reviewer waits for you to accept what it was given", "Scout: The task you asked for was not filed"]);
  check("the three boxes are named", [BOX_WORD.inbox, BOX_WORD.snoozed, BOX_WORD.archive], ["Inbox", "Snoozed", "Archive"]);
  const seen = (now: Partial<Parameters<typeof moreRows>[0]>): string[] =>
    moreRows({ onPage: false, box: "inbox", loaded: true, anyUnread: true, anyRead: true, none: false, ...now }).map((row) => (row.kind === "line" ? "-" : `${row.label}${row.disabled ? " (off)" : ""}`));
  const full = ["Open the inbox page", "-", "Mark all read", "-", "Archive read", "Archive finished", "Archive all"];
  check("the menu's rows are the same in every box and state, and what cannot be done is off, never absent", [
    seen({}),
    seen({ box: "snoozed" }).map((one) => one.replace(" (off)", "")),
    seen({ box: "archive" }).map((one) => one.replace(" (off)", "")),
    seen({ loaded: false, none: true, anyUnread: false, anyRead: false }).map((one) => one.replace(" (off)", "")),
    seen({ onPage: true }).map((one) => one.replace(" (off)", "")),
  ], [full, full, full, full, full.slice(2)]);
  check("empty, read-only and other boxes switch the acts off", [
    seen({ none: true, anyUnread: false, anyRead: false }).slice(2),
    seen({ anyUnread: false }).slice(2, 3),
    seen({ box: "archive" }).slice(2),
    seen({ loaded: false }).slice(2),
  ], [
    ["Mark all read (off)", "-", "Archive read (off)", "Archive finished (off)", "Archive all (off)"],
    ["Mark all read (off)"],
    ["Mark all read (off)", "-", "Archive read (off)", "Archive finished (off)", "Archive all (off)"],
    ["Mark all read (off)", "-", "Archive read (off)", "Archive finished (off)", "Archive all (off)"],
  ]);
  check("the address names the box, and anything else is the inbox", [boxOf("snoozed"), boxOf("archive"), boxOf(null), boxOf("x")], ["snoozed", "archive", "inbox", "inbox"]);
  const list = source("inbox/InboxList.tsx");
  const choices = srcFile("../../ui/src/Choices.tsx");
  const panelBody = /export function InboxPanel[\s\S]*?\n}\n/.exec(list)?.[0] ?? "";
  check("the panel draws the switch with no condition on hover, box or page; the page draws the same two parts", [
    panelBody.includes("<InboxSwitch box={box} onBox={choose} onPage={onPage} />"), /\{[^}]*(box|onPage|unread)[^}]*&&\s*<InboxSwitch/.test(panelBody), /(box|onPage|open)\s*\?[^:]*<InboxSwitch/.test(panelBody),
    source("inbox/InboxPage.tsx").includes("<InboxChoices") && source("inbox/InboxPage.tsx").includes("<InboxMore box={box} onPage />"),
    /hover|group-/.test(srcFile("../../ui/src/Choices.tsx").replace(/hover:text-fg/g, "")),
  ], [true, false, false, true, false]);
  check("the unread number is in the name of Inbox, and drawn where Display says so", [source("inbox/InboxSwitch.tsx").includes("unread`"), source("inbox/InboxSwitch.tsx").includes("figure: count ? unread : 0")], [true, true]);
  check("every choice has an icon and a name; the chosen opens into its name over 220 ms, at once under reduced motion; pressing it does nothing", [
    choices.includes("icon: IconType;"), choices.includes("aria-label={item.name ?? item.label}"), choices.includes("duration-260"), choices.includes("motion-reduce:transition-none"), choices.includes("if (!chosen) onPress();"),
    source("inbox/InboxSwitch.tsx").includes("icon: Inbox") && source("inbox/InboxSwitch.tsx").includes("icon: Clock") && source("inbox/InboxSwitch.tsx").includes("icon: Archive"),
  ], [true, true, true, true, true, true]);
  check("no segments in the inbox, the panel or the page", [list.includes("<Segments"), source("inbox/InboxPage.tsx").includes("Segments")], [false, false]);
  check("the panel shows as many rows as Display says, then Show N more and Show less", [/`Show \$\{\w+\.length - limit\} more`/.test(list), list.includes('"Show less"')], [true, true]);
  check("the panel row carries no time, excerpt or Try again; the page row keeps them", [/function InboxPanelRow[\s\S]*?\n}\n/.exec(list)?.[0].match(/Try again|ago\(row\.at\)\}|excerpt/g) ?? [], /function InboxPageRow[\s\S]*?\n}\n/.exec(list)?.[0].includes("Try again")], [[], true]);
}

process.stdout.write("\nthe panel's views and projects: moved by hand, in the person's own order\n");
{
  const prefs = (order: string[], hidden: string[] = [], projects: string[] = []): ViewPreferences => ({ order, hidden, projects });
  check("views stand in the person's order, an id nobody holds is ignored and the new ones follow", arranged(["all", "mine", "v1", "v2"], prefs(["v2", "ghost", "all"])), ["v2", "all", "mine", "v1"]);
  check("a step moves one place and stops at the ends", [steppedIn(["a", "b", "c"], "b", -1), steppedIn(["a", "b", "c"], "a", -1), steppedIn(["a", "b", "c"], "c", 1), movedIn(["a", "b", "c"], 0, 2)], [["b", "a", "c"], ["a", "b", "c"], ["a", "b", "c"], ["b", "c", "a"]]);
  check("Untitled view, then 2, then the first free number", [untitledName([]), untitledName(["Untitled view"]), untitledName(["Untitled view", "Untitled view 2"]), untitledName(["Untitled view", "Untitled view 3"])], ["Untitled view", "Untitled view 2", "Untitled view 3", "Untitled view 2"]);
  check("each built-in view has its own icon, a saved one has another", [new Set(BUILTIN.map((id) => VIEW_ICON[id])).size, BUILTIN.map((id) => viewIcon(id) === viewIcon("v_x")).includes(true)], [4, false]);
  const centres = [20, 60, 100, 140];
  const project = (id: string, folderId: string | null = null): { id: string; name: string; folderId: string | null } => ({ id, name: id, folderId });
  const all = [project("a"), project("b"), project("c"), project("d", "f"), project("e", "f")];
  check("projects follow the order, what is not in it stands after, by name", ordered(all, ["c", "ghost", "a"]).map((one) => one.id), ["c", "a", "b", "d", "e"]);
  const shelf = shelve([{ id: "f", name: "F", parentId: null } as never], all as never);
  check("inside a folder the order is the person's too, and a project in no folder is its own shelf", [ordered(shelf.folders[0]!.projects, ["e", "a"]).map((one) => one.id), ordered(shelf.projects, ["e", "c", "a"]).map((one) => one.id)], [["e", "d"], ["c", "a", "b"]]);
  check("moving inside a shelf puts it first and keeps what the others had", [withShelf(["x", "a", "y", "b"], ["b", "a"]), withShelf([], ["b", "a"]), withShelf(["a"], ["a"])], [["b", "a", "x", "y"], ["b", "a"], ["a"]]);
  check("a dragged row takes the slot its centre is in", [slotAt(centres, 0, 20), slotAt(centres, 0, 110), slotAt(centres, 3, 10), slotAt(centres, 1, 500)], [0, 2, 0, 3]);
  check("the others make room on the right side of it", [0, 1, 2, 3].map((index) => shiftOf(index, 0, 2, 40)), [0, -40, -40, 0]);
  check("and the other way", [0, 1, 2, 3].map((index) => shiftOf(index, 3, 1, 40)), [0, 40, 40, 0]);
  check("near an edge the scroller moves by itself, faster the nearer, and not in the middle", [scrollStep(100, 0, 400), scrollStep(20, 0, 400) < 0, scrollStep(0, 0, 400) < scrollStep(20, 0, 400), scrollStep(399, 0, 400) > scrollStep(380, 0, 400), scrollStep(390, 0, 400) > 0], [0, true, true, true, true]);
  check("what the scroller has moved is counted into the slot, so a wheel keeps the row under the pointer", [carriedSlot(centres, 0, 40, 0), carriedSlot(centres, 0, 40, 80), carriedSlot(centres, 3, -40, -80)], [0, 2, 0]);
  const folder = source("projects/FolderTree.tsx");
  const reorderSource = stripComments(readFileSync(new URL("../../ui/src/reorder.ts", import.meta.url), "utf8"));
  check("a drag folds what stands under the rows first, measures after, and never scrolls past the content it began with or past what can be reached", [reorderSource.includes("flushSync(() => setCarrying(true))"), reorderSource.includes("maxTop"), reorderSource.includes("low > edge.bottom"), reorderSource.includes("high < edge.top")], [true, true, true, true]);
  const side = source("shell/SidePanel.tsx");
  check("a carried project folds nothing, and it says where it goes in place of its count and acts", [!folder.includes("folds: true"), side.includes("heldOver"), stripComments(readFileSync(new URL("../../ui/src/Panel.tsx", import.meta.url), "utf8")).includes("group-data-[dragging]/row:hidden")], [true, true, true]);
  check("the panel has no Manage rows, no Needs attention, no Working now section, no HTML5 drag of a project", [
    side.includes("Manage projects"), side.includes("Manage views"), side.includes("Needs attention"), side.includes('title="Working now"'), side.includes("draggedProject"),
  ], [false, false, false, false, false]);
  check("the heads carry the plus and the quiet last rows lead to the pages", [
    side.includes('label="New view"'), side.includes('"New project"') && side.includes('"New folder"'), side.includes('label={arranging ? "Done" : "All views"}'), side.includes('label="All projects"'),
  ], [true, true, true, true]);
  check("a view's menu holds the acts in the contract's order, delete last after a line", /"Edit view"[\s\S]*"Rename"[\s\S]*"Duplicate"[\s\S]*"Copy link"[\s\S]*"Visible to"[\s\S]*"Move up"[\s\S]*"Move down"[\s\S]*label: "Hide"[\s\S]*kind: "line"[\s\S]*Delete view…/.test(source("views/viewMenu.tsx")), true);
  check("a right press opens the row's own dots, by one way of the kit", [/contextmenu/.test(readFileSync(new URL("../../ui/src/rowMenu.ts", import.meta.url), "utf8")), srcFiles().filter((file) => file.startsWith("team/") && file !== "team/board/drag.ts" && /addEventListener\("contextmenu"/.test(srcFile(file)))], [true, []]);
  check("pinned holds tasks and projects only", [source("views/Pinned.tsx").includes('pin.type === "view"'), source("views/Pinned.tsx").includes("GripVertical")], [true, false]);
  check("views are arranged in the panel itself: dots in the icon's place, a closed eye and not a struck one, hidden views in their own places", [
    side.includes("grip:"), side.includes("eye: {"), /EyeClosed/.test(side + stripComments(readFileSync(new URL("../../ui/src/Panel.tsx", import.meta.url), "utf8"))), /EyeOff/.test(side), steppedIn(["all", "mine", "working"], "working", -1),
  ], [true, true, true, false, ["all", "working", "mine"]]);
  check("the agent's row says it is working by a dot and in its name", /tone="live"[\s\S]*, working/.test(side), true);
}

process.stdout.write("\nthe box behind them\n");
{
  const held: { order: string[]; hidden: string[]; projects?: string[] } = { order: [], hidden: [] };
  const saved: ViewPreferences[] = [];
  const api = demoViews("me", [], () => {});
  const box = ViewsBox.create({
    api: { ...api, preferences: async () => held as ViewPreferences, savePreferences: async (w, next) => (saved.push(next), api.savePreferences(w, next)) },
    workspace: () => "w",
    refused: () => {},
    signedOut: () => {},
    storage: null,
  });
  await box.loadPreferences();
  check("a server that knows no projects reads as none", box.get().preferences.projects, []);
  await box.load();
  const first = await box.newView();
  const second = await box.newView();
  check("a new view is private, of the default look, and named one after another", [first?.name, second?.name, first?.visibility, first?.definition.layout], ["Untitled view", "Untitled view 2", "private", "board"]);
  await box.arrange({ projects: ["p2", "p1"] });
  await box.arrange({ order: ["mine"] });
  check("putting one list in order leaves the other", [saved[1]?.projects, saved[1]?.order], [["p2", "p1"], ["mine"]]);
  const sent = await api.savePreferences("w", { order: ["x"], hidden: [] } as unknown as ViewPreferences);
  check("the stand-in keeps the projects an older page did not send", sent.projects, ["p2", "p1"]);
}
