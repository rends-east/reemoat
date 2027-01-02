import { DEFAULT_DEFINITION, applyView, effectiveDefinition, propField, propId, type ViewDefinition } from "@reemoat/protocol";
import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const { archived, fieldsOf, linkWords, living, propertyOf, typed, valueWords } = await import("../src/team/properties/model.js");

const { applyEvent } = await import("../src/team/apply.js");

const source = (file: string): string => stripComments(srcFile(`team/${file}`));
const one = (id: string, type: string, more: object = {}): any => ({ id, name: id, type, options: [], position: 0, archived: false, ...more });
const severity = one("sev", "select", { position: 1, options: [{ id: "low", name: "Low", color: "gray" }, { id: "high", name: "High", color: "red" }] });
const size = one("size", "number", { position: 0 });
const old = one("old", "text", { archived: true });
const all = [severity, old, size];

process.stdout.write("\nthe team page: a workspace's own properties\n");
{
  check("the living stand in their order, the archived apart", [living(all).map((p) => p.id), archived(all).map((p) => p.id)], [["size", "sev"], ["old"]]);
  check("a field names a living one only", [propertyOf(all, propField("sev"))?.id, propertyOf(all, propField("old")) ?? null, propertyOf(all, "status") ?? null, propId("status")], ["sev", null, null, null]);
  check("only some kinds may group", fieldsOf(all, ["select"]), [propField("sev")]);
  const members = [{ userId: "u1", name: "", email: "ana@example.com" }] as any;
  const words = (p: any, value: any): string => valueWords(p, value, members, "2026-12-28");
  check("a value is told in words", [words(severity, "high"), words(severity, "gone"), words(one("b", "checkbox"), false), words(one("p", "person"), "u1"), words(one("p", "person"), "u9"), words(one("l", "link"), "https://example.com/a/")], ["High", "Unknown", "No", "ana@example.com", "Somebody", "example.com/a"]);
  check("a link keeps what is after its host", linkWords("http://example.com/"), "example.com");
  check("what is typed is judged before it is sent", [typed(size, " 3,5 "), typed(size, ""), typed(size, "many").ok, typed(one("l", "link"), "javascript:alert(1)").ok, typed(one("l", "link"), "https://a.example").ok], [{ ok: true, value: 3.5 }, { ok: true, value: null }, false, false, true]);
}

process.stdout.write("\nthe team page: a view by a property\n");
{
  const task = (id: string, properties: object): any => ({ id, number: 1, title: id, status: "todo", priority: "none", agentId: null, personId: null, projectId: null, parentId: null, createdBy: "me", createdAt: 1, updatedAt: 1, startOn: null, dueOn: null, position: 0, labelIds: [], waiting: false, run: null, properties });
  const tasks = [task("a", { sev: "high", size: 1 }), task("b", { sev: "low", size: 10 }), task("c", {})];
  const context: any = { me: "me", myAgents: [], projects: [], subscribed: [], unread: [], today: "2026-12-28", tz: "UTC", properties: all };
  const view = (more: Partial<ViewDefinition>): ReturnType<typeof applyView> => applyView(tasks, { ...DEFAULT_DEFINITION, filter: { match: "all", rules: [] }, ...more }, context);
  const board = view({ group: propField("sev") } as Partial<ViewDefinition>);
  check("the columns are its choices in their order, then those without", board.groups.map((g) => [g.key, g.tasks.map((t) => t.id)]), [["low", ["b"]], ["high", ["a"]], ["none", ["c"]]]);
  const sorted = (dir: "asc" | "desc"): string => view({ sort: { key: propField("size"), dir } } as Partial<ViewDefinition>).tasks.map((t) => t.id).join("");
  check("a number sorts as a number, and those without come last either way", [sorted("asc"), sorted("desc")], ["abc", "bac"]);
  const kept = (values: unknown[], not = false, field = "sev"): string => view({ filter: { match: "all", rules: [{ field: propField(field), values, ...(not && { not }) }] } } as Partial<ViewDefinition>).tasks.map((t) => t.id).sort().join("");
  check("a filter is any of its values, none of them, or none at all", [kept(["high"]), kept(["high"], true), kept(["none"]), kept([{ from: "2", to: "" }], false, "size")], ["a", "bc", "c", "b"]);
  const broken = { ...DEFAULT_DEFINITION, group: propField("old"), sort: { key: propField("gone"), dir: "asc" } } as ViewDefinition;
  check("a view by an archived one falls back and is not lost", [effectiveDefinition(broken, all).group, effectiveDefinition(broken, all).sort.key, broken.group], ["status", "manual", propField("old")]);
  check("the page tells the pass what properties there are", /properties/.test(source("views/context.ts")), true);
  const held = { properties: [{ ...severity, tasks: 4, options: severity.options.map((o: any) => ({ ...o, tasks: 2 })) }, old] } as never;
  const told = (kind: string, data: unknown): any => applyEvent(held, { seq: 1, kind, data } as never);
  const renamed = told("property.changed", { ...severity, name: "Urgency" }).patch.properties[0];
  check("a change from elsewhere is taken up and the counts last read stay", [renamed.name, renamed.tasks, renamed.options[1].tasks], ["Urgency", 4, 2]);
  check("one brought back has its tasks read again, one deleted goes", [told("property.changed", { ...old, archived: false }).reread, told("property.changed", severity).reread ?? null, told("property.deleted", { id: "old" }).patch.properties.length], [true, null, 1]);
}
