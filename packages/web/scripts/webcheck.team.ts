import { check, sleep } from "./webcheck.env.js";
import type { Task } from "../src/team/types.js";

const { foldRun } = await import("../src/team/steps.js");
const { feedStep, follow } = await import("../src/team/feed.js");
const { dropIndex } = await import("../src/team/board/view.js");
const { filledTask } = await import("../src/team/ties.js");
const { blankProject } = await import("../src/team/demoData.js");

process.stdout.write("\nthe team page: a run's events folded as the transcript folds them\n");
{
  let seq = 0;
  const one = (kind: string, data: unknown): { seq: number; at: number; kind: string; data: unknown } => ({ seq: ++seq, at: seq * 1000, kind, data });
  const said = (text: string, messageId: string, thought = false): ReturnType<typeof one> => one("text", { role: "agent", thought, text, messageId });
  const events = [
    said("Let me ", "a"),
    said("look.", "a"),
    said("hidden", "t", true),
    one("tool_call", { toolCallId: "x", title: "Read", kind: "read", status: "pending", locations: [], rawInput: null, parentToolCallId: null, subagent: false }),
    one("tool_call_update", { toolCallId: "x", title: "Read src/a.ts", status: "completed", locations: [], rawInput: null, content: null }),
    said("It ", "b"),
    said("works.", "b"),
    one("turn_end", { stopReason: "end_turn", usage: null }),
  ];
  const done = foldRun(events, true);
  check("pieces of one message are one row, and a call with its update one step", done.rows.map((row) => row.kind), ["text", "tool"]);
  check("the step has its real title and state", done.rows.flatMap((row) => (row.kind === "tool" ? [row.title, row.status] : [])), ["Read src/a.ts", "completed"]);
  check("the closing words are the answer and not a step too", [done.answer, done.steps, done.spoke], ["It works.", 1, true]);
  const running = foldRun(events.slice(0, 7), false);
  check("while it works every word stays where it was said", [running.rows.map((row) => row.kind), running.answer], [["text", "tool", "text"], ""]);
  check("a turn that ended otherwise says so", foldRun([one("turn_end", { stopReason: "max_tokens" })], true).rows.map((row) => row.kind), ["event"]);
  check("clipped data is drawn as nothing rather than thrown on", foldRun([one("tool_call", { truncated: true }), one("text", { truncated: true })], true).rows, []);
}

process.stdout.write("\nthe team page: the feed after a break\n");
{
  check("the next number is taken, an old one skipped, a jump is a gap", [feedStep(4, 5), feedStep(4, 4), feedStep(4, 2), feedStep(4, 7)], ["take", "skip", "skip", "gap"]);

  const asked: number[] = [];
  const taken: number[] = [];
  const live: boolean[] = [];
  let refused = 0;
  let pending: (() => void) | null = null;
  let status = 0;
  type Socket = { onmessage: ((message: { data: unknown }) => void) | null; onclose: (() => void) | null; close(): void };
  let socket = null as Socket | null;
  const stop = follow(
    {
      ticket: () => (status === 0 ? Promise.resolve("t") : Promise.reject(Object.assign(new Error("no"), { status }))),
      open: (after) => {
        asked.push(after);
        socket = { onmessage: null, onclose: null, close: () => {} };
        return socket;
      },
      later: (run) => {
        pending = run;
        return () => (pending = null);
      },
    },
    2,
    { event: (event) => taken.push(event.seq), state: (up) => live.push(up), refused: () => (refused += 1), ended: () => {}, restart: () => {} },
  );
  const send = (seq: number): void => socket?.onmessage?.({ data: JSON.stringify({ type: "event", seq, kind: "task.changed", data: {} }) });
  const redial = async (): Promise<void> => {
    const run = pending as (() => void) | null;
    pending = null;
    run?.();
    await sleep(0);
  };
  await sleep(0);
  socket?.onmessage?.({ data: JSON.stringify({ type: "hello", seq: 4 }) });
  [3, 4, 4].forEach(send);
  socket?.onclose?.();
  await redial();
  [4, 5].forEach(send);
  send(8);
  await redial();
  [6, 7, 8].forEach(send);
  check("it asks again from the last number taken", asked, [2, 4, 5]);
  check("every number arrives once and in order", taken, [3, 4, 5, 6, 7, 8]);
  check("and it says when it is down", live, [true, false, false]);
  status = 401;
  socket?.onclose?.();
  await redial();
  check("a refused credential ends the dialling", [refused, pending], [1, null]);
  stop();
}

process.stdout.write("\nthe team page: where a dropped card stands\n");
{
  const task = (id: string, updatedAt: number, title: string, priority?: Task["priority"]): Task => filledTask({
    id, number: 1, title, description: "", status: "todo", agentId: null, createdBy: "u", createdAt: 0, updatedAt, run: null, projectId: null, key: "W-1", ...(priority !== undefined && { priority }),
  });
  const column = [task("a", 30, "alpha", "urgent"), task("b", 20, "delta", "medium"), task("c", 10, "echo")];
  const card = task("d", 1, "charlie", "medium");
  check("by last update it lands on top, a drop being an update", dropIndex(column, card, "updated"), 0);
  check("by priority it leads its own rank", dropIndex(column, card, "priority"), 1);
  check("by title it takes its letter's place", dropIndex(column, card, "title"), 1);
  check("an empty column has one place", dropIndex([], card, "title"), 0);
  check("a card already there is not counted against itself", dropIndex([...column, card], card, "title"), 1);
}

const { applyEvent } = await import("../src/team/apply.js");
const { rightsOf, memberActions, projectRights } = await import("../src/team/roles.js");
const { parseRoute, at } = await import("../src/team/route.js");
const { refusalWords, stateWords, workspaceField } = await import("../src/team/join/refusals.js");
const { visible, DEFAULT_VIEW, NOBODY } = await import("../src/team/board/view.js");

process.stdout.write("\nthe team page: what a feed event does to what is held\n");
{
  const task = (id: string, projectId: string | null): Task => filledTask({
    id, number: 1, title: id, description: "", status: "todo", agentId: null, createdBy: "u", createdAt: 0, updatedAt: 0, run: null, projectId, key: "W-1",
  });
  const workspace = { id: "w", name: "W", slug: "w", prefix: "W", role: "member" as const, pinned: true };
  const held = {
    workspace,
    workspaces: [workspace],
    tasks: [task("a", "p"), task("b", null)],
    agents: [],
    members: [],
    projects: [blankProject("p", "P", "private", { manager: "u" })],
    runs: new Map([["a", []]]),
    peopleTick: 0,
    talk: new Map(),
    labels: [],
    deleted: new Set<string>(),
  };
  check("a hidden event changes nothing", applyEvent(held, { seq: 1, kind: "hidden" }), { patch: {} });
  check("a task out of sight is removed", applyEvent(held, { seq: 1, kind: "task.gone", data: { id: "a" } }).patch.tasks?.map((one) => one.id), ["b"]);
  const gone = applyEvent(held, { seq: 1, kind: "project.gone", data: { id: "p" } }).patch;
  check("a project out of sight takes its tasks and their runs", [gone.projects, gone.tasks?.map((one) => one.id), gone.runs?.size], [[], ["b"], 0]);
  const project = (id: string, mine: boolean): ReturnType<typeof blankProject> => blankProject(id, id, "private", { manager: null, mine });
  check("a project that appears has the tasks read again", applyEvent(held, { seq: 1, kind: "project.people", data: { ...project("q", true), people: ["u"] } }).reread, true);
  const unlisted = { ...held, projects: [project("p", false)] };
  check("as does one I am put into", applyEvent(unlisted, { seq: 1, kind: "project.changed", data: project("p", true) }).reread, true);
  check("a change to one already mine does not", applyEvent(held, { seq: 1, kind: "project.changed", data: project("p", true) }).reread, undefined);
  check("nor a project just made", applyEvent(held, { seq: 1, kind: "project.created", data: project("n", true) }).reread, undefined);
  const renamed = applyEvent(held, { seq: 1, kind: "workspace.changed", data: { id: "w", prefix: "NEW" } });
  check("a new prefix renames every key, and my role and pin stay", [renamed.reread, renamed.patch.workspace?.role, renamed.patch.workspace?.pinned], [true, "member", true]);
}

