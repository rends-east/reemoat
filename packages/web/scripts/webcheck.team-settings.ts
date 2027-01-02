import { check } from "./webcheck.env.js";
import { srcFile, srcFiles } from "./webcheck.source.js";

const { parseRoute, moved, href, nameAddresses } = await import("../src/team/route.js");
const { SECTIONS, sectionsFor, resolveSection, lockedFor } = await import("../src/team/settings/sections.js");
const { ENTRIES, searchSettings } = await import("../src/team/settings/searchIndex.js");

process.stdout.write("\nthe team page: the settings' addresses\n");
{
  nameAddresses(null);
  const old = ["settings/account", "settings/server", "settings/limits", "team/tools", "team/tools/srv_1", "team/tools/new", "team/processes", "team/processes/prc_1", "w/acme/settings/account"];
  const led = old.map((one) => parseRoute(`#/${one}`));
  check("every old address leads to a section", led.map((one) => [one.section, one.page, one.id]), [
    ["settings", "profile", null], ["settings", "people", null], ["settings", "limits", null], ["settings", "mcp", null], ["settings", "mcp", "srv_1"], ["settings", "mcp", "new"],
    ["settings", "processes", null], ["settings", "processes", "prc_1"], ["settings", "profile", null],
  ]);
  check("no section's own address is taken for an old one", SECTIONS.filter((one) => moved(`settings/${one.id}`) !== `settings/${one.id}`), []);
  check("and each of those exists", led.filter((one) => !SECTIONS.some((section) => section.id === one.page)), []);
  check("the workspace of an old address is kept", moved("w/acme/team/tools/x"), "w/acme/settings/mcp/x");
  check("a page that stayed is left alone", ["team/apps/srv_1", "team/skills", "work/processes"].map(moved), ["team/apps/srv_1", "team/skills", "work/processes"]);
  check("links go to the new places", [href.account, href.server, href.processes, href.process("p"), href.tool("t"), href.apps], ["#/settings/profile", "#/settings/people", "#/settings/processes", "#/settings/processes/p", "#/settings/mcp/t", "#/team/apps"]);
}

process.stdout.write("\nthe team page: who sees which section\n");
{
  const ids = (role: "owner" | "admin" | "member" | "guest" | undefined, admin = false): string[] => sectionsFor({ role, admin }).map((one) => one.id);
  const personal = ["profile", "preferences", "appearance", "notifications", "shortcuts", "access"];
  const inside = [...personal, "general", "members", "limits", "processes", "labels", "quick-actions", "code", "messaging", "mcp"];
  check("an owner, an admin and a member see the workspace's", [ids("owner"), ids("admin"), ids("member")], [inside, inside, inside]);
  check("a guest sees Personal only", ids("guest"), personal);
  check("the server's admin has This server too", ids("member", true), [...inside, "people", "server-settings"]);
  check("without a workspace only what is one's own", [ids(undefined), ids(undefined, true)], [personal.filter((one) => one !== "notifications"), personal.filter((one) => one !== "notifications")]);
  check("a member meets a lock where only admins change", SECTIONS.filter((one) => lockedFor(one, "member")).map((one) => one.id), ["general", "members", "limits", "code", "mcp"]);
  check("and an owner none", SECTIONS.filter((one) => lockedFor(one, "owner")), []);
  const at = (asked: string, stored: string | null, role: "guest" | "member"): string => resolveSection(asked, stored, { role, admin: false }).id;
  check("the last one used, else the first; never one that is not allowed", [at("", "labels", "member"), at("", null, "member"), at("general", null, "guest"), at("nothing", "labels", "member")], ["labels", "profile", "profile", "profile"]);
}

process.stdout.write("\nthe team page: the search of the settings\n");
{
  const sources = srcFiles().filter((one) => one.startsWith("team/")).map((one) => srcFile(one)).join("\n");
  check("every entry leads to a section that exists", ENTRIES.filter((one) => !SECTIONS.some((section) => section.id === one.section)), []);
  check("and its title is drawn somewhere", ENTRIES.filter((one) => !sources.includes(`"${one.title}"`)).map((one) => one.title), []);
  const found = (query: string, role: "owner" | "guest" | undefined, admin = false): string[] => searchSettings(query, { role, admin }, "Acme").map((one) => `${one.section}:${one.title}`);
  check("a setting is found by its words", found("quiet", "owner"), ["limits:Quiet hours"]);
  check("with where it stands", searchSettings("prefix", { role: "owner", admin: false }, "Acme").map((one) => one.path), ["Acme › General"]);
  check("only what may be opened", [found("quiet", "guest"), found("people", "owner").filter((one) => one.startsWith("people:")), found("people", "owner", true).includes("people:People"), found("task prefix", undefined)], [[], [], true, []]);
  check("a guest is offered the keys alone", [found("connected programs", "guest"), found("api keys", "guest")], [[], ["access:API keys"]]);
  check("nothing typed finds nothing", found("  ", "owner"), []);
  check("nothing says it is coming", srcFiles().filter((one) => one.startsWith("team/settings/") && /coming soon|\bcoming\b/i.test(srcFile(one))), []);
}

process.stdout.write("\nthe team page: a person's preferences\n");
{
  const { DEFAULT_PREFS, opensAs, readPrefs, tasksAreDefault, tasksReset } = await import("../src/team/prefs.js");
  check("nothing, or nonsense, stored is the defaults", [null, "", "{", "[1]", '{"images":7,"timeZone":"Mars/Base","createFields":3}'].map((raw) => JSON.stringify(readPrefs(raw)) === JSON.stringify(DEFAULT_PREFS)), [true, true, true, true, true]);
  const read = readPrefs('{"timeZone":"Asia/Tbilisi","images":"full","createFields":{"due":true,"status":"no"}}');
  check("what is understood is kept", [read.timeZone, read.images, read.createFields.due, read.createFields.status, read.foldLong], ["Asia/Tbilisi", "full", true, true, true]);
  const side = { ...DEFAULT_PREFS, openTask: "side" as const, foldLong: false };
  check("Shift takes the other way", [opensAs(DEFAULT_PREFS, false), opensAs(DEFAULT_PREFS, true), opensAs(side, false), opensAs(side, true)], ["full", "side", "side", "full"]);
  check("a reset touches the tasks alone", [tasksAreDefault(side), tasksAreDefault(tasksReset(side)), tasksReset(side).foldLong], [false, true, false]);
}
