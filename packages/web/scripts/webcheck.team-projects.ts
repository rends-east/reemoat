import { readFileSync } from "node:fs";
import { TEAM_STATUS_ICONS } from "@reemoat/protocol";
import { check } from "./webcheck.env.js";
const { refProblem } = await import("../src/team/git/model.js");
const { statusOfStep } = await import("../src/team/processes/model.js");
const { ICON_NAME, STATUS_ICONS } = await import("../src/team/statuses.js");

const { pressed, readSort, sorted, writeSort } = await import("../src/team/projects/sort.js");
const { arranged, readOpen, readShut, writeOpen } = await import("../src/team/projects/folders.js");
const { offered, pickable } = await import("../src/team/projects/words.js");
const { presetOf } = await import("../src/team/board/here.js");
const { hasTaskDraft, projectDraftKey, readDraft, taskDraftKey, writeDraft } = await import("../src/team/board/draft.js");
const { EMOJI_ALL, findEmoji } = await import("../src/team/emoji/names.js");

const project = (id: string, more: object = {}): any => ({ id, name: id, status: "planned", priority: "none", leadType: null, leadId: null, startOn: null, dueOn: null, archived: false, folderId: null, progress: { total: 0, done: 0, cancelled: 0 }, ...more });
const ids = (all: { id: string }[]): string => all.map((one) => one.id).join("");
const shelf = (): Storage => {
  const held = new Map<string, string>();
  return { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => void held.set(key, value), removeItem: (key: string) => void held.delete(key) } as unknown as Storage;
};

process.stdout.write("\nthe team page: the list of projects\n");
{
  const all = [
    project("a", { dueOn: "2026-05-02", priority: "low", leadId: "x", progress: { total: 4, done: 1, cancelled: 0 } }),
    project("b"),
    project("c", { dueOn: "2026-05-01", priority: "urgent", leadId: "y", progress: { total: 3, done: 1, cancelled: 2 } }),
    project("d"),
  ];
  const lead = (one: any): string | null => one.leadId;
  const by = (key: string, turned: boolean): string => ids(sorted(all, { by: key, turned } as never, lead));
  check("a head sorts, turns round, and gives the person's own order back", [pressed(null, "name"), pressed({ by: "name", turned: false }, "name"), pressed({ by: "name", turned: true }, "name"), pressed({ by: "name", turned: true }, "lead")], [
    { by: "name", turned: false }, { by: "name", turned: true }, null, { by: "lead", turned: false },
  ]);
  check("what has no date, lead, priority or task stands last either way, in the person's order", ["dates", "lead", "priority", "progress"].map((key) => [by(key, false), by(key, true)]), [["cabd", "acbd"], ["acbd", "cabd"], ["cabd", "acbd"], ["acbd", "cabd"]]);
  check("with no head pressed the order is the person's", ids(sorted(all, null, lead)), "abcd");
  const kept = shelf();
  writeSort(kept, { by: "dates", turned: true });
  check("the order is remembered, and nonsense is none", [readSort(kept), readSort({ getItem: () => '{"by":"colour"}' }), readSort({ getItem: () => "{" }), readSort(null)], [{ by: "dates", turned: true }, null, null, null]);
  const folders = [{ id: "f", name: "F", parentId: null }, { id: "g", name: "G", parentId: "f" }] as never;
  check("one order everywhere: folders first, then as the person put them", ids(arranged(folders, [project("x"), project("y"), project("z", { folderId: "f" }), project("w", { folderId: "g" })], ["y", "x"])), "wzyx");
  writeOpen(kept, "w1", ["a"]);
  check("projects are shut until opened, by workspace, and apart from the folders", [readOpen(kept, "w1"), readOpen(kept, "w2"), readShut(kept, "w1")], [["a"], [], []]);
  const some = [project("a"), project("b", { status: "completed" }), project("c", { status: "cancelled" }), project("d", { archived: true }), project("e", { status: "paused" })];
  check("new work goes to no closed one, but the one it is in stays named", [ids(offered(some, null)), ids(offered(some, "b")), pickable(some, "d").map((one) => one.value).join("")], ["ae", "abe", "ade"]);
}