process.stdout.write("\nthe team page: what each role may press\n");
{
  const guest = rightsOf("guest");
  check("a guest has nothing to press", Object.values(guest).some(Boolean), false);
  check("a guest has no chats", [guest.chat, rightsOf("member").chat], [false, true]);
  check("a member works and pins but manages nobody", [rightsOf("member").write, rightsOf("member").pin, rightsOf("member").people, rightsOf("member").settings], [true, true, false, false]);
  check("only an owner deletes and joins the private", [rightsOf("admin").delete, rightsOf("admin").joinPrivate, rightsOf("owner").delete, rightsOf("owner").joinPrivate], [false, false, true, true]);
  check("an admin does not touch an owner", memberActions("admin", "me", { userId: "o", role: "owner" }), { roles: [], remove: false, projects: false });
  check("nor offer ownership", memberActions("admin", "me", { userId: "x", role: "member" }).roles, ["admin", "member", "guest"]);
  check("nobody changes their own row", memberActions("owner", "me", { userId: "me", role: "owner" }).remove, false);
  const mine = { access: "private" as const, mine: true, manager: "me" };
  check("a member who manages a private list changes it", projectRights("member", "me", mine), { rename: true, people: true, close: false, open: true });
  check("an owner outside it cannot", projectRights("owner", "boss", { ...mine, mine: false }), { rename: false, people: false, close: false, open: false });
  const open = { access: "workspace" as const, mine: false, manager: null };
  check("an open one is closed by an owner or admin alone", [projectRights("admin", "me", open).close, projectRights("member", "me", open).close, projectRights("member", "me", open).people], [true, false, false]);
}

process.stdout.write("\nthe team page: addresses and refusals\n");
{
  const task = parseRoute("#/w/lakeside/work/task/t1");
  check("an address names its workspace", [task.slug, task.section, task.page, task.id], ["lakeside", "work", "task", "t1"]);
  check("one without is read the same", [parseRoute("#/team").slug, parseRoute("#/team").section], [null, "team"]);
  check("a link and an invitation stand outside", [parseRoute("#/join/abc").outside, parseRoute("#/invite/i1").outside], [{ kind: "join", code: "abc" }, { kind: "invite", code: "i1" }]);
  check("and a link is written with its workspace", at("work/task/t1", "lakeside"), "#/w/lakeside/work/task/t1");
  check("each refusal of an invitation has words", ["expired", "forbidden", "already_member", "not_found"].filter((code) => refusalWords("invite", code) === null), []);
  check("a waiting one says nothing and a closed one why", [stateWords("pending"), stateWords("declined") !== null], [null, true]);
  check("a refusal lands beside its field", ["slug_taken", "bad_slug", "bad_prefix", "bad_request"].map(workspaceField), ["slug", "slug", "prefix", "name"]);
  const tasks = [{ projectId: "p" }, { projectId: null }] as Task[];
  check("the board filters by project", [visible(tasks, { ...DEFAULT_VIEW, project: "p" }, null).length, visible(tasks, { ...DEFAULT_VIEW, project: NOBODY }, null).length], [1, 1]);
}

process.stdout.write("\nthe team page: the feed's close codes\n");
{
  const run = async (code: number | undefined, status = 0): Promise<unknown[]> => {
    const seen: unknown[] = [];
    type Socket = { onmessage: null; onclose: ((closed?: { code?: number }) => void) | null; close(): void };
    let socket = null as Socket | null;
    let waiting = 0;
    const stop = follow(
      {
        ticket: () => (status === 0 ? Promise.resolve("t") : Promise.reject(Object.assign(new Error("no"), { status }))),
        open: () => (socket = { onmessage: null, onclose: null, close: () => {} }),
        later: () => {
          waiting += 1;
          return () => {};
        },
      },
      0,
      { event: () => {}, state: () => {}, refused: () => {}, ended: (why) => seen.push(why), restart: () => seen.push("restart") },
    );
    await sleep(0);
    socket?.onclose?.({ code });
    stop();
    return [...seen, waiting];
  };
  check("4403 leaves and 4404 says it is gone, neither dialling again", [await run(4403), await run(4404)], [["left", 0], ["deleted", 0]]);
  check("4409 starts over", await run(4409), ["restart", 0]);
  check("anything else dials again", await run(1006), [1]);
  check("a ticket for a workspace that is no longer mine leaves it", await run(undefined, 404), ["left", 0]);
}

const talk = await import("../src/team/talk.js");
type Comment = import("../src/team/types.js").Comment;
type Run = import("../src/team/types.js").Run;
const { refusalText } = await import("../src/team/comments/refusal.js");

process.stdout.write("\nthe team page: mentions in the box and on the wire\n");
{
  const ada = { type: "agent" as const, id: "g_1", name: "Ada" };
  check("an @ before the caret is being typed", [talk.mentionAt("ask @Ad", 7), talk.mentionAt("(@", 2), talk.mentionAt("mail@ex", 7), talk.mentionAt("@Ada done", 9)], [
    { start: 4, query: "Ad" }, { start: 1, query: "" }, null, null,
  ]);
  const inserted = talk.insertMention({ ...talk.EMPTY_DRAFT, text: "ask @Ad now" }, { start: 4, query: "Ad" }, ada);
  check("choosing writes the name and remembers whom", [inserted.draft.text, inserted.caret, inserted.draft.picked], ["ask @Ada now", 9, [ada]]);
  check("it is sent as the contract's link", talk.composed(inserted.draft), "ask [@Ada](mention://agent/g_1) now");
  check("not inside code, and not once the name is gone", [talk.composed({ text: "`@Ada` @Adam", picked: [ada] }), talk.composed({ text: "@Ada", picked: [] })], ["`@Ada` @Adam", "@Ada"]);
  const adaTwo = { type: "member" as const, id: "u_2", name: "Ada" };
  const both = talk.insertMention({ ...inserted.draft, text: "@Ada @" }, { start: 5, query: "" }, adaTwo);
  check("two of one name are told apart, each to its own address", talk.composed(both.draft), "[@Ada](mention://agent/g_1) [@Ada 2](mention://member/u_2) ");
  const back = talk.decomposed("hi [@Ada](mention://agent/g_1) and `[@x](mention://agent/g_9)`");
  check("a stored text goes back into the box", [back.text, back.picked], ["hi @Ada and `[@x](mention://agent/g_9)`", [ada]]);
  check("and is drawn as a name, a picture left alone", talk.shownText("[@Ada](mention://agent/g_1) ![a](mention://agent/g_1)"), "**@Ada** ![a](mention://agent/g_1)");
  const adaOther = { type: "agent" as const, id: "g_2", name: "Ada" };
  const twins = "[@Ada](mention://agent/g_1) and [@Ada](mention://agent/g_2), [@Ada](mention://agent/g_1)";
  const edited = talk.decomposed(twins);
  check("two agents of one name stay two through an edit", [edited.text, edited.picked.map((one) => one.id)], ["@Ada and @Ada 2, @Ada", ["g_1", adaOther.id]]);
  check("and go back each to its own address", talk.composed(edited), "[@Ada](mention://agent/g_1) and [@Ada 2](mention://agent/g_2), [@Ada](mention://agent/g_1)");
  let n = 0;
  const first = talk.keyed(talk.EMPTY_DRAFT, "a", () => `k${++n}`);
  check("the same send keeps its key and another text gets one", [talk.keyed(first, "a", () => `k${++n}`).key, talk.keyed(first, "b", () => `k${++n}`).key], ["k1", "k2"]);
  check("an edit's draft keeps the revision it began on", talk.readDraft(JSON.stringify({ text: "a", picked: [], revision: 2 })).revision, 2);
  check("a draft that cannot be read is empty", [talk.readDraft("{"), talk.readDraft(null)], [talk.EMPTY_DRAFT, talk.EMPTY_DRAFT]);
}

