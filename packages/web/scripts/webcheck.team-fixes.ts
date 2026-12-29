import { check, sleep } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const { pickedSubscribers } = await import("../src/team/automation/form.js");
const { anchor, fileLinks } = await import("../src/team/docs/model.js");
const { SLACK_MANIFEST, takesKeys } = await import("../src/team/messengers/model.js");
const { follow } = await import("../src/team/feed.js");
const { linkedOf } = await import("../src/team/linked.js");
const { inboxKeyOf, quoted, SHORTCUTS, taskKeyOf } = await import("../src/team/shortcuts.js");
const { findInTask } = await import("../src/team/task/find.js");
const { filterQuery, filterRows, NO_FILTER, readFilter } = await import("../src/team/inbox.js");

const source = (file: string): string => stripComments(srcFile(`team/${file}`));

process.stdout.write("\nthe team page: what was typed, who is sent, which words were meant\n");
{
  check("a refused save of the settings keeps the draft", /if \(refused === null\) \{\s*setDraft/.test(source("settings/kit.tsx")), true);
  check("a subscriber who left is not sent back", pickedSubscribers(["gone", "a"], ["a", "b"], "b", true), ["a", "b"]);
  const text = "red fox here. Blue: red fox there.";
  check("a repeated phrase is anchored where it was selected", anchor(text, "red fox", "red fox here. Blue: ", " there.")?.start, text.lastIndexOf("red fox"));
  check("the document's page sends the words around the selection", /anchor\(content, text, before\./.test(source("docs/DocsPage.tsx")), true);
  check("every file of a line is a link, code left as written", fileLinks("!file[a](x) and !file[b](y) `!file[c]`\n```\n!file[d]\n```"), "[a](x) and [b](y) `!file[c]`\n```\n!file[d]\n```");
}

process.stdout.write("\nthe team page: making an agent in steps\n");
{
  const { href, newAgentFrom } = await import("../src/team/route.js");
  const steps = await import("../src/team/agents/new/steps.js");
  const { EMPTY_FIELDS } = await import("../src/team/agents/model.js");
  const studio = { id: "m1", name: "studio", online: true, mine: true, harnesses: [{ id: "claude", name: "Claude Code" }, { id: "codex", name: "Codex" }] };
  const attic = { id: "m2", name: "attic", online: false, mine: true, harnesses: [{ id: "kimi", name: "Kimi" }] };
  check("the address says a machine or an agent to copy, and is read back", [href.newAgent().endsWith("team/agents/new"), newAgentFrom(href.newAgent({ on: "m1" }).split("/").at(-1)), newAgentFrom(href.newAgent({ copy: "g_x" }).split("/").at(-1)), newAgentFrom("what"), newAgentFrom(undefined)], [true, { on: "m1" }, { copy: "g_x" }, {}, {}]);
  check("a page opens on the machine named, else the first online one", [steps.firstMachine([attic, studio], undefined)?.id, steps.firstMachine([attic, studio], "m2")?.id, steps.firstMachine([attic], undefined)?.id], ["m1", "m2", "m2"]);
  const held = { ...EMPTY_FIELDS, machineId: "m1", harness: "codex", model: "gpt", effort: "high", cwd: "/srv/a" };
  check("another machine clears the folder, and the runtime's model where the runtime goes", [steps.pickMachine(held, attic, true), steps.pickMachine(held, attic, false).cwd], [{ ...held, machineId: "m2", harness: "kimi", model: "", effort: "", cwd: "" }, "/srv/a"]);
  check("another runtime clears model and effort, the same one nothing", [steps.pickRuntime(held, "claude").model, steps.pickRuntime(held, "codex")], ["", held]);
  check("the first step names what lacks, and says it only where it lacks", [steps.whereProblems(held, studio), Object.keys(steps.whereProblems({ ...held, cwd: "" }, studio)), Object.keys(steps.whereProblems({ ...held, cwd: "~" }, studio)), Object.keys(steps.whereProblems(held, { ...studio, harnesses: [] }))], [{}, ["folder"], ["folder"], ["runtime"]]);
  check("chips are the agents' folders, then the machine's, once each, never home", steps.folderChips(["/srv/a", "/srv/a/"], ["/home/ada", "/srv/b", "/srv/a", "/srv/c", "/srv/d", "/srv/e"]), ["/srv/a", "/srv/b", "/srv/c", "/srv/d"]);
  check("a home folder is written as a tilde", [steps.shortPath("/Users/ada/work/site"), steps.shortPath("/home/ada"), steps.shortPath("/srv/x")], ["~/work/site", "~", "/srv/x"]);
  check("the maker answers its own form's submit alone, so a dialog's is not its Next", /event\.target !== event\.currentTarget\) return;\s*event\.preventDefault\(\)/.test(source("agents/new/NewAgentPage.tsx")), true);
  check("a home folder cannot be used from the browser", /disabled=\{ready === null \|\| homeLike\(ready\.path\)\}/.test(source("agents/FolderField.tsx")), true);
  check("making another keeps where it runs and nothing of who it was", steps.anotherOf({ ...held, name: "n", instructions: "i" }), { ...EMPTY_FIELDS, machineId: "m1", harness: "codex", cwd: "/srv/a" });
}

process.stdout.write("\nthe team page: messengers\n");
{
  check("the manifest reads group direct messages", ["mpim:history", "mpim:read", "message.mpim"].filter((one) => !SLACK_MANIFEST.includes(`- ${one}\n`)), []);
  const kinds = [{ kind: "lark", connect: "qr" }, { kind: "slack", connect: "keys" }];
  check("keys of a scanned bot are not replaced while it is connected", [takesKeys("lark", "active", kinds), takesKeys("lark", "revoked", kinds), takesKeys("slack", "active", kinds)], [false, true, true]);
}

process.stdout.write("\nthe team page: ways that lead somewhere\n");
{
  check("a person found is opened", source("shell/Palette.tsx").includes("href.person(one.userId)"), true);
  check("a new task keeps what is open", source("shell/Palette.tsx").includes("title: needle, ...preset"), true);
  check("every section is reached from the palette", source("shell/Palette.tsx").includes("sectionsFor(viewer)"), true);
  check("Agent settings opens the agent", source("chat/ChatPage.tsx").includes("go(href.agent(settings.id))"), true);
  const unbuilt = ["App.tsx", "parts.tsx", "board/NewTask.tsx", "chat/ChatPage.tsx"].filter((file) => /not built|NotBuilt/i.test(source(file)));
  check("nothing says it is not built", unbuilt, []);
}

process.stdout.write("\nthe team page: a socket that says nothing, and one woken\n");
{
  const opened: number[] = [];
  let closed = 0;
  let silence: (() => void) | null = null;
  let due: (() => void) | null = null;
  type Socket = { onmessage: ((message: { data: unknown }) => void) | null; onclose: (() => void) | null; close(): void };
  let socket = null as Socket | null;
  const stop = follow(
    {
      ticket: () => Promise.resolve("t"),
      open: (after) => {
        opened.push(after);
        return (socket = { onmessage: null, onclose: null, close: () => (closed += 1) });
      },
      later: (run) => {
        due = run;
        return () => (due = null);
      },
      watch: (run) => {
        silence = run;
        return () => (silence = null);
      },
    },
    7,
    { event: () => {}, state: () => {}, refused: () => {}, ended: () => {}, restart: () => {} },
  );
  await sleep(0);
  (silence as (() => void) | null)?.();
  check("a socket with no greeting is dropped and dialled again", [closed, due !== null], [1, true]);
  (due as (() => void) | null)?.();
  await sleep(0);
  socket?.onmessage?.({ data: JSON.stringify({ type: "hello", seq: 7 }) });
  const greeted = closed;
  check("a greeting starts the longer wait", [silence !== null, greeted], [true, 1]);
  stop.wake?.();
  await sleep(0);
  check("woken, it dials at once from the last number", [closed, opened], [2, [7, 7, 7]]);
  stop();
  stop.wake?.();
  await sleep(0);
  check("and not once it was stopped", opened.length, 3);
  const app = source("App.tsx");
  check("the page wakes it when the network or the tab comes back", [app.includes('addEventListener("online", online)'), app.includes("store.wake()")], [true, true]);
}

process.stdout.write("\nthe team page: links to what the workspace holds\n");
{
  const page = "https://team.example/team.html";
  const of = (url: string): unknown => linkedOf(url, page, "w");
  check("a mention of a task, a document or a project is one", [of("mention://task/t1"), of("mention://doc/d1"), of("mention://project/p1"), of("mention://agent/g")], [
    { type: "task", id: "t1" }, { type: "doc", id: "d1" }, { type: "project", id: "p1" }, null,
  ]);
  check("so is the page's own address", [of(`${page}#/w/w/work/task/t1`), of("#/w/w/docs/d/d1"), of("#/work/projects/p1")], [{ type: "task", id: "t1" }, { type: "doc", id: "d1" }, { type: "project", id: "p1" }]);
  check("another workspace's and another site's are left alone", [of(`${page}#/w/other/work/task/t1`), of("https://else.example/#/w/w/work/task/t1"), of("#/w/w/team")], [null, null, null]);
  check("the shared markdown asks about each link", /app\?\.takes\(href\) === true/.test(stripComments(srcFile("ui/Markdown.tsx"))), true);
}

process.stdout.write("\nthe team page: keys and finding in a task\n");
{
  const key = (k: string, extra: object = {}): { key: string } => ({ key: k, ...extra });
  check("a task's letters", ["s", "a", "p", "l", "r", "q", "d", "x"].map((one) => taskKeyOf(key(one))), ["status", "assignee", "priority", "labels", "reply", "quote", null, null]);
  check("the date takes Shift, and a chord is nobody's", [taskKeyOf(key("D", { shiftKey: true })), taskKeyOf(key("s", { metaKey: true }))], ["due", null]);
  check("the inbox's", ["e", "d", "h", "u", "j", "k", "z"].map((one) => inboxKeyOf(key(one))), ["archive", "done", "snooze", "unread", "down", "up", "undo"]);
  check("Shift E unfollows", inboxKeyOf(key("E", { shiftKey: true })), "unfollow");
  check("typing is left alone", [source("task/keys.ts").includes("isTypingInto(event.target)"), source("inbox/InboxList.tsx").includes("isTypingInto(event.target)")], [true, true]);
  check("a quotation is quoted by lines", quoted(" a\nb "), "> a\n> b");
  const listed = SHORTCUTS.flatMap(([, keys]) => keys.map(([, , one]) => one));
  check("the help lists them", ["s", "a", "p", "l", "shift+d", "r", "q", "j", "k", "?", "mod+f"].filter((one) => !listed.includes(one)), []);
  const comments = [{ id: "c1", text: "The Needle is here", deleted: false }, { id: "c2", text: "needle", deleted: true }];
  check("a task is searched in its text and comments", findInTask("needle", { title: "No", description: "a needle" }, comments).map((one) => [one.where, one.commentId]), [["Description", null], ["Comment", "c1"]]);
}

process.stdout.write("\nthe team page: the inbox narrowed\n");
{
  const rows = [{ taskId: "a", kind: "mentioned", unread: true }, { taskId: "b", kind: "new_comment", unread: false }];
  const project = (id: string): string | null => (id === "a" ? "p" : null);
  const ids = (filter: typeof NO_FILTER, held: string | null = null): string[] => filterRows(rows, filter, project, held).map((one) => one.taskId);
  check("by kind, project and unread", [ids({ ...NO_FILTER, kind: "mentioned" }), ids({ ...NO_FILTER, projectId: "p" }), ids({ ...NO_FILTER, unread: true })], [["a"], ["a"], ["a"]]);
  check("the row being looked at stays", ids({ ...NO_FILTER, unread: true }, "b"), ["a", "b"]);
  check("the archive is narrowed by the server", filterQuery({ kind: "mentioned", projectId: "p", unread: true }), "&kind=mentioned&projectId=p&unread=1");
  check("a filter that cannot be read is none", [readFilter(""), readFilter("null")], [NO_FILTER, NO_FILTER]);
  const list = source("inbox/InboxList.tsx");
  const bulk = source("inbox/InboxSwitch.tsx");
  check("a row is deleted, all and the finished archived", [["store.box.remove("].filter((one) => !list.includes(one)), ['"archive-all"', '"archive-completed"'].filter((one) => !bulk.includes(one))], [[], []]);
  check("a task is put off from its page", source("task/TaskPage.tsx").includes("store.box.putOff("), true);
}

const { failureWords } = await import("../src/team/usage/model.js");
const { botLink, stateWords } = await import("../src/team/messengers/model.js");
const { creationWords } = await import("../src/team/join/refusals.js");
const { wakeBody, wakeDraft } = await import("../src/team/automation/form.js");

process.stdout.write("\nthe team page: the search, a new task and comments\n");
{
  const palette = source("shell/Palette.tsx");
  check("the search changes the open task and hands a found one over", ['"status", `Change the status', '"priority", `Set the priority', 'ask("assign", entry.of!)', 'command(`view:', 'command(`skill:', 'command(`ws:'].filter((one) => !palette.includes(one)), []);
  const form = source("board/NewTask.tsx");
  check("a new task takes priority, labels and dates", ["priority }", "labelIds: chosen", "startOn }", "dueOn }", 'label: "Open", href: href.task(made.id)'].filter((one) => !form.includes(one)), []);
  const card = source("board/Card.tsx");
  const menu = source("board/menuOfTask.ts");
  check("a card's menu sets priority and dates, and the right button opens it", [/label: "Priority"/.test(menu), /onContextMenu/.test(card), /daySub\("startOn"/.test(menu)], [true, true, true]);
  const thread = source("comments/Thread.tsx");
  check("a comment is linked, folded, quoted and names its program", ['label: "Copy link"', "Show all", "onReply(picked.current || selectedIn(body.current))", "via {comment.via.client}"].filter((one) => !thread.includes(one)), []);
  check("a link to a comment scrolls to it", source("App.tsx").includes("store.box.look(route.id, route.sub)"), true);
  check("a task is pinned from its own page", source("task/TaskPage.tsx").includes('togglePin({ type: "task", id: task.id })'), true);
  const chats = source("chat/ChatPage.tsx");
  check("a chat is acted on from its row, and an agent is looked for", ["<RowActions", '{ label: "Stop"', 'aria-label="Find an agent"', '["Mine",', '["Others",'].filter((one) => !chats.includes(one)), []);
}

process.stdout.write("\nthe team page: wake-ups, copies and what goes with a thing\n");
{
  const fresh = wakeDraft(null, "g", 0, "UTC");
  check("a new wake-up gives up after seven days and says so", [fresh.giveUp, fresh.giveUpUnit, fresh.deadline, fresh.onDeadline], ["7", "days", "after", "wake"]);
  const draft = { ...fresh, instruction: "Look", how: "event" as const, events: ["run.failed"] };
  const filtered = (by: string): unknown => (wakeBody({ ...draft, by }, null) as Record<string, unknown>)["filter"];
  check("events of a person or of one run", [filtered("actor:u1"), filtered("run:r1"), filtered("g2")], [{ actor: "u1" }, { runId: "r1" }, { agentId: "g2" }]);
  check("wake-ups across tasks have a page", source("automation/AutomationPage.tsx").includes('page === "wakeups"'), true);
  check("a copy takes skills and servers, asking about unapproved ones", [source("agents/overview/Header.tsx").includes("newAgent({ copy: agent.id })"), /!one\.asks \|\| approved\.includes\(one\.key\)/.test(source("agents/new/NewAgentPage.tsx"))], [true, true]);
  check("deleting a skill or disconnecting names the agents", [source("skills/SkillPage.tsx"), source("apps/AppAccount.tsx")].map((one) => one.includes("touchedWords(touched)")), [true, true]);
  check("a delivery leads to its firing", source("automation/History.tsx").includes("delivery.fireId!"), true);
  check("a bot is opened where its messenger says where", [botLink("telegram", "@acme_bot"), botLink("lark", "cli_abc"), botLink("slack", "reviewer")], ["https://t.me/acme_bot", "https://applink.feishu.cn/client/bot/open?appId=cli_abc", null]);
  check("video and sound play in the page", [/<video src=\{url\} controls/.test(source("fileUi.tsx")), /<audio src=\{url\} controls/.test(source("fileUi.tsx"))], [true, true]);
  check("the first steps stand on the empty work page", source("views/TasksPage.tsx").includes("<FirstSteps />"), true);
}

process.stdout.write("\nthe team page: what the server added\n");
{
  const codes = ["provider_auth", "provider_quota", "provider_overloaded", "provider_network", "context_overflow", "model_unavailable", "agent_error", "idle_watchdog", "iteration_limit", "api_invalid_request", "agent_exited"];
  check("every code of a failed run has words", codes.filter((one) => failureWords(one) === null), []);
  check("a bot nobody wrote to says so", stateWords({ status: "active", link: "connected", problem: null, waitingFirstMessage: true }).word, "Waiting for the first message");
  check("a workspace that may not be made is said in words", [creationWords("workspace_creation_disabled") !== null, creationWords("too_many_workspaces") !== null], [true, true]);
  check("and its button is not drawn", [source("shell/Switcher.tsx").includes("state.mayCreate &&"), source("App.tsx").includes("state.mayCreate && <WorkspaceForm")], [true, true]);
  check("an only owner is shown where to hand over", [source("account/AccountPage.tsx"), source("account/People.tsx")].map((one) => one.includes("<SoleOwner")), [true, true]);
  check("a task shows what its runs asked to connect", source("task/TaskPage.tsx").includes("<TaskAppRequests"), true);
  check("folders left behind are removed after a confirmation", [source("machine/Kept.tsx").includes("not committed is deleted"), source("machine/Kept.tsx").includes("<TwoStep")], [true, true]);
  check("a workspace has a picture", source("settings/GeneralPage.tsx").includes("putWorkspacePicture"), true);
  check("a merge moves to any started or done status", /category === "started" \|\| one\.category === "done"/.test(source("git/GithubSwitches.tsx")), true);
  check("squad hand-offs are chosen", source("settings/NotificationsSection.tsx").includes('choice("squad_handoffs"'), true);
}

process.stdout.write("\nthe strip of steps\n");
{
  const strip = stripComments(srcFile("../../ui/src/Steps.tsx"));
  check("filled is clamped between a quarter and the whole, and a part passed is full", [strip.includes("Math.min(1, Math.max(0.25, step.filled))"), strip.includes("index < at ? 1")], [true, true]);
  check("a reader is told the step by words, pressable or not", [strip.includes("`Step ${at + 1} of ${count}: "), strip.includes('role="progressbar"'), strip.includes('role="group"')], [true, true, true]);
  check("nothing moves with reduced motion, and a high contrast strip has no gradient", [strip.includes("motion-reduce:transition-none"), strip.includes("contrast-more:[background-image:none]")], [true, true]);
  check("no page in team counts its steps in words or numbered circles", [source("agents/new/NewAgentPage.tsx").includes("of 3"), source("agents/new/NewAgentPage.tsx").includes("StepsNav")], [false, false]);
}
