import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { check } from "./webcheck.env.js";

process.stdout.write("\nthe team page: what a form says, how it is put back, and what an empty page offers\n");

const root = new URL("../src/team/", import.meta.url).pathname;
const read = (path: string): string => readFileSync(join(root, path), "utf8");
const kit = (path: string): string => readFileSync(new URL(`../../ui/src/${path}`, import.meta.url), "utf8");
const files: string[] = [];
const walk = (dir: string): void => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (path.endsWith(".tsx") && !path.includes("/scene/")) files.push(path);
  }
};
walk(root);
const at = (path: string): string => path.slice(root.length);
{
  const asked = files.flatMap((path) => [...readFileSync(path, "utf8").matchAll(/placeholder="([^"]*)"/g)].map((one) => ({ path: at(path), words: one[1] ?? "" })));
  check("the sweep finds the empty fields", asked.length > 30, true);
  check("an empty field says what to write, never that it is required", asked.filter((one) => one.words === "Required" && !one.path.startsWith("messengers/")).map((one) => one.path), []);
  check("a name is asked for by the thing it names, and ends in the same sign", asked.filter((one) => /^Name th/.test(one.words) && !/^Name (this|the) [a-z ]+…$/.test(one.words)), []);
  check("every thing a person makes is asked to be named", ["agent", "squad", "skill", "app", "process", "action", "autopilot", "machine"].filter((word) => !files.some((path) => readFileSync(path, "utf8").includes(`"Name this ${word}…"`))), []);
}
{
  const FORMS = ["automation/AutopilotForm.tsx", "squads/NewSquad.tsx", "processes/ProcessEditor.tsx", "settings/QuickActionsSection.tsx", "settings/PropertiesSection.tsx", "skills/SkillPage.tsx", "agents/SettingsTab.tsx", "agents/ArgsTab.tsx", "agents/AccessTab.tsx", "apps/AppForm.tsx", "tools/ServerForm.tsx"];
  check("a form puts itself back and says so", FORMS.filter((path) => !/formReset\(/.test(read(path))), []);
  check("and offers neither Cancel nor Discard under it", FORMS.filter((path) => /cancel: \{ label: (?:[^,]*\? )?"(?:Cancel|Discard)"/.test(read(path)) || /cancel=\{\{ label: "(?:Cancel|Discard)"/.test(read(path))), []);
  check("what was put back can be taken again", /toast\("ok", "Form reset", \{ label: "Undo", onPress: undo \}\)/.test(read("parts.tsx")), true);
  const { dirty, restorer, reverted, setDraft, startNew } = await import("../src/team/processes/draft.js");
  type Draft = Parameters<typeof dirty>[0];
  const draft = (id: string, name: string): Draft => ({ w: "w", id, base: null, name, description: "", steps: [], origin: JSON.stringify(["old", "", []]) });
  check("a process is put back to what it was read as", [dirty(draft("a", "new")), reverted(draft("a", "new")).name, dirty(reverted(draft("a", "new")))], [true, "old", false]);
  const source = read("processes/draft.ts");
  check("and Undo never writes over another process", [/held\?\.w === one\.w && held\.id === one\.id/.test(source), /born === when/.test(source)], [true, true]);
  const back = restorer(draft("new", "mine"));
  startNew("w");
  check("nor throws when one has been started since", (back(), setDraft(null), true), true);
}
{
  const { joinTime, splitTime } = await import("../../ui/src/TimeWheels.js");
  check("a time is written by 24 hours", [joinTime(9, 0), joinTime(21, 5), splitTime("23:59")], ["09:00", "21:05", { hour: 23, minute: 59 }]);
  const { clockText, followHours, hours24 } = await import("../../ui/src/hours.js");
  const { DEFAULT_PREFS } = await import("../src/team/prefs.js");
  followHours(() => true);
  check("it is 24 hours unless a person says otherwise", [DEFAULT_PREFS.hours24, /hours24: flag\(held\["hours24"\], DEFAULT_PREFS\.hours24\)/.test(read("prefs.ts")), hours24()], [true, true, true]);
  check("one place writes a time, by what the person chose", [clockText(9, 0), clockText(21, 5), clockText(0, 0), (followHours(() => false), clockText(9, 0)), clockText(21, 5), clockText(0, 0), clockText(12, 30)], ["09:00", "21:05", "00:00", "9:00\u00a0AM", "9:05\u00a0PM", "12:00\u00a0AM", "12:30\u00a0PM"]);
  followHours(() => true);
  check("no screen has the browser's own time field, which follows nobody's choice", files.filter((file) => /type="time"/.test(readFileSync(file, "utf8"))).map(at), []);
  const days = kit("Toggles.tsx");
  check("days are small round signs at the row's right end, as large as a finger needs on a phone", [/justify-end/.test(days), /size-7/.test(days), /\[@media\(pointer:coarse\)\]:size-9/.test(days), /rounded-full/.test(days), /flex-1/.test(days)], [true, true, true, true, false]);
}
{
  const { firstOf, keepsForChat, NEED_AGENT, needAgentLine } = await import("../src/team/first.js");
  const facts = { writes: true, agents: 0, tasks: 0 };
  check("the button under a film does what the film shows", [firstOf("chat", facts), firstOf("chat", { ...facts, usable: 1 }), firstOf("working", facts), firstOf("agents", facts)], [
    { film: true, button: "Start a chat", opens: "agent" },
    { film: true, button: "Start a chat", opens: "pick" },
    { film: true, button: "Give an agent a task", opens: "task" },
    { film: true, button: "Create your first agent", opens: "agent" },
  ]);
  check("who may not write is offered no button", [firstOf("chat", { ...facts, writes: false }), firstOf("agents", { ...facts, writes: false }), firstOf("working", { ...facts, writes: false }).button], [{ film: false, button: null, opens: null }, { film: false, button: null, opens: null }, null]);
  check("with no agent a chat offers a ready one or one set up by hand, and says what the ready one waits for", [NEED_AGENT.title, NEED_AGENT.basic, NEED_AGENT.custom, needAgentLine([{ online: true }], { machine: "studio", runtime: "Claude Code" }).includes("runs on studio with Claude Code"), needAgentLine([], null).includes("you add a computer"), needAgentLine([{ online: false }], null).includes("is online")], ["You need an agent to chat with", "Create a basic agent", "Create a custom agent", true, true, true]);
  const { starterRuntime } = await import("../src/team/agents/new/create.js");
  const two = [{ id: "codex", name: "Codex" }, { id: "claude", name: "Claude Code" }] as Parameters<typeof starterRuntime>[0];
  check("the ready one runs on what is signed in, Claude Code first", [starterRuntime(two, null)?.id, starterRuntime(two, [{ id: "codex", loggedIn: true }] as unknown as Parameters<typeof starterRuntime>[1])?.id, starterRuntime([], null)], ["claude", "codex", undefined]);
  check("the chat waits while the agent or its machine is being made, and nowhere else", [keepsForChat({ section: "team", page: "agents", id: "new" }), keepsForChat({ section: "team", page: "machines", id: null }), keepsForChat({ section: "team", page: "agents", id: "a1" }), keepsForChat({ section: "work", page: "tasks", id: null })], [true, true, false, false]);
}
{
  const tree = read("docs/DocTree.tsx");
  check("Documents opens to everything, each place under its own heading with its own plus", [/SIDES = \["all", "workspace", "private"\]/.test(read("docs/hooks.ts")), /title=\{SIDE_LABEL\[visibility\]\}/.test(tree), /label=\{`New in \$\{SIDE_LABEL\[visibility\]\}`\}/.test(tree)], [true, true, true]);
  const page = read("docs/Landing.tsx");
  check("its page shows the place chosen, is called by it, and makes documents there", [/side === "all" \|\| doc\.visibility === side/.test(page), /side === "all" \? "All documents" : SIDE_NAME\[side\]/.test(page), /const place = folder\?\.visibility \?\? \(side === "all" \? "workspace" : side\);/.test(page), /visibility: place \}/.test(page)], [true, true, true, true]);
  const { trailHead } = await import("../src/team/docs/hooks.js");
  check("and the way back is called by the list it leads to", [trailHead("all", "private"), trailHead("workspace", "workspace"), trailHead("private", "private")], ["All documents", "Workspace", "Only me"]);
  check("the side panel is never so narrow that its strip is cut", /const PANEL_MIN = 216;/.test(read("shell/Shell.tsx")), true);
  check("it first opens wider than that, and a width somebody dragged is kept", [/export const PANEL_WIDTH = 268;/.test(read("shell/PageHeader.tsx")), /useStored\("reemoat\.team\.panelWidth", String\(PANEL_WIDTH\)\)/.test(read("shell/Shell.tsx"))], [true, true]);
  check("the signs of a strip stand as far apart at every width", [/gap-x-4/.test(kit("Choices.tsx")), /gap-x-2/.test(kit("Choices.tsx"))], [true, false]);
  check("rows under an empty page are as wide as its scene", [/data-empty-foot=""[^>]*\$\{width\}/.test(kit("Empty.tsx")), /foot=\{/.test(read("automation/WakeupList.tsx")), /foot=\{/.test(read("projects/ProjectsPage.tsx"))], [true, true, true]);
  const room = /const ROOM = (\d+);/.exec(kit("footRoom.ts"))?.[1];
  check("a long page's room at its foot is one number in both places", [room, kit("scroll.css").includes(`${Number(room) / 16}rem`)], ["60", true]);
}
{
  const panel = read("shell/SidePanel.tsx");
  check("Team's All has a page of its own, and every item of the strip leads to its page", [/section === "team" && page === ""\) return <TeamPage page="all" \/>/.test(read("App.tsx")), /\{ value: "all", label: "All", icon: LayoutGrid, href: pages\.all \}/.test(panel), /^ {4}go\(pages\[next\]\);$/m.test(panel)], [true, true, true]);
  check("ticks and radios are drawn by the kit alone, with round corners", [/--radius-box: 0\.3125rem;/.test(kit("tokens.css")), files.filter((file) => /accent-(?:current|brand)|type="(?:checkbox|radio)"(?![^>]*(?:CHECKBOX|className=\{))/.test(readFileSync(file, "utf8"))).map(at)], [true, []]);
  const blocks = /\[data-(?:blocks|law)\][^{}]*\{\s*row-gap: ([\d.]+)rem/.exec(kit("tokens.css"))?.[1];
  check("one gap stands between all blocks of a form, its title included", [blocks, /<Blocks>/.test(read("automation/AutopilotForm.tsx"))], ["2.375", true]);
  check("a form opened from a template has its name as a heading", [/named=\{editing === null && templateOf\(template\) !== undefined\}/.test(read("automation/AutopilotForm.tsx")), /<TitleField fixed=\{named\}/.test(read("automation/AutopilotFields.tsx"))], [true, true]);
  const waiting = await import("../src/team/chat/waiting.js");
  const box = (more: object) => ({ id: "m", name: "studio", mine: true, online: true, harnesses: ["claude"], ...more }) as never;
  check("the chat before a computer says what its agent waits for", [[], [box({ online: false })], [box({ harnesses: [] })], [box({ mine: false })], [box({})]].map((one) => waiting.needNotice(waiting.needOf(one as never), "Assistant")), [
    { text: "Assistant needs a computer to answer", act: "Add a machine" },
    { text: "Assistant answers when studio is online", act: null },
    { text: "Install a coding agent on studio so that Assistant can answer", act: "Set up an agent" },
    { text: "Assistant needs a computer to answer", act: "Add a machine" },
    null,
  ]);
  const held = waiting.freshWaiting(["a_old"], 1);
  const one = waiting.said(held, "Hello", "k1", 2);
  check("a message said twice under one key waits once", [waiting.said(one, "Hello", "k1", 3) === one, one.messages.length, waiting.waitingTitle(held), waiting.waitingTitle(one)], [true, 1, "New chat", "Hello"]);
  const ready = waiting.needOf([box({})] as never);
  check("looking at the chat makes no agent, a first message does", [waiting.makesNow({ ...held, atFirstWord: true }, ready, true), waiting.makesNow({ ...one, atFirstWord: true }, ready, false), waiting.makesNow(one, waiting.needOf([]), true), waiting.makesNow({ ...one, done: "h" }, ready, true)], [false, true, false, false]);
  const agent = (id: string) => ({ id, name: id, owner: { id: "u" }, online: true, machineId: "m", harness: "claude" }) as never;
  check("an empty waiting chat leaves for an agent of one's own, one with words stays", [waiting.goesAway(held, [agent("a_new")], "u"), waiting.goesAway(held, [agent("a_old")], "u"), waiting.goesAway(held, [agent("a_new")], "v"), waiting.goesAway(one, [agent("a_new")], "u")], [true, false, false, false]);
  check("what is kept badly is no chat, and a taken name counts on", [waiting.readWaiting("{"), waiting.readWaiting('{"at":1}'), waiting.assistantName([{ name: "Assistant" }] as never)], [null, null, "Assistant 2"]);
  check("signing out takes the waiting chat along", /wipeWaiting\(\);/.test(read("store.ts")), true);
  check("Ask an agent opens the chat itself, the Chat page the choice", [/askForAgent\(\) : atOnce/.test(read("chat/ChatWindow.tsx")), /atOnce/.test(read("chat/ChatPage.tsx"))], [true, false]);
  check("All documents says where each one lives, the two places do not", [/everywhere \|\| one !== "where"/.test(read("docs/Landing.tsx")), (await import("../src/team/docs/list.js")).DOC_COLUMN_NAME.where], [true, "Where"]);
  const next = kit("TaskHead.tsx").slice(kit("TaskHead.tsx").indexOf("function NextLine"), kit("TaskHead.tsx").indexOf("function CarriedLine"));
  check("the next subtask's line has no button and is saved when it is left, in the page's last moment too", [/<Button/.test(next), /onLeave\(\)/.test(next), /"pagehide", flush/.test(read("task/Subtasks.tsx")), /keepalive/.test(read("api.ts"))], [false, true, true, true]);
  check("words written in place have no ground, frame or ring of their own, only the blue caret", [/bg-raised|hover:bg-/.test(kit("ProseBox.tsx")), /caret-focus/.test(kit("ProseBox.tsx")), /no-focus-ring/.test(kit("ProseBox.tsx"))], [false, true, true]);
  check("nobody's sign has no ground at rest", /fill-raised/.test(kit("Unset.tsx")), false);
  check("a finishing button waits for what its form cannot do without", [
    ["board/NewTask.tsx", /disabled=\{held \|\| draft\.title\.trim\(\) === ""\}/], ["projects/NewProject.tsx", /disabled=\{draft\.name\.trim\(\) === ""\}/], ["agents/new/NewAgentPage.tsx", /disabled=\{about\.name !== undefined/],
    ["apps/AppForm.tsx", /fields\.name\.trim\(\) === "" \|\| fields\.url\.trim\(\) === ""/], ["automation/WakeForm.tsx", /disabled=\{wakeBlank\(draft\)\}/], ["automation/AutopilotForm.tsx", /disabled=\{problem !== null\}/],
  ].filter(([file, rule]) => !(rule as RegExp).test(read(file as string))).map(([file]) => file), []);
  check("All stands first in a strip and is what it opens on", [/TABS = \["any", "assigned", "created", "involved", "awaited"\]/.test(read("views/TasksPage.tsx")), /\?\? "any"\) : null/.test(read("views/TasksPage.tsx")), /DEFAULT_DISPLAY: Display = \{ which: "all"/.test(read("squads/list.ts")), /\(\["all", "mine"\] as const\)/.test(read("squads/Squads.tsx")), /useState<View>\("all"\)/.test(read("automation/WakeupList.tsx"))], [true, true, true, true, true]);
  check("projects and agents are searched in their lists", [/<QuietPick label="Project" search /.test(read("automation/AutopilotFields.tsx")), /<QuietPick label=\{label\} search /.test(read("automation/AutopilotFields.tsx"))], [true, true]);
}