process.stdout.write("\nthe team page: who a comment would start, asked after a pause\n");
{
  const scheduled: (() => void)[] = [];
  const answers: ((value: string) => void)[] = [];
  const got: (string | null)[] = [];
  const asker = talk.debounced(
    (_question: string) => new Promise<string>((resolve) => answers.push(resolve)),
    (value) => got.push(value),
    (run) => {
      scheduled.push(run);
      return () => scheduled.splice(scheduled.indexOf(run), 1);
    },
  );
  asker.set("a");
  asker.set("ab");
  check("typing on leaves one question waiting", scheduled.length, 1);
  scheduled.shift()!();
  asker.set("abc");
  scheduled.shift()!();
  answers[1]!("new");
  answers[0]!("old");
  await sleep(0);
  check("an old answer does not overwrite a new one", got, ["new"]);
  asker.set(null);
  check("nothing to ask clears at once", got, ["new", null]);
}

process.stdout.write("\nthe team page: comments, history and runs as a page\n");
{
  const comment = (id: string, parentId: string | null, createdAt: number, extra: Partial<Comment> = {}): Comment => ({
    id, taskId: "t", parentId, author: { type: "person", id: "u" }, kind: "comment", text: id, mentions: [], runId: null, revision: 1, createdAt, editedAt: null, resolved: null, deleted: false, system: null, ...extra,
  });
  const found = talk.threads([comment("c", "b", 3), comment("a", null, 1), comment("b", "a", 2), comment("d", "zz", 4)]);
  check("replies to replies sit under the top one, a lost parent alone", found.map((one) => [one.root.id, one.replies.map((reply) => reply.id)]), [["a", ["b", "c"]], ["d", []]]);
  const run = { id: "r", queuedAt: 2, finishedAt: 10 } as Run;
  const entries = [{ type: "comment" as const, comment: comment("a", null, 5) }, { type: "event" as const, id: "h", at: 1, kind: "created", actor: { type: "person", id: "u" }, data: {} }];
  check("the page runs in time order", talk.feedItems(entries, [run]).map((one) => one.key), ["h", "r", "a"]);
  const answer = comment("x", null, 10, { author: { type: "agent", id: "g" }, runId: "r" });
  const during = { ...answer, createdAt: 7 };
  check("the posted answer is not repeated, a word said meanwhile does not hide it", [talk.answeredByComment(run, [{ type: "comment", comment: answer }]), talk.answeredByComment(run, [{ type: "comment", comment: during }])], [true, false]);
  check("an older revision arriving late changes nothing", talk.upsertComment([{ type: "comment", comment: comment("a", null, 1, { revision: 3, text: "new" }) }], comment("a", null, 1, { revision: 2 })), [
    { type: "comment", comment: comment("a", null, 1, { revision: 3, text: "new" }) },
  ]);

  const names = { person: () => "Rin", agent: (id: string) => (id === "g" ? "Ada" : "an agent"), project: () => "Web", status: (value: string) => value.toUpperCase(), task: (id: string) => `T-${id}`, label: (id: string) => `#${id}` };
  const codes = ["mention_refused", "run_failed", "chain_limit", "not_started", "delegated_failed", "delegated_gave_up"];
  check("every system code has words", codes.filter((code) => talk.systemWords({ code }, "Ada") === code.replaceAll("_", " ")), []);
  check("a failure names the agent and what went wrong", talk.systemWords({ code: "run_failed", detail: { code: "machine_lost", message: null } }, "Ada"), "Ada's run failed: machine lost");
  check("a refused call names them as typed", talk.systemWords({ code: "mention_refused", targets: ["Bo", "Cy"] }, null), "Could not call Bo, Cy.");
  const event = (kind: string, data: unknown): Parameters<typeof talk.eventWords>[0] => ({ type: "event", id: "h", at: 0, kind, actor: { type: "person", id: "u" }, data });
  check("history reads as sentences", [talk.eventWords(event("status", { from: "todo", to: "done" }), names), talk.eventWords(event("agent", { to: "g" }), names), talk.eventWords(event("agent", { from: "g", to: null }), names)], [
    "Rin moved it from TODO to DONE", "Rin assigned it to Ada", "Rin unassigned it",
  ]);
  check("a project not named is not guessed at", [talk.eventWords(event("project", { from: "p" }), names), talk.eventWords(event("project", {}), names)], ["Rin moved it out of Web", "Rin changed the project"]);
  check("each outcome is said, a refusal with its reason", [talk.outcomeWords({ status: "coalesced", reason: null }, "Ada"), talk.outcomeWords({ status: "blocked", reason: "chain_limit" }, "Ada", true)], [
    "Added to Ada's waiting run", "Ada will not start: the chain of runs reached the workspace's limit",
  ]);
  const { ApiError } = await import("../src/http.js");
  check("a conflict of revisions is said plainly", refusalText(new ApiError(409, "revision_conflict", "x")).includes("changed while you were editing"), true);
}

process.stdout.write("\nthe team page: the feed's comments and history\n");
{
  const comment: Comment = { id: "c", taskId: "t", parentId: null, author: { type: "person", id: "u" }, kind: "comment", text: "hi", mentions: [], runId: null, revision: 1, createdAt: 1, editedAt: null, resolved: null, deleted: false, system: null };
  const held = { workspace: null, workspaces: [], tasks: [], agents: [], members: [], projects: [], runs: new Map(), peopleTick: 0, talk: new Map([["t", []]]), labels: [], deleted: new Set<string>() };
  const added = applyEvent(held, { seq: 1, kind: "comment.created", data: comment }).patch;
  check("a comment lands on an opened task", added.talk?.get("t")?.length, 1);
  check("and on none that was not opened", applyEvent(held, { seq: 1, kind: "comment.created", data: { ...comment, taskId: "other" } }).patch, {});
  const gone = applyEvent({ ...held, ...added }, { seq: 2, kind: "comment.deleted", data: { id: "c", taskId: "t" } }).patch;
  check("a deleted one goes", gone.talk?.get("t"), []);
  const entry = { type: "event" as const, id: "h", at: 1, kind: "created", actor: { type: "person", id: "u" }, data: {} };
  const once = applyEvent(held, { seq: 1, kind: "history.added", data: { taskId: "t", entry } }).patch;
  check("history is added once", applyEvent({ ...held, ...once }, { seq: 2, kind: "history.added", data: { taskId: "t", entry } }).patch.talk?.get("t")?.length, 1);
}