process.stdout.write("\nthe team page: what a place gives a new task\n");
{
  const projects = [{ id: "p", archived: false }, { id: "old", archived: true }];
  const views = [{ id: "v", scope: "project", projectId: "p" }, { id: "u", scope: "workspace", projectId: null }];
  const at = (page: string, id: string | null, section = "work"): unknown => presetOf({ section, page, id } as never, views, projects).projectId ?? null;
  check("every tab of a project and a saved view of it give the project", [at("projects", "p"), at("of", "p"), at("views", "v")], ["p", "p", "p"]);
  check("no other place does, nor an archived one", [at("views", "u"), at("projects", null), at("of", "old"), at("of", "gone"), at("task", "p"), at("projects", "p", "settings")], [null, null, null, null, null, null]);
}

process.stdout.write("\nthe team page: a draft outlives its window\n");
{
  const before = (globalThis as any).window;
  (globalThis as any).window = { ...before, localStorage: shelf() };
  writeDraft(taskDraftKey("w1", "me"), { title: "half" });
  check("by workspace and person, and a task's apart from a project's", [hasTaskDraft("w1", "me"), hasTaskDraft("w2", "me"), hasTaskDraft("w1", "you"), readDraft(projectDraftKey("w1", "me")), readDraft(taskDraftKey("w1", "me"))], [true, false, false, null, { title: "half" }]);
  writeDraft(taskDraftKey("w1", "me"), null);
  check("and gone once made", hasTaskDraft("w1", "me"), false);
  (globalThis as any).window = before;
}

process.stdout.write("\nthe team page: the one emoji picker\n");
{
  const all = EMOJI_ALL.map((each) => each.emoji);
  const one = (text: string): boolean => [...new Intl.Segmenter().segment(text)].length === 1 && /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u.test(text);
  check("each is one emoji the server takes, and none stands twice", [all.filter((each) => !one(each)), all.length - new Set(all).size, all.length >= 200], [[], 0, true]);
  const found = (text: string): string[] => findEmoji(text).map((each) => each.emoji);
  check("found by English and Russian words", [found("rocket").includes("🚀"), found("ракета").includes("🚀"), found("Шестерёнка").includes("⚙️"), found("qwxz").length], [true, true, true, 0]);
}

process.stdout.write("\nthe team page: a branch, a status's shape and a step\n");
{
  const fine = ["main", "release/2.x", "v1.0.3", "9f2c1ab"].map(refProblem);
  const wrong = ["-x", "a..b", "a b", "x".repeat(400), "a~1", "a:b"].map((one) => refProblem(one) !== null);
  check("a branch is checked while it is typed", [fine, wrong], [[null, null, null, null], Array(6).fill(true)]);
  check("the shapes are the server's, each with a word", [[...STATUS_ICONS], Object.keys(ICON_NAME)], [[...TEAM_STATUS_ICONS], [...TEAM_STATUS_ICONS]]);
  const unsaved = statusOfStep([], { status: "", newStatus: { name: "Reading", category: "started", color: "teal", icon: "quarter", description: "", parking: false } } as never);
  check("a step not saved yet is drawn as it will be", [unsaved.name, unsaved.icon, unsaved.color], ["Reading", "quarter", "teal"]);
  const source = (name: string): string => readFileSync(new URL(`../src/team/processes/${name}`, import.meta.url), "utf8");
  check("the project's pane and the settings change a step by one form", ["ProcessPane.tsx", "ProcessEditor.tsx"].map((name) => source(name).includes("<StepForm")), [true, true]);
}

process.stdout.write("\nthe team page: folders\n");
{
  const { EMPTY_FIELDS, createInput, patchOf } = await import("../src/team/agents/model.js");
  const { runShape } = await import("../src/team/task/feed.js");
  const fields = { ...EMPTY_FIELDS, name: "A", machineId: "m", harness: "claude" };
  const access = { mode: "all" } as never;
  const sent = createInput(fields, access) as unknown as Record<string, unknown>;
  check("a new agent says nothing of a folder unless one was chosen", ["cwd" in sent, "mode" in sent, createInput({ ...fields, cwd: " /srv/a " }, access).cwd], [false, false, "/srv/a"]);
  check("one for each task takes the folder off", patchOf({ ...fields, cwd: "/srv/a" }, { cwd: "" }).cwd, null);
  const run = (repositories: unknown): never => ({ status: "succeeded", text: "", error: null, handover: null, repositories }) as never;
  const one = { repository: "h/a/b", branch: "x", commits: 0, pushed: true, uncommitted: false };
  check("commits and uncommitted files put no line in the feed", [{ ...one, commits: 2 }, { ...one, uncommitted: true }].flatMap((left) => [runShape(run([left]), true), runShape(run([left]), false)]), ["none", "quiet", "none", "quiet"]);
}

