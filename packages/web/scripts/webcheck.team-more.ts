import { check, sleep } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const { TextWrites, conflictOf, twinOf } = await import("../src/team/texts.js");
const { ApiError } = await import("../src/http.js");
const { isEmoji, whoWords, EMOJIS } = await import("../src/team/reactions/words.js");
const { answersOf, chosenWords, closedWords, given, pick, pickOther } = await import("../src/team/questions/words.js");
const { toolTitle } = await import("../src/team/steps.js");
const { follow } = await import("../src/team/feed.js");
const { applyEvent } = await import("../src/team/apply.js");
const { KIND_NAME, noticeWords } = await import("../src/team/inbox.js");
const { createDemoClient } = await import("../src/team/demo.js");

const source = (file: string): string => stripComments(srcFile(`team/${file}`));
const code = async (work: Promise<unknown>): Promise<string> => work.then(() => "done", (cause: unknown) => (ApiError.isApiError(cause) ? cause.code : String(cause)));

process.stdout.write("\nthe team page: words changed meanwhile, and a task of the same name\n");
{
  const now = { title: "T", description: "D", textRevision: 7 };
  const refused = new ApiError(409, "text_conflict", "x", now);
  check("a refused save carries the words as they are", [conflictOf(refused), conflictOf(new ApiError(409, "other", "x", now))], [now, null]);
  const writes = new TextWrites();
  const sent: (number | undefined)[] = [];
  const write = (made: number) => async (revision: number | undefined): Promise<number> => (sent.push(revision), made);
  await Promise.all([writes.save("t", 1, write(2)), writes.save("t", 1, write(3))]);
  check("a page's own earlier save is not somebody else's", sent, [1, 2]);
  check("a conflict is answered, not thrown", await writes.save("u", 1, () => Promise.reject(refused)), { conflict: now });
  check("the save sends the revision typing began over", /if \(latest\.current === null\) base\.current = revision;/.test(source("task/Editable.tsx")), true);
  check("and offers both ways out", ["Save mine", "Take theirs", "changed by somebody meanwhile"].filter((word) => !source("task/Editable.tsx").includes(word)), []);
  check("a twin is read from the refusal", twinOf(new ApiError(409, "active_duplicate", "x", { task: { id: "a", key: "W-1", title: "T" } }))?.twin?.key, "W-1");
  check("one the asker cannot see has no link", twinOf(new ApiError(409, "active_duplicate", "x")), { twin: null });

  const demo = createDemoClient();
  const first = await demo.createTask("w", { title: "Twice over", start: false });
  check("an open task of the name is refused, and made anyway when asked", [await code(demo.createTask("w", { title: " twice  OVER ", start: false })), await code(demo.createTask("w", { title: "Twice over", start: false, allowDuplicate: true }))], ["active_duplicate", "done"]);
  await demo.patchTask("w", first.id, { title: "Once", textRevision: first.textRevision ?? 1 });
  check("an older revision is refused by the demo too", await code(demo.patchTask("w", first.id, { title: "Again", textRevision: first.textRevision ?? 1 })), "text_conflict");
}