process.stdout.write("\nthe team page: files of tasks and comments\n");
{
  const { admit, isPicture, mayDelete, readFile, readFiles, sendable, Tickets, Uploads, MAX_FILE_BYTES } = await import("../src/team/files.js");
  const { ApiError } = await import("../src/http.js");
  type TeamFile = import("../src/team/types.js").TeamFile;
  const wire = (id: string, extra: Record<string, unknown> = {}): TeamFile => ({
    id, name: "a.txt", size: 3, type: "text/plain", width: null, height: null, taskId: null, commentId: null, by: { type: "person", id: "u" }, createdAt: 1000, ...extra,
  }) as TeamFile;

  check("a file is read as the server says it", readFile(wire("f_1")), wire("f_1"));
  check("and one that is not a file is left out", readFiles([wire("f_1"), { id: "../x" }, null, wire("f_2", { by: { type: "system", id: "s" } })]).map((one) => one.id), ["f_1"]);
  check("only raster pictures are drawn", ["image/png", "image/webp", "image/svg+xml", "text/html", "application/pdf"].map((type) => isPicture({ type })), [true, true, false, false, false]);
  const theirs = { by: { type: "agent" as const, id: "g" } };
  const own = { by: { type: "person" as const, id: "u" } };
  check("who deletes: a member their own, an admin any, a guest none", [mayDelete(own, "member", "u"), mayDelete(theirs, "member", "u"), mayDelete(theirs, "admin", "u"), mayDelete(own, "guest", "u")], [true, false, true, false]);

  const sized = (name: string, size: number): File => ({ name, size, type: "" }) as File;
  const judged = admit(1, [sized("big", MAX_FILE_BYTES + 1), sized("edge", MAX_FILE_BYTES), sized("none", 0), sized("second", 1), sized("third", 1)], 3, 0);
  check("the limits are told before anything is sent", [judged.accepted.map((one) => one.name), judged.refused.length], [["edge", "second"], 3]);

  let asked = 0;
  let now = 1_000_000;
  const tickets = Tickets.create(async () => ({ ticket: `t${(asked += 1)}`, expiresAt: now + 60_000 }), () => now);
  const first = [await tickets.get("w", "f_1"), await tickets.get("w", "f_1")];
  now += 56_000;
  const later = await tickets.get("w", "f_1");
  tickets.drop("f_1");
  check("a ticket is used while it lasts, and asked again once it has run out or was refused", [...first, later, await tickets.get("w", "f_1")], ["t1", "t1", "t2", "t3"]);

  const kept = new Map<string, string>();
  const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) };
  const sending: { name: string; done(file: TeamFile): void; fail(cause: unknown): void; signal: AbortSignal }[] = [];
  const discarded: string[] = [];
  const gone = new Set<string>();
  const deps = {
    send: (_w: string, _file: File, name: string, _progress: unknown, signal: AbortSignal) =>
      new Promise<TeamFile>((done, fail) => sending.push({ name, done, fail, signal })),
    discard: async (_w: string, id: string) => void discarded.push(id),
    stillThere: async (_w: string, id: string) => (gone.has(id) ? null : wire(id)),
    refused: () => {},
    storage,
    now: () => 2000,
  };
  const uploads = Uploads.create(deps);
  uploads.add("slot", "w", [sized("one", 1), sized("two", 1), sized("three", 1)]);
  check("a send waits for the uploads", sendable(uploads.list("slot")), { ids: [], waiting: true, failed: false });
  sending[1]!.done(wire("f_two"));
  sending[0]!.done(wire("f_one"));
  uploads.remove("slot", uploads.list("slot")[2]!.localId);
  sending[2]!.done(wire("f_three"));
  await sleep(1);
  check("the ids go in the order added, not finished; a cancelled one stops and its late draft is given up", [sendable(uploads.list("slot")), sending[2]!.signal.aborted, discarded], [
    { ids: ["f_one", "f_two"], waiting: false, failed: false }, true, ["f_three"],
  ]);

  gone.add("f_two");
  const again = Uploads.create(deps);
  again.restore("slot", "w");
  await sleep(1);
  check("the draft remembers what was uploaded, less what the server no longer has", sendable(again.list("slot")).ids, ["f_one"]);
  kept.set("sent.files", JSON.stringify([wire("f_sent")]));
  const elsewhere = Uploads.create({ ...deps, stillThere: async (_w: string, id: string) => wire(id, { taskId: "t" }) });
  elsewhere.restore("sent", "w");
  await sleep(1);
  elsewhere.add("x", "w", [sized("x", 1)]);
  sending[sending.length - 1]!.done(wire("f_x"));
  await sleep(1);
  elsewhere.remove("x", elsewhere.list("x")[0]!.localId);
  await sleep(1);
  check("a file sent from another window is neither brought back nor deleted", [elsewhere.list("sent").length, discarded.includes("f_x")], [0, false]);
  again.sent("slot", ["f_one"]);
  check("and forgets what was sent", [again.list("slot").length, kept.size], [0, 0]);
  kept.set("old.files", JSON.stringify([wire("f_old")]));
  const old = Uploads.create({ ...deps, now: () => 25 * 3_600_000 });
  old.restore("old", "w");
  check("a draft a day old is not brought back", old.list("old").length, 0);

  const placed: string[] = [];
  let refuse = true;
  const before = sending.length;
  again.add("task", "w", [sized("t", 1)], {
    place: async (_w, file) => {
      if (refuse) throw new ApiError(500, "internal", "no");
      placed.push(file.id);
    },
  });
  sending[before]!.done(wire("f_t"));
  await sleep(1);
  const failed = again.list("task")[0]!;
  refuse = false;
  again.retry("task", failed.localId);
  await sleep(1);
  check("a failed attach is retried without sending the bytes again", [failed.state, failed.retryable, placed, sending.length - before, again.list("task").length], ["failed", true, ["f_t"], 1, 0]);
  again.add("slot", "w", [sized("x", 1)]);
  sending[sending.length - 1]!.fail(new ApiError(413, "file_too_large", "x"));
  await sleep(1);
  check("a refusal about the file offers no retry and holds the send", [again.list("slot")[0]!.retryable, sendable(again.list("slot")).failed], [false, true]);
}

process.stdout.write("\nthe team page: order, ties and labels\n");
{
  const { placeAt, positionFor, stages, under, blocking, overdue, marked, hiddenWords, byPosition } = await import("../src/team/ties.js");
  const { applyEvent } = await import("../src/team/apply.js");
  const { pageOf, sorted } = await import("../src/team/board/view.js");
  const { TeamStore } = await import("../src/team/store.js");
  const { ApiError } = await import("../src/http.js");
  type Task = import("../src/team/types.js").Task;
  const one = (id: string, position: number, extra: Partial<Task> = {}): Task =>
    filledTask({ id, number: 1, title: id, description: "", status: "todo", agentId: null, createdBy: "u", createdAt: 0, updatedAt: 0, run: null, projectId: null, key: id, position, ...extra });
  const column = [one("a", 1), one("b", 2), one("c", 3)];

  check("lower is higher in a column", sorted([column[2]!, column[0]!, column[1]!], "manual").map((task) => task.id), ["a", "b", "c"]);
  check("a place is named by its neighbours, the card itself not counted", [placeAt(column, "c", 0), placeAt(column, "a", 1), placeAt(column, "x", 9), placeAt([], "x", 0)], [
    { above: null, below: "a" }, { above: "b", below: "c" }, { above: "c", below: null }, { above: null, below: null },
  ]);
  check("and is drawn where the server would put it", [positionFor(column, "c", "a", "b"), positionFor(column, "a", "c", null), positionFor(column, "c", null, "a"), positionFor(column, "x", null, null)], [1.5, 4, 0, 0]);
  check("a closed column is drawn in smaller pieces than an open one", [pageOf("done"), pageOf("cancelled"), pageOf("todo")], [30, 30, 100]);

  const family = [one("p", 0), one("s2", 2, { parentId: "p", stage: 2 }), one("s0", 1, { parentId: "p" }), one("s1", 3, { parentId: "p", stage: 1 }), one("g", 4, { parentId: "s1", blockedBy: ["p"] })];
  check("subtasks stand by stage, those with none last", stages(family.filter((task) => task.parentId === "p")).map((group) => [group.stage, group.tasks.map((task) => task.id)]), [[1, ["s1"]], [2, ["s2"]], [null, ["s0"]]]);
  check("the whole tree under a task is found", [...under(family, "p")].sort(), ["g", "p", "s0", "s1", "s2"]);
  check("who waits for a task is read off the others", blocking(family, "p").map((task) => task.id), ["g"]);
  check("unseen blockers are counted in words", [hiddenWords(2, 1), hiddenWords(1, 0)], ["and 2 more you cannot see", "1 more you cannot see"]);
  const noon = new Date(2026, 4, 10, 12).getTime();
  check("a due day is late only after it, and never once closed", [overdue({ dueOn: "2026-05-09", status: "todo" }, noon), overdue({ dueOn: "2026-05-10", status: "todo" }, noon), overdue({ dueOn: "2026-05-01", status: "done" }, noon)], [true, false, false]);
  check("a match is cut out as text, patterns taken literally", marked("a <b> (x) A", "(x) a").filter((part) => part.hit).map((part) => part.text), ["a", "(x) A"]);

  const held = { workspace: null, workspaces: [], tasks: [one("a", 1, { labelIds: ["l"] }), one("b", 2)], agents: [], members: [], projects: [], runs: new Map(), peopleTick: 0, talk: new Map(), labels: [{ id: "l", name: "x", color: "red" as const }], deleted: new Set<string>() };
  const without = applyEvent(held, { seq: 1, kind: "label.deleted", data: { id: "l" } }).patch;
  check("a deleted label leaves its tasks without an event for each", [without.labels, without.tasks?.[0]?.labelIds], [[], []]);
  check("labels stay by name", applyEvent(held, { seq: 1, kind: "label.created", data: { id: "m", name: "a", color: "blue" } }).patch.labels?.map((label) => label.name), ["a", "x"]);
  const gone = applyEvent(held, { seq: 1, kind: "task.deleted", data: { id: "a" } }).patch;
  check("a task deleted by another goes, and is remembered as deleted", [gone.tasks?.map((task) => task.id), [...(gone.deleted ?? [])]], [["b"], ["a"]]);

  let lists = 0;
  const said: string[] = [];
  const client = {
    extras: null,
    signedIn: () => true,
    workspaces: async () => [{ id: "w", name: "W", slug: "w", prefix: "W", role: "owner", pinned: false }],
    me: async () => ({ id: "u", name: "u" }),
    myInvitations: async () => [],
    tasks: async () => ((lists += 1), { tasks: lists === 1 ? column : [column[1]!, column[0]!, column[2]!], seq: 0 }),
    agents: async () => [],
    machines: async () => [],
    members: async () => [],
    projects: async () => [],
    labels: async () => [],
    subscribe: () => () => {},
    moveTask: async () => {
      throw new ApiError(409, "order_changed", "no");
    },
  } as unknown as import("../src/team/api.js").TeamClient;
  // The store reads the address as it starts, and the stubbed window has no hash.
  (window.location as unknown as { hash: string }).hash ??= "";
  const store = TeamStore.create(client, (text) => said.push(text));
  await store.start();
  check("the fake workspace opened", [store.get().phase, store.get().error], ["ready", null]);
  const moving = store.moveTask("c", { above: null, below: "a" });
  check("a moved card is drawn in its place at once", sorted(store.get().tasks, "manual").map((task) => task.id), ["c", "a", "b"]);
  await moving;
  check("a refused order puts it back, reads the column again and says so", [store.get().tasks.map((task) => task.id), store.get().tasks.find((task) => task.id === "c")?.position, lists, said.length], [["b", "a", "c"], 3, 2, 1]);
  check("order is by position then", [...store.get().tasks].sort(byPosition).map((task) => task.id), ["a", "b", "c"]);
}

