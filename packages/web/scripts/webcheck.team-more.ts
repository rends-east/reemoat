import { check, sleep } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const { TextWrites, conflictOf, twinOf } = await import("../src/team/texts.js");
const { ApiError } = await import("../src/http.js");
const { isEmoji, whoWords, EMOJIS } = await import("../src/team/reactions/words.js");
const { answeredWords, pick } = await import("../src/team/questions/words.js");
const { toolTitle } = await import("../src/team/steps.js");
const { follow } = await import("../src/team/feed.js");
const { applyEvent } = await import("../src/team/apply.js");
const { filterRows, KIND_NAME, NO_FILTER, noticeWords } = await import("../src/team/inbox.js");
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
  check("New task has a second way", ["Ask an agent", "<AskAgent"].filter((word) => !source("board/NewTask.tsx").includes(word)), []);
  check("which posts the few words", source("api.ts").includes("/quick-tasks`, input)"), true);
  const names = { agent: () => "Ada", person: () => "Mira", status: () => "?" } as never;
  const said = (kind: string, details: unknown, type = "agent"): string => noticeWords({ kind, details, actor: { type, id: "g" } }, names, "u");
  check("the inbox says what became of it", [said("quick_task_done", null), said("quick_task_failed", {}), said("reaction", { to: "🎉" }, "person")], ["Ada filed the task you asked for", "Ada could not file your task", "Mira reacted 🎉 to your comment"]);
  check("a failed one is tried again with its words", /ui\.newTask\(\{ ask: unfiled\?\.asked/.test(source("inbox/InboxList.tsx")), true);
  const rows = [{ taskId: "a", kind: "new_comment", unread: true, unreadKinds: ["new_comment", "reaction"] }, { taskId: "b", kind: "mentioned", unread: true }];
  check("the kind filter sees any unread notice", filterRows(rows, { ...NO_FILTER, kind: "reaction" }, () => null).map((one) => one.taskId), ["a"]);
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
  check("clearing is asked first", /question="Clear the log of this run\?/.test(source("task/RunBlock.tsx")), true);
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

  check("one choice replaces, several add", [pick(["a"], "b", false), pick(["a"], "b", true), pick(["a"], "a", false)], [["b"], ["a", "b"], []]);
  check("an answer says what and by whom", answeredWords({ by: "u", choices: ["a", "b"], at: 0 }, "Mira"), "Mira answered: a, b");
  await demo.answerComment("w", "c_q", ["Nothing"], "");
  check("the first answer closes the question", await code(demo.answerComment("w", "c_q", ["Nothing"], "")), "already_answered");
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