process.stdout.write("\nthe team page: an agent written in a conversation\n");
{
  const { toolTitle } = await import("../src/team/steps.js");
  const spelt = ["mcp__reemoat__agent_draft", "mcp.reemoat.agent_draft", "reemoat: agent_draft", "reemoat__agent_draft", "reemoat_agent_draft"];
  check("a tool of our own reads as words, however its server is spelt", spelt.flatMap((one) => [toolTitle(one), toolTitle(one, true)]), spelt.flatMap(() => ["Filling in the draft", "Filled in the draft"]));
  const others = ["mcp__other__send_file", "send_file", "Read src/app.ts", "git status", ""];
  check("another's tool and a plain title stay as they are", others.map((one) => toolTitle(one)), others);
}
{
  const { draftOf, formOf, heard } = await import("../src/team/agents/builder.js");
  const { EMPTY_FIELDS } = await import("../src/team/agents/model.js");
  const { written } = await import("../src/team/agents/new/formDraft.js");
  const form = formOf({ fields: { name: "Mine", description: "d" } }, { ...EMPTY_FIELDS, machineId: "m", harness: "claude" });
  const told = { name: "Theirs", instructions: "Read all of it.", skills: ["s1"] };
  const free = heard(form, told, null);
  check("what the chat drafted stands in the form at once, the rest as it was", [free.form.fields.name, free.form.fields.instructions, free.form.skills, free.form.fields.description, free.changed.sort()], ["Theirs", "Read all of it.", ["s1"], "d", ["instructions", "name", "skills"]]);
  const busy = heard(form, told, "name");
  check("a field being written in is not taken from under the cursor", [busy.form.fields.name, busy.waiting, busy.changed.includes("name"), busy.form.fields.instructions], ["Mine", { name: "Theirs" }, false, "Read all of it."]);
  check("a change to what it is already is none", heard(free.form, told, null).changed, []);
  check("a value of the wrong kind leaves the form alone", heard(form, { name: 7, starters: "x", skills: null, access: 1 } as never, null).form, form);
  check("what is kept opens as it was", formOf(draftOf(free.form), form.fields), free.form);
  check("nobody else may start it until somebody says so", draftOf(form).fields?.access, { mode: "private" });
  const eager = { ...free.form, fields: { ...free.form.fields, effort: "high" } };
  check("the effort chosen for a new agent is kept with its draft and opens again", [draftOf(eager).fields?.effort, formOf(draftOf(eager), form.fields).fields.effort, "effort" in (draftOf(form).fields ?? {})], ["high", "high", false]);
  check("a machine and a picture alone are no draft", [written({ ...EMPTY_FIELDS, machineId: "m", harness: "claude", emoji: "🦊" }, []), written({ ...EMPTY_FIELDS, name: "A" }, []), written(EMPTY_FIELDS, ["s"])], [false, true, true]);
}

process.stdout.write("\nthe team page: a reply is a field, never a button that becomes one\n");
{
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { ReplyRest, ReplyRow } = await import("@reemoat/ui");
  const row = renderToStaticMarkup(createElement(ReplyRow, { face: "R", field: createElement(ReplyRest, { words: "Leave a reply…", onFocus: () => undefined }), acts: "acts", onPress: () => undefined }));
  check("before its editor is made the foot is a text box, and none of it a button", [/role="textbox"/.test(row), /tabindex="0"/i.test(row), /<button/.test(row)], [true, true, false]);
  check("the acts keep their room while they are not shown", [/ invisible /.test(row), /hidden(?!:)/.test(row.replace("empty:hidden", ""))], [true, false]);
}