process.stdout.write("\nthe team page: the inbox\n");
{
  const { noticeWords, sleepUntil, ownTime } = await import("../src/team/inbox.js");
  const { InboxBox, NO_INBOX } = await import("../src/team/inboxBox.js");
  type Row = import("../src/team/types.js").InboxRow;
  const names = { person: () => "Mira", agent: (id: string) => (id === "g" ? "Builder" : "an agent"), project: () => "p", status: () => "In review", task: () => "t", label: () => "l" };
  const said = (kind: string | null, details: unknown = null, type = "person", id = "u2"): string => noticeWords({ kind, details, actor: { type, id } }, names, "u1");
  check("a row says what happened and who did it", [said("mentioned"), said("status_changed", { from: "todo", to: "in_review" }), said("task_failed", null, "agent", "g")], [
    "Mira mentioned you", "Mira moved it to In review", "Builder's run failed",
  ]);
  check("an assignment names the reader, an agent or a person", [said("assignee_changed", { to: "u1" }), said("assignee_changed", { to: "g" }), said("assignee_changed", { to: null })], [
    "Mira assigned it to you", "Mira assigned it to Builder", "Mira unassigned it",
  ]);
  check("the system is nobody, and an unknown kind is not thrown on", [said("due_date_changed", { to: "2027-01-04" }, "system"), said("something_new")], ["The due date is now 2027-01-04", "Updated"]);

  const friday = new Date(2026, 11, 25, 15, 30).getTime();
  const monday = new Date(2026, 11, 28, 15, 30).getTime();
  check("tomorrow and next week begin at nine, next week on a Monday", [sleepUntil("hour", friday) - friday, sleepUntil("tomorrow", friday), sleepUntil("week", friday), sleepUntil("week", monday)], [
    3_600_000, new Date(2026, 11, 26, 9).getTime(), new Date(2026, 11, 28, 9).getTime(), new Date(2027, 0, 4, 9).getTime(),
  ]);
  check("an own time is ahead and within a year", [ownTime("", friday), ownTime("2026-12-25T15:00", friday), ownTime("2028-01-01T09:00", friday), ownTime("2026-12-25T16:00", friday)], [
    null, null, null, new Date(2026, 11, 25, 16).getTime(),
  ]);

  const row = (taskId: string, unread: boolean): Row => ({
    taskId, key: taskId, title: taskId, unread, kind: "new_comment", level: "info", actor: null, at: 0, commentId: null, runId: null, excerpt: null, details: null, snoozedUntil: null, archivedAt: null, target: { commentId: "c" },
  });
  const calls: string[] = [];
  let reads = 0;
  let held: import("../src/team/inboxBox.js").InboxState & { workspace: { id: string } } = { ...NO_INBOX, workspace: { id: "w" } };
  const client = {
    inbox: async () => ((reads += 1), await sleep(1), [row("a", true), row("b", false)]),
    snoozedInbox: async () => [],
    inboxRow: async (_w: string, t: string, action: string) => void calls.push(`${action} ${t}`),
    inboxAll: async (_w: string, action: string) => void calls.push(action),
    snooze: async (_w: string, t: string) => void calls.push(`snooze ${t}`),
    unsnooze: async (_w: string, t: string, read: boolean) => void calls.push(`unsnooze ${t} ${read}`),
    readTask: async (_w: string, t: string) => void calls.push(`task ${t}`),
  } as unknown as import("../src/team/api.js").TeamClient;
  const box = InboxBox.create({ client, get: () => held, set: (patch) => (held = { ...held, ...patch }), refused: () => calls.push("refused"), signedOut: () => {} });
  await Promise.all([box.load(), box.load(), box.load()]);
  check("reads asked for during a read are made as one after it", [reads, held.inbox?.length], [2, 2]);
  const undo = async (): Promise<void> => {
    held.undo?.back();
    await sleep(10);
  };
  await box.row("a", "archive");
  await undo();
  await box.all("read-all");
  await undo();
  await box.all("archive-read");
  await undo();
  await box.snooze(row("b", false), Date.now() + 1000);
  await undo();
  check("each action is undone by its opposite, a bulk one over the rows it touched", calls.splice(0), [
    "archive a", "unarchive a", "read-all", "unread a", "archive-read", "unarchive b", "snooze b", "unsnooze b true",
  ]);
  check("and an undo offers no undo of its own", held.undo, null);
  await box.open(row("a", true));
  check("opening reads the task and remembers where to go", [calls, held.focus], [["task a"], { taskId: "a", commentId: "c" }]);
  held = { ...held, marks: new Set(["a", "b"]) };
  await box.readTask("a");
  check("reading a task takes its dot off and no other", [...held.marks], ["b"]);
  (client as { inboxSummary: unknown }).inboxSummary = async () => [{ id: "w", unread: 9 }, { id: "x", unread: 2 }];
  const before = reads;
  await box.loadSummary();
  check("the summary marks other workspaces, and a count that differs reads the inbox again", [held.elsewhere.get("x"), reads - before], [2, 1]);
  box.heard({ seq: 1, kind: "task.deleted", data: { id: "a" } });
  check("a deleted task takes its row with it", held.inbox?.map((one) => one.taskId), ["b"]);
  box.reset();
}