process.stdout.write("\nthe team page: asking an agent, runs handed over and logs cleared\n");
{
  check("New task has a second way", ["Ask an agent", "useAskAgent("].filter((word) => !source("board/NewTask.tsx").includes(word)), []);
  check("which posts the few words", source("api.ts").includes("/quick-tasks`, input)"), true);
  const names = { agent: () => "Ada", person: () => "Mira", status: () => "?" } as never;
  const said = (kind: string, details: unknown, type = "agent"): string => noticeWords({ kind, details, actor: { type, id: "g" } }, names, "u");
  check("the inbox says what became of it", [said("quick_task_done", null), said("quick_task_failed", {}), said("reaction", { to: "🎉" }, "person")], ["Ada filed the task you asked for", "Ada could not file your task", "Mira reacted 🎉 to your comment"]);
  check("a failed one is tried again with its words", /ui\.newTask\(\{ ask: unfiled\?\.asked/.test(source("inbox/InboxList.tsx")), true);
  check("each new kind has a name", ["reaction", "quick_task_done", "quick_task_failed"].filter((one) => KIND_NAME[one] === undefined), []);

  const demo = createDemoClient();
  const queued = (await demo.task("w", "t_demo14")).runs.find((one) => one.status === "queued")!;
  const made = await demo.reassignRun("w", queued.id, "g_builder");
  const old = await demo.run("w", queued.id);
  check("the old run says where it went", [old.status, old.movedTo, made.agentId], ["cancelled", made.id, "g_builder"]);
  check("and is not handed over twice", await code(demo.reassignRun("w", queued.id, "g_builder")), "run_not_queued");
  const done = (await demo.task("w", "t_demo07")).runs.find((one) => one.status === "succeeded")!;
  const cleared = await demo.clearLog("w", done.id);
  check("a cleared log is empty and says who", [(await demo.runEvents("w", done.id, 0)).events.length, cleared.logCleared?.by, cleared.text === done.text], [0, "Rin", true]);
  check("clearing is asked first", /title="Clear the log of this run\?"/.test(source("task/LogWindow.tsx")), true);
}

process.stdout.write("\nthe team page: following, reactions, subtasks of comments and questions\n");
{
  const held = { workspace: null, workspaces: [], tasks: [], agents: [], members: [], projects: [{ id: "p", following: true }], runs: new Map(), peopleTick: 0, talk: new Map(), labels: [], deleted: new Set<string>() };
  const after = applyEvent(held as never, { seq: 1, kind: "project.changed", data: { id: "p" } as never }).patch.projects;
  check("an event does not unfollow a project", after?.[0]?.following, true);
  const demo = createDemoClient();
  await demo.followProject("w", "p_web", true);
  check("following is kept", (await demo.projects("w")).find((one) => one.id === "p_web")?.following, true);
  const page = await demo.projectActivity("w", "p_web", null);
  const older = await demo.projectActivity("w", "p_web", page.next);
  check("activity comes newest first, by pages", [page.next !== null, older.entries.length > 0, page.entries.every((one, at) => at === 0 || page.entries[at - 1]!.at >= one.at), older.entries[0]!.at <= page.entries.at(-1)!.at], [true, true, true, true]);

  check("one emoji, of however many code points", [EMOJIS.every(isEmoji), isEmoji("👩‍💻"), isEmoji("ab"), isEmoji("👍👍"), isEmoji("a")], [true, true, false, false, false]);
  check("who reacted reads as a list", whoWords(["Rin", "Mira", "Builder"]), "Rin, Mira and Builder");
  const mine = await demo.react("w", { commentId: "c_1" }, "🎉", true);
  check("a reaction is given and taken back", [mine.map((one) => one.emoji), (await demo.react("w", { commentId: "c_1" }, "🎉", false)).length], [["🎉"], 0]);
  const sub = await demo.subtaskOfComment("w", "c_2", {});
  const entries = (await demo.timeline("w", "t_demo03")).entries;
  const from = entries.flatMap((one) => (one.type === "comment" && one.comment.id === "c_2" ? [one.comment] : []))[0];
  check("a subtask and its comment name each other", [sub.parentId, sub.fromCommentId, from?.subtaskIds], ["t_demo03", "c_2", [sub.id]]);

  const none = { optionIds: [], other: null };
  check(
    "one choice replaces, several add, choosing again clears",
    [pick({ optionIds: ["a"], other: null }, "b", "single"), pick({ optionIds: ["a"], other: null }, "b", "multiple"), pick({ optionIds: ["a"], other: null }, "a", "single"), pick({ optionIds: [], other: "x" }, "a", "single"), pickOther({ optionIds: ["a"], other: null }, "single")],
    [{ optionIds: ["b"], other: null }, { optionIds: ["a", "b"], other: null }, none, { optionIds: ["a"], other: null }, { optionIds: [], other: "" }],
  );
  const item = { id: "q1", type: "multiple" as const, title: "Which?", description: null, allowOther: true, options: ["A", "B"].map((label) => ({ id: label, label, description: null, recommended: false })) };
  const answer = { by: "u", at: 0, answers: [{ questionId: "q1", optionIds: ["B", "A"], other: "mine" }], note: null };
  check("an answer says what was chosen, in the card's order, and one's own words quoted", chosenWords(item, answer), "A, B, “mine”");
  const asked = { text: null, items: [item], agentId: "g", state: "answered" as const, answer, dismissed: null, closed: null };
  check("a closed card says who and when", [closedWords(asked, () => "Mira", () => "3h ago"), closedWords({ ...asked, state: "dismissed", answer: null }, () => "Mira", () => "")], ["Mira answered · 3h ago", "Dismissed"]);
  const shut = (more: object) => closedWords({ ...asked, state: "closed", answer: null, closed: { by: "g", at: 0, ...more } }, () => "Mira", () => "2m ago", () => "Ada");
  check("one the agent closed or asked anew says that", [shut({}), shut({ replacedBy: "c" })], ["Ada closed it · 2m ago", "Ada asked again · 2m ago"]);
  check("what was left alone is not sent, nor is an empty own answer", [answersOf([item, { ...item, id: "q2" }], { at: 0, items: { q1: { optionIds: ["A"], other: null }, q2: { optionIds: [], other: "  " } }, note: "" }), given({ answers: [], note: null }), given({ answers: [], note: "n" })], [[{ questionId: "q1", optionIds: ["A"], other: null }], false, true]);
  await demo.answerComment("w", "c_q", { answers: [], note: "Nothing" });
  check("the first answer closes the question", await code(demo.answerComment("w", "c_q", { answers: [], note: "Nothing" })), "already_answered");
  check("comments and chat messages draw the card", ["comments/Thread.tsx", "chat/Conversation.tsx"].filter((file) => !source(file).includes("<QuestionCard")), []);
  check("the tools read as words", [toolTitle("mcp__reemoat__team_react"), toolTitle("team_ask"), toolTitle("mcp__reemoat__team_doc_read"), toolTitle("Run pnpm team_ask")], ["React with an emoji", "Ask with choices", "Doc read", "Run pnpm team_ask"]);
  check("an invitation that was mailed says so", /made\.mailed === true/.test(source("people/Invites.tsx")) && source("people/Invites.tsx").includes("A letter was sent"), true);
}

process.stdout.write("\nthe team page: a greeted socket that goes silent\n");
{
  let closed = 0;
  let watched: [() => void, number] | null = null;
  type Socket = { onmessage: ((message: { data: unknown }) => void) | null; onclose: (() => void) | null; close(): void };
  let socket = null as Socket | null;
  const stop = follow(
    {
      ticket: () => Promise.resolve("t"),
      open: () => (socket = { onmessage: null, onclose: null, close: () => (closed += 1) }),
      later: () => () => {},
      watch: (run, ms) => {
        watched = [run, ms];
        return () => (watched = null);
      },
    },
    0,
    { event: () => {}, state: () => {}, refused: () => {}, ended: () => {}, restart: () => {} },
  );
  await sleep(0);
  socket?.onmessage?.({ data: JSON.stringify({ type: "hello", seq: 0 }) });
  socket?.onmessage?.({ data: JSON.stringify({ type: "alive" }) });
  const after = watched as [() => void, number] | null;
  check("every word starts the minute again", [after?.[1], closed], [60_000, 0]);
  after?.[0]();
  check("and a minute of nothing drops it", closed, 1);
  stop();
}

process.stdout.write("\nthe team page: chats, their queue, quotes, pins and search\n");
{
  const { demoChat } = await import("../src/team/chat/demo.js");
  const { moved, sortChats, quotable } = await import("../src/team/chat/model.js");
  const { CHAT_WORDS, chatErrorText, quietLine, chatWakeWhen, chatWakeState, restorable } = await import("../src/team/chat/words.js");
  const { ApiError } = await import("../src/http.js");
  const { parseRoute, href } = await import("../src/team/route.js");

  check("a chat's address may name a message", [parseRoute(href.chat("h", "m")).id, parseRoute(href.chat("h", "m")).sub, parseRoute(href.chat("h")).sub], ["h", "m", undefined]);
  check("a waiting message is moved to a place", [moved(["a", "b", "c"], "c", 0), moved(["a", "b"], "a", 0)], [["c", "a", "b"], null]);
  check("pinned chats stand on top", sortChats([{ id: "new", lastAt: 9 }, { id: "pin", lastAt: 1, pinnedAt: 2 }] as never).map((one) => one.id), ["pin", "new"]);
  check("a failed answer is not quoted", quotable({ kind: "message", error: { code: "x", message: "" } } as never), false);
  const codes = ["not_retryable", "lead_chat", "chat_unavailable", "chat_forbidden", "chat_busy", "chat_wakeup_limit", "wakeup_over", "not_restorable", "too_many_pins", "too_many_actions", "target_gone", "quoted_message_unavailable", "chat_active", "key_reused"];
  check("every refusal of chats is in words", codes.filter((code) => CHAT_WORDS[code] === undefined), []);
  check("and said instead of the server's", chatErrorText(new ApiError(409, "chat_busy", "raw")), CHAT_WORDS["chat_busy"]);
  check("a wake-up's turn and a notice are quiet lines", [quietLine({ kind: "wakeup", text: "", wakeup: { id: "k", title: "Watch" } }), quietLine({ kind: "project_notice", text: "The history was compacted." }), quietLine({ kind: "message", text: "x" })], ["Woken: Watch", "The history was compacted.", null]);
  check("a chat's wake-up says when", chatWakeWhen({ kind: "condition", nextAt: 1, seconds: null, cron: null, timezone: null, condition: { task: "t", is: "done" } }, () => "RMT-1"), "When RMT-1 is done");
  check("one cancelled by a person can be undone for a while", [restorable({ state: "cancelled", reason: "person", endedAt: 100 }, 200), restorable({ state: "cancelled", reason: "agent", endedAt: 100 }, 200), chatWakeState({ state: "active", reason: null })], [true, false, "Waiting"]);

  const chat = demoChat({ me: "u", now: Date.now(), events: new Map(), script: [{ kind: "text", data: {} }], stepMs: 60_000, file: () => Promise.reject(new Error("no file")), changed: () => {}, deleted: () => {}, ran: () => {}, lead: () => ({ agentId: "g_builder", title: "Daemon" }) });
  const code = (work: Promise<unknown>): Promise<string> => work.then(() => "done", (cause) => (cause as { code: string }).code);
  const c = (await chat.create("w", "g")).id;
  await chat.send("w", c, { text: "one", key: "1" });
  await chat.send("w", c, { text: "two", key: "2" });
  await chat.send("w", c, { text: "three", key: "3" });
  const waiting = async (): Promise<{ message: { id: string; text: string; sending?: true } }[]> => (await chat.queue("w", c)).waiting;
  const texts = async (): Promise<string[]> => (await waiting()).map((each) => each.message.text);
  const [two, three] = await waiting();
  await chat.frontWaiting("w", c, three!.message.id);
  check("one is sent next", await texts(), ["three", "two"]);
  await chat.reorder("w", c, [two!.message.id, three!.message.id]);
  check("two named swap their places", await texts(), ["two", "three"]);
  check("said now, it goes into the running turn", [(await chat.sayNow("w", c, three!.message.id)).passed, (await waiting())[0]?.message.sending], [true, true]);
  await chat.clearQueue("w", c);
  check("the queue is cleared", await texts(), []);
  check("what is not there cannot be quoted", await code(chat.send("w", c, { text: "q", key: "4", quoteId: "nothing" })), "quoted_message_unavailable");
  const quoted = (await chat.queue("w", c)).head!.message;
  const answer = await chat.send("w", c, { text: "about that", key: "5", quoteId: quoted.id });
  check("a message carries what it quotes", answer.message.quote?.excerpt, "one");
  for (const agent of ["a", "b", "c", "d"]) await chat.pinAgent("w", agent, true);
  check("a sixth pinned agent is refused", await code(chat.pinAgent("w", "e", true)), "too_many_pins");
  const failed = (await chat.messages("w", "h_flaky", null)).messages[0]!;
  await chat.retry("w", "h_flaky", failed.id);
  check("a failed answer is tried again", (await chat.get("w", "h_flaky")).run?.status, "running");
  check("a lead chat keeps its project", await code(chat.patch("w", "h_lead", { projectId: null })), "lead_chat");
  check("opening a lead chat twice is the same chat", (await chat.openLeadChat("w", "p_daemon")).id, "h_lead");
  check("a fresh start says so once", [(await chat.compact("w", "p_daemon")).compacted], [false]);
  const [rule] = await chat.wakeups("w", "h_release");
  await chat.wakeupAct("w", "h_release", rule!.id, "cancel");
  await chat.wakeupAct("w", "h_release", rule!.id, "restore");
  check("a wake-up cancelled is brought back", (await chat.wakeups("w", "h_release")).find((one) => one.id === rule!.id)?.state, "active");
  const before = (await chat.quickActions("w")).length;
  await chat.createQuick("w", { title: "New", text: "Do it", visibility: "private" });
  check("a quick action is kept", (await chat.quickActions("w")).length, before + 1);
  for (const one of ["h_flaky", c]) {
    await chat.patch("w", one, { status: "archived" });
    await chat.remove("w", one);
  }

  const drawn = (file: string, ...words: string[]): string[] => words.filter((word) => !source(file).includes(word));
  check("the queue offers its ways", drawn("chat/QueueList.tsx", "Send now", "Move up", "Move down", "Clear all", "draggable", "Sending…"), []);
  check("the composer sends now or queues in a word, and by a key", drawn("chat/ChatInput.tsx", "Send now", "Queue", "event.shiftKey"), []);
  check("a message is quoted and retried", drawn("chat/Conversation.tsx", 'label="Quote"', "Try again", "quietLine", "data-message"), []);
  const everyChat = ["ChatPage", "NewChat", "WindowList", "Conversation", "ChatInput", "ChatWindow"].map((name) => source(`chat/${name}.tsx`)).join("\n");
  check("a chat is found by its row and the list marks a lead", [everyChat.includes(">lead<"), everyChat.includes("Archived")], [true, true]);
  check("what was cut from chats stays cut", ["<SearchField", "<ChatPanel", "<QuickMenu", "Pin message", "can read this conversation"].filter((word) => everyChat.includes(word)), []);
  check("Settings, a task and a project reach them", [...drawn("settings/SettingsPage.tsx", "<QuickActions"), ...drawn("task/TaskPage.tsx", "quickOnTask"), ...drawn("projects/ProjectPage.tsx", "<LeadButton")], []);
}