process.stdout.write("\nthe team page: a chat's feed, queue, draft and send key\n");
{
  const { mergeNewest, addOlder, keyedSend, returned, EMPTY_INPUT } = await import("../src/team/chat/model.js");
  const { demoChat } = await import("../src/team/chat/demo.js");
  const said = (id: string): import("../src/team/chat/model.js").ChatMessage => ({ id, chatId: "c", by: "person", kind: "message", text: id, files: [], runId: null, at: 0, editedAt: null });
  const ids = (feed: { messages: { id: string }[] }): string => feed.messages.map((one) => one.id).join("");
  const first = mergeNewest(undefined, { messages: [said("d"), said("c")], next: "c" });
  const whole = addOlder(first, { messages: [said("b"), said("a")], next: null });
  check("a feed reads oldest first, older pages above", [ids(first), ids(whole)], ["cd", "abcd"]);
  const again = mergeNewest(whole, { messages: [said("e"), said("c")], next: "c" });
  check("a newest page replaces its part and keeps what is older", [ids(again), again.next], ["abce", null]);
  check("after a gap the older part is read again", ids(mergeNewest(whole, { messages: [said("z"), said("y")], next: "y" })), "yz");

  let made = 0;
  const make = (): string => `k${(made += 1)}`;
  const one = keyedSend({ ...EMPTY_INPUT, text: "hello" }, [], make);
  check("the same content goes with the same key, other content with a new one", [keyedSend(one, [], make).key, keyedSend({ ...one, text: "other" }, [], make).key], ["k1", "k2"]);

  const chat = demoChat({ me: "u", now: Date.now(), events: new Map(), script: [{ kind: "text", data: {} }], stepMs: 60_000, file: () => Promise.reject(new Error("no file")), changed: () => {}, deleted: () => {}, ran: () => {} });
  const c = (await chat.create("w", "g")).id;
  const send = (text: string, key: string): ReturnType<typeof chat.send> => chat.send("w", c, { text, key });
  const head = await send("one", "1");
  check("a repeat with its key answers the first message", (await send("one", "1")).message.id, head.message.id);
  const second = await send("two", "2");
  const third = await send("three", "3");
  const texts = async (): Promise<string[]> => (await chat.queue("w", c)).waiting.map((each) => each.message.text);
  check("messages wait in sending order, out of the feed", [second.waiting, await texts(), (await chat.messages("w", c, null)).messages.length], [true, ["two", "three"], 1]);
  await chat.editWaiting("w", c, second.message.id, "two, better");
  await chat.dropWaiting("w", c, third.message.id, true);
  const drafts = await chat.drafts("w");
  check("one is edited, one returned as a draft", [await texts(), drafts.map((each) => each.text)], [["two, better"], ["three"]]);
  check("a draft goes into an empty input alone", [returned(drafts, c, EMPTY_INPUT, 0)?.text, returned(drafts, c, one, 0), returned(drafts, c, EMPTY_INPUT, 1)], ["three", null, null]);
  await chat.stop("w", c);
  check("stop before a word returns the message and starts the next", [(await chat.drafts("w")).map((each) => each.text), (await chat.queue("w", c)).head?.message.text], [["three", "one"], "two, better"]);
  await chat.remove("w", c);
}

process.stdout.write("\nthe team page: projects\n");
{
  const { late, mayDeleteAll, pickable, progressOf, projectCan, projectRefusal } = await import("../src/team/projects/words.js");
  const { ApiError: Refused } = await import("../src/http.js");
  const { applyEvent } = await import("../src/team/apply.js");
  const { createDemoClient } = await import("../src/team/demo.js");
  const { TeamStore } = await import("../src/team/store.js");

  check("cancelled tasks count on neither side", progressOf({ progress: { total: 5, done: 2, cancelled: 1 } }), { done: 2, total: 4 });
  const now = new Date(2026, 11, 26, 12).getTime();
  check("a due date passed is late until the project is closed", [late({ dueOn: "2026-12-25", status: "planned" }, now), late({ dueOn: "2026-12-26", status: "planned" }, now), late({ dueOn: "2026-12-25", status: "completed" }, now)], [true, false, false]);
  const shelf = [blankProject("a", "A"), blankProject("b", "B", "workspace", { archived: true })];
  check("an archived project is not offered, but the one a task is in stays named", [pickable(shelf, null).map((one) => one.value), pickable(shelf, "b").map((one) => one.label)], [["a"], ["A", "B (archived)"]]);

  const open = blankProject("p", "P", "workspace", { createdBy: "maker" });
  const closed = blankProject("p", "P", "private", { createdBy: "maker", manager: "u" });
  check("a guest may do nothing to a project", projectCan("guest", "maker", open), { edit: false, lead: false, remove: false });
  check("a member edits an open one, and deletes only one they made", [projectCan("member", "u", open), projectCan("member", "maker", open).remove], [{ edit: true, lead: true, remove: false }, true]);
  check("of a private one only who manages it changes the lead", [projectCan("member", "u", closed).lead, projectCan("member", "other", closed).lead], [true, false]);
  const tasks = [{ projectId: "p", createdBy: "u" }, { projectId: "p", createdBy: "u" }, { projectId: null, createdBy: "v" }];
  const two = { id: "p", progress: { total: 2, done: 0, cancelled: 0 } };
  check("deleting the tasks takes an admin unless all are one's own", [mayDeleteAll("admin", "v", two, tasks), mayDeleteAll("member", "u", two, tasks), mayDeleteAll("member", "v", two, tasks)], [true, true, false]);
  check("the archive refusals read as sentences", [projectRefusal(new Refused(409, "project_archived", "x"))?.startsWith("That project is archived"), projectRefusal(new Refused(409, "project_not_archived", "x"))?.startsWith("That project is not archived"), projectRefusal(new Refused(404, "not_found", "x"))], [true, true, null]);

  const held = { workspace: null, workspaces: [], tasks: [], agents: [], members: [], projects: [open], runs: new Map(), peopleTick: 0, talk: new Map(), labels: [], deleted: new Set<string>() };
  const tick = (data: typeof open): number | undefined => applyEvent(held, { seq: 1, kind: "project.changed", data }).patch.peopleTick;
  check("new numbers do not have the people read again, a new lead does", [tick({ ...open, progress: { total: 1, done: 1, cancelled: 0 } }), tick({ ...open, leadType: "person", leadId: "u" })], [undefined, 1]);

  (window as unknown as { setInterval: () => number }).setInterval ??= () => 0;
  (window.location as unknown as { hash: string }).hash ??= "";
  const said: string[] = [];
  const store = TeamStore.create(createDemoClient(), (text) => said.push(text));
  await store.start();
  const one = (id: string): ReturnType<typeof blankProject> | undefined => store.get().projects.find((each) => each.id === id);
  const inside = (id: string): number => store.get().tasks.filter((task) => task.projectId === id).length;
  const before = one("p_web")!.progress;
  const moved = store.get().tasks.find((task) => task.projectId === "p_web" && task.status === "todo")!;
  await store.patchTask(moved.id, { status: "done" });
  check("a finished task moves its project's numbers", one("p_web")!.progress.done, before.done + 1);
  await store.archiveProject("p_web", true);
  check("archiving is drawn at once", one("p_web")?.archived, true);
  check("and nothing is made in it", [await store.createTask({ title: "x", projectId: "p_web" }), said.at(-1)?.startsWith("That project is archived")], [null, true]);
  await store.archiveProject("p_web", true);
  check("archiving twice says so", said.at(-1), "That project was already archived.");
  const count = inside("p_daemon");
  check("a private project with tasks asks what becomes of them", [await store.deleteProject("p_daemon", null), one("p_daemon") !== undefined], [{ ask: count }, true]);
  const all = store.get().tasks.length;
  await store.deleteProject("p_daemon", "keep");
  check("keeping them leaves them in no project", [one("p_daemon"), inside("p_daemon"), store.get().tasks.length], [undefined, 0, all]);
  const gone = inside("p_web");
  await store.deleteProject("p_web", "delete");
  check("deleting them takes them along", [one("p_web"), store.get().tasks.length, gone > 0], [undefined, all - gone, true]);
  store.signedOut();
}

process.stdout.write("\nthe team page: many tasks at once, and duplicates\n");
{
  const { rangeOf, kept, triedFirst, tally, summaryWords, wholeRefusal, reasonWords } = await import("../src/team/board/select.js");
  const { marking, duplicateWords, REFUSALS } = await import("../src/team/ties.js");
  const order = ["a", "b", "c", "d"];
  check("a range takes both ends, whichever way it is drawn", [rangeOf(order, "b", "d"), rangeOf(order, "c", "a")], [["b", "c", "d"], ["a", "b", "c"]]);
  check("an anchor that is gone leaves the card pressed", [rangeOf(order, "z", "c"), rangeOf(order, "a", "z")], [["c"], []]);
  const chosen = new Set(["a", "b"]);
  check("what disappears leaves the selection, and nothing else changes it", [[...kept(chosen, new Set(["b", "c"]))], kept(chosen, new Set(order)) === chosen], [["b"], true]);
  check("only what may start or be refused is tried first", [{ status: "todo" as const }, { agentId: null }, { projectId: "p" }, { priority: "low" as const }, {}].map(triedFirst), [true, true, true, false, false]);
  const done = tally([
    { id: "a", result: "changed" },
    { id: "b", result: "same" },
    { id: "c", result: "skipped", reason: "agent_archived" },
    { id: "d", result: "skipped", reason: "agent_archived" },
  ]);
  check("the skipped are gathered by why", [done.changed, done.same, done.skipped, done.why], [1, 1, 2, [{ reason: "agent_archived", ids: ["c", "d"] }]]);
  check("and said in words", [summaryWords(done, 1), reasonWords("agent_archived"), reasonWords("odd_case")], ["1 task changed, 1 already so, 2 skipped, 1 run started.", "That agent is archived", "Refused: odd case"]);
  check("a refusal of the whole says that nothing was written", wholeRefusal("project_archived", "x"), "Nothing was changed: that project is archived.");
  check("a mark cancels, and another status takes it off", [marking({ duplicateOf: "a" }).status, marking({ status: "todo" }).duplicateOf, "duplicateOf" in marking({ status: "cancelled" })], ["cancelled", null, false]);
  const name = (id: string): string => `#${id}`;
  check("its history entry reads with and without the tasks it names", [duplicateWords("Rin", { to: "1" }, name), duplicateWords("Rin", { from: "1" }, name), duplicateWords("Rin", {}, name)], [
    "Rin marked it as a duplicate of #1", "Rin removed the mark of a duplicate of #1", "Rin changed the duplicate mark",
  ]);
  check("both refusals of a mark have their sentence", Object.keys(REFUSALS).sort(), ["duplicate_target_is_duplicate", "task_has_duplicates"]);

  const { demoBatch } = await import("../src/team/demoBatch.js");
  const tasks = [filledTask({ id: "a", status: "todo", agentId: null, projectId: "p_cp", title: "" }), filledTask({ id: "b", status: "todo", agentId: null, projectId: null, title: "" })] as Task[];
  const patched: string[] = [];
  const batch = demoBatch({ tasks, agents: [{ id: "g_scout" } as never], patch: async (id) => (patched.push(id), tasks[0]!), remove: async () => {} });
  const tried = await batch.batchTasks("w", { ids: ["a", "b", "z"], change: { agentId: "g_scout" }, dryRun: true });
  check("a try writes nothing and counts what would start", [tried.results.map((one) => one.result), tried.started, patched], [["skipped", "changed", "skipped"], 1, []]);
}

process.stdout.write("\nthe team page: adding a machine\n");
{
  const { linkStep, removalWords } = await import("../src/team/people/machineWords.js");
  const { demoMachines } = await import("../src/team/demoMachines.js");
  const { installCommand } = await import("../src/enrollment.js");
  const step = (away: boolean, online: boolean): boolean[] => Object.values(linkStep(away, online));
  check("a new machine is linked when it comes online", [step(true, false), step(true, true)], [[true, false], [true, true]]);
  check("one already online is not, until it has been away", [step(false, true), step(false, false)], [[false, false], [true, false]]);
  check("removing says who lives there", [removalWords([]), removalWords([{ name: "Builder" }]).includes(": Builder.")], ["No agent of this workspace lives on it.", true]);
  const waiting: (() => void)[] = [];
  const calls = demoMachines((run) => waiting.push(run));
  const made = await calls.addMachine("desk");
  const seen = async (): Promise<boolean | undefined> => (await calls.machines("w")).find((one) => one.id === made.machineId)?.online;
  check("an added machine is the person's before it links", [(await calls.ownMachines()).some((one) => one.id === made.machineId && !one.enrolled), await seen()], [true, undefined]);
  for (const run of waiting) run();
  check("and is online once it has", await seen(), true);
  check("the command carries the code to the server's address", installCommand(made.address, made.code), "curl -fsSL 'https://team.example.com/install.sh' | sh -s -- --enroll-code 'demo-code'");
  await calls.removeMachine(made.machineId);
  const { unsaid } = await import("../src/team/people/machineWords.js");
  const left = unsaid(await calls.machines("w"), await calls.ownMachines());
  check("what identity removed is still to be told to the team server", left, { forget: [made.machineId], rename: [] });
  await calls.forgetMachine(made.machineId);
  check("and once told it is gone from both lists", [(await calls.ownMachines()).some((one) => one.id === made.machineId), await seen()], [false, undefined]);
  check(
    "a new name is told, another's machine and a hidden one are left alone",
    unsaid([{ id: "a", name: "old", mine: true }, { id: "b", name: "theirs", mine: false }, { id: "c", name: "x", mine: true }], [{ id: "a", name: "new" }, { id: "c", name: "y", hidden: true }]),
    { forget: [], rename: [{ id: "a", name: "new" }] },
  );
}

process.stdout.write("\nthe team page: a password that must be changed\n");
{
  const { TeamStore } = await import("../src/team/store.js");
  const { createDemoClient } = await import("../src/team/demo.js");
  let owes = true;
  let refuse = (): void => {};
  const demo = createDemoClient();
  const store = TeamStore.create(
    {
      ...demo,
      me: async () => ({ id: "Rin", name: "Rin", mustChangePassword: owes }),
      changePassword: async () => {
        owes = false;
      },
      watchPassword: (owed) => (refuse = owed),
    },
    () => {},
  );
  await store.start();
  check("asked for right after sign-in, with no workspace opened", [store.get().passwordOwed, store.get().workspace], [true, null]);
  await store.client.changePassword("given", "a new password");
  await store.start();
  check("and once changed the workspace opens", [store.get().passwordOwed, store.get().phase], [false, "ready"]);
  refuse();
  check("a later refusal asks again", [store.get().passwordOwed, store.get().phase], [true, "loading"]);
  store.signedOut();
  check("signing out leaves it behind", [store.get().passwordOwed, store.get().phase], [false, "signedout"]);
  refuse();
  check("and a late refusal does not bring it back", store.get().passwordOwed, false);
}

process.stdout.write("\nthe team page: feed events applied in groups\n");
{
  const { FeedQueue } = await import("../src/team/queue.js");
  const groups: number[][] = [];
  const frames: (() => void)[] = [];
  const queue = FeedQueue.create((events) => groups.push(events.map((one) => one.seq)), (run) => (frames.push(run), () => {}));
  const hidden = (seq: number): import("../src/team/types.js").FeedEvent => ({ seq, kind: "hidden" });
  [1, 2, 3].forEach((seq) => queue.push(hidden(seq)));
  check("one frame is asked for however many come", [frames.length, groups], [1, []]);
  frames[0]!();
  queue.push(hidden(4));
  queue.drop();
  frames[1]!();
  queue.flush();
  check("they are applied together and in order, and what is dropped never", groups, [[1, 2, 3]]);

  const { TeamStore } = await import("../src/team/store.js");
  type Listener = import("../src/team/feed.js").FeedListener;
  const feeds: Listener[] = [];
  const answers: Record<string, unknown> = { tasks: { tasks: [], seq: 0 } };
  const calls = (): unknown => new Proxy({}, { get: (_, name: string) => (name === "then" ? undefined : () => Promise.resolve(answers[name] ?? [])) });
  const client = new Proxy(
    { chat: calls(), extras: null, subscribe: (_w: string, _after: number, listener: Listener) => (feeds.push(listener), () => {}) } as Record<string, unknown>,
    { get: (own, name: string) => own[name] ?? (calls() as Record<string, unknown>)[name] },
  ) as unknown as import("../src/team/api.js").TeamClient;
  const store = TeamStore.create(client, () => {});
  const workspace = (id: string): import("../src/team/types.js").Workspace => ({ id, name: id, slug: id, prefix: "T", role: "member", pinned: false });
  const made = (seq: number, title: string): import("../src/team/types.js").FeedEvent => ({ seq, kind: "task.changed", data: filledTask({ id: `t${seq % 2}`, title }) as Task });
  await store.open(workspace("one"));
  await sleep(0);
  let told = 0;
  store.subscribe(() => (told += 1));
  ["a", "b", "c", "d"].forEach((title, index) => feeds[0]!.event(made(index + 1, title)));
  check("nothing is drawn before the frame", [told, store.get().tasks.length], [0, 0]);
  await sleep(250);
  check("a group tells the page once, the last word last", [told, store.get().tasks.map((one) => one.title)], [1, ["c", "d"]]);
  feeds[0]!.event(made(5, "e"));
  await store.deleteTask("t1");
  await sleep(250);
  check("what waits is applied before the page's own change", store.get().tasks.map((one) => one.id), ["t0"]);
  feeds[0]!.event(made(6, "stale"));
  await store.open(workspace("two"));
  feeds[0]!.event(made(7, "late"));
  await sleep(250);
  check("nothing is applied after a switch", store.get().tasks, []);
  feeds[1]!.event(made(8, "gone"));
  store.signedOut();
  await sleep(250);
  check("nor after signing out", [store.get().phase, store.get().tasks], ["signedout", []]);
}

process.stdout.write("\nthe team page: a person at their own machine's session\n");
{
  const { SessionConnection, TAIL } = await import("../src/team/session/connection.js");
  const { holdingRun, mayOpenSession } = await import("../src/team/session/open.js");
  type Socket = import("../src/team/session/connection.js").SessionSocket;
  type Deps = import("../src/team/session/connection.js").SessionDeps;

  const event = (seq: number) => ({ seq, ts: seq, event: { type: "text", role: "agent", thought: false, text: `${seq} `, messageId: "m" } });
  const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => event(from + index));
  let lastSeq = TAIL + 100;
  let status = "idle";
  let offline = false;
  let lose = false;
  let time = 0;
  const calls: string[] = [];
  const sockets: (Socket & { path: string; shut: boolean })[] = [];
  const timers: { run: () => void; ms: number; on: boolean }[] = [];
  const snapshot = () => ({ status, agentSessionId: "a", firstSeq: 1, lastSeq, pendingPermissions: [] });
  const reply = (code: number, body: unknown) => ({ status: code, ok: code < 300, json: async () => body });
  const deps: Deps = {
    auth: () => ({ authorization: "Bearer me" }),
    now: () => time,
    later: (run, ms) => {
      const timer = { run, ms, on: true };
      timers.push(timer);
      return () => void (timer.on = false);
    },
    socket: (path) => {
      const socket = { path, shut: false, onmessage: null, onclose: null, close: () => void (socket.shut = true) } as Socket & { path: string; shut: boolean };
      sockets.push(socket);
      return socket;
    },
    fetch: async (url, init) => {
      const short = url.replace("/team/v1/machines/m1", "");
      calls.push(`${init.method} ${short}${init.body === undefined ? "" : ` ${init.body}`}`);
      if (url === "/v1/tokens") return reply(200, { token: "mt", expiresAt: 900_000, serverTime: 0 });
      if (url.endsWith("/tickets")) return reply(200, { ticket: "one-use" });
      if (offline) return reply(503, { error: { code: "machine_offline", message: "offline" } });
      if (url.includes("/events")) {
        const query = new URL(url, "http://x").searchParams;
        const since = Number(query.get("since"));
        return reply(200, { events: range(since + 1, Math.min(since + Number(query.get("limit")), since + 150, lastSeq)), firstSeq: 1, lastSeq, dropped: 0, gap: false });
      }
      if (lose && url.endsWith("/prompt")) throw new TypeError("network");
      if (url.endsWith("/resume")) status = "idle";
      return reply(200, { session: snapshot() });
    },
  };
  const send = (socket: Socket, frame: unknown): void => socket.onmessage?.({ data: JSON.stringify(frame) });
  const hello = (socket: Socket & { path: string }): void => {
    const since = Number(new URL(socket.path, "http://x").searchParams.get("since"));
    send(socket, { type: "hello", instanceId: "i", session: snapshot(), firstSeq: 1, lastSeq, since, gap: false });
  };
  const seqs = () => connection.get().events.map((one) => one.seq);
  const whole = () => [seqs().length, seqs()[0], seqs().at(-1), new Set(seqs()).size];
  const connection = SessionConnection.start("m1", "s1", deps);
  await sleep(5);
  const dialled = sockets[0]!;
  check("the socket goes on from the tail, with the ticket and no token in its address", dialled.path, "/team/v1/machines/m1/live/sessions/s1/stream?since=100&ticket=one-use");
  check("the token is asked of identity and sent beside the credential", [calls[0], calls.filter((one) => one.startsWith("POST /v1/tokens")).length], ['POST /v1/tokens {"machine":"m1"}', 1]);
  hello(dialled);
  send(dialled, { type: "events", events: range(101, lastSeq) });
  check("the replay is held in order", whole(), [TAIL, 101, lastSeq, TAIL]);
  await connection.older();
  check("earlier ones are paged in, a page at a time, to the start", [...whole(), connection.get().older], [lastSeq, 1, lastSeq, lastSeq, false]);

  const held = lastSeq;
  offline = true;
  dialled.onclose?.({ code: 1006 });
  timers.filter((one) => one.on && one.ms < 10_000).at(-1)!.run();
  await sleep(5);
  check("a machine that went away is said, and dialled again", [connection.get().phase, connection.get().offline, timers.at(-1)!.on], ["waiting", true, true]);
  offline = false;
  lastSeq = held + 3_000;
  connection.wake();
  await sleep(5);
  const back = sockets.at(-1)!;
  check("after a break it asks from the last event held", new URL(back.path, "http://x").searchParams.get("since"), String(held));
  send(back, { type: "hello", instanceId: "j", session: snapshot(), firstSeq: 1, lastSeq, since: lastSeq - 2_000, gap: false });
  send(back, { type: "lagged", from: held + 1, to: lastSeq - 2_000, dropped: 1_000, reason: "backlog" });
  send(back, { type: "events", events: range(lastSeq - 1_999, lastSeq) });
  send(back, { type: "events", events: range(lastSeq - 5, lastSeq) });
  await sleep(20);
  check("what the replay skipped is read, with nothing twice or missing", [...whole(), seqs().every((seq, index) => seq === index + 1)], [lastSeq, 1, lastSeq, lastSeq, true]);

  time = 850_000;
  timers.filter((one) => one.on && one.ms > 10_000).at(-1)!.run();
  await sleep(5);
  const renewed = sockets.at(-1)!;
  check("the token is renewed before it ends, over a second socket", [calls.filter((one) => one.startsWith("POST /v1/tokens")).length, renewed !== back, back.shut], [2, true, false]);
  hello(renewed);
  check("and the old socket is closed once the new one speaks", [back.shut, connection.get().phase], [true, "live"]);

  status = "exited";
  send(renewed, { type: "snapshot", session: snapshot() });
  calls.length = 0;
  const said = await connection.say("go on", "k1");
  check("an ended session is taken up again before the words", [said.kind, calls.map((one) => one.split(" ").slice(0, 2).join(" "))], ["sent", ["POST /live/sessions/s1/resume", "POST /live/sessions/s1/prompt"]]);
  lose = true;
  calls.length = 0;
  const lost = await connection.say("again", "k2");
  check("a lost answer is said, and nothing is sent twice by itself", [lost.kind, calls.length, calls[0]], ["unsure", 1, 'POST /live/sessions/s1/prompt {"text":"again","key":"k2"}']);
  offline = true;
  lose = false;
  check("a machine that is off took nothing", (await connection.say("x", "k3")).kind, "refused");
  connection.close();
  check("leaving closes the socket", renewed.shut, true);

  const run = { id: "r1", status: "running", sessionId: "s1" } as never;
  check("a live run holds its session, a finished one does not", [holdingRun("s1", [{ run } as never], new Map()) !== null, holdingRun("s1", [{ run } as never], new Map([["t", [{ id: "r1", status: "succeeded", sessionId: "s1" } as never]]])) !== null], [true, false]);
  const machines = [{ id: "a", mine: true, online: true }, { id: "b", mine: false, online: true }, { id: "c", mine: true, online: false }] as never;
  check("only the owner of an online machine is offered the session", ["a", "b", "c", "d"].map((id) => mayOpenSession(machines, id)), [true, false, false, false]);
  check("its address carries both ids", [parseRoute("#/w/acme/work/session/m1/s1").id, parseRoute("#/w/acme/work/session/m1/s1").sub], ["m1", "s1"]);
}
