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
  check("by last update it lands on top, a drop being an update", dropIndex(column, card, { key: "updatedAt", dir: "desc" }), 0);
  check("by priority it leads its own rank", dropIndex(column, card, { key: "priority", dir: "asc" }), 1);
  check("by title it takes its letter's place", dropIndex(column, card, { key: "title", dir: "asc" }), 1);
  check("an empty column has one place", dropIndex([], card, { key: "title", dir: "asc" }), 0);
  check("a card already there is not counted against itself", dropIndex([...column, card], card, { key: "title", dir: "asc" }), 1);
}

const { applyEvent } = await import("../src/team/apply.js");
const { rightsOf, memberActions, projectRights } = await import("../src/team/roles.js");
const { parseRoute, at } = await import("../src/team/route.js");
const { refusalWords, stateWords, workspaceField } = await import("../src/team/join/refusals.js");
const { applyView, DEFAULT_DEFINITION } = await import("@reemoat/protocol");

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
  check("the board filters by project", ["p", "none"].map((id) => applyView(tasks, { ...DEFAULT_DEFINITION, filter: { match: "all", rules: [{ field: "project", values: [id] }] } }, { me: "u", myAgents: [], projects: [], subscribed: [], unread: [], today: "2026-01-01", tz: "UTC" }).tasks.length), [1, 1]);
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
    "Rin changed status from TODO to DONE", "Rin assigned it to Ada", "Rin removed the assignee",
  ]);
  check("a project not named is not guessed at", [talk.eventWords(event("project", { from: "p" }), names), talk.eventWords(event("project", {}), names)], ["Rin removed it from the project Web", "Rin changed the project"]);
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
  const { pageOf } = await import("../src/team/board/view.js");
  const { TeamStore } = await import("../src/team/store.js");
  const { ApiError } = await import("../src/http.js");
  type Task = import("../src/team/types.js").Task;
  const one = (id: string, position: number, extra: Partial<Task> = {}): Task =>
    filledTask({ id, number: 1, title: id, description: "", status: "todo", agentId: null, createdBy: "u", createdAt: 0, updatedAt: 0, run: null, projectId: null, key: id, position, ...extra });
  const column = [one("a", 1), one("b", 2), one("c", 3)];

  check("lower is higher in a column", [column[2]!, column[0]!, column[1]!].sort(byPosition).map((task) => task.id), ["a", "b", "c"]);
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
    statuses: async () => [],
    properties: async () => [],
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
  check("a moved card is drawn in its place at once", [...store.get().tasks].sort(byPosition).map((task) => task.id), ["c", "a", "b"]);
  await moving;
  check("a refused order puts it back, reads the column again and says so", [store.get().tasks.map((task) => task.id), store.get().tasks.find((task) => task.id === "c")?.position, lists, said.length], [["b", "a", "c"], 3, 2, 1]);
  check("order is by position then", [...store.get().tasks].sort(byPosition).map((task) => task.id), ["a", "b", "c"]);
}

process.stdout.write("\nthe team page: the inbox\n");
{
  const { noticeWords, ownTime } = await import("../src/team/inbox.js");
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
  check("only a chat out of the archive is deleted", await chat.remove("w", c).then(() => "gone", (error: { code?: string }) => error.code), "chat_active");
  await chat.patch("w", c, { status: "archived" });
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
  check("both refusals of a mark have their sentence", ["duplicate_target_is_duplicate", "task_has_duplicates"].filter((code) => REFUSALS[code] === undefined), []);

  const { demoBatch } = await import("../src/team/demoBatch.js");
  const tasks = [filledTask({ id: "a", status: "todo", agentId: null, projectId: "p_cp", title: "" }), filledTask({ id: "b", status: "todo", agentId: null, projectId: null, title: "" })] as Task[];
  const patched: string[] = [];
  const batch = demoBatch({ tasks, agents: [{ id: "g_scout" } as never], patch: async (id) => (patched.push(id), tasks[0]!), remove: async () => {}, statuses: () => [] });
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

process.stdout.write("\nthe team page: a document being written, against a server that conflicts, is late and loses answers\n");
{
  const { DocSession, SAVE_AFTER_MS } = await import("../src/team/docs/save.js");
  const { drafts, keep } = await import("../src/team/docs/shelf.js");
  const { DocsBox } = await import("../src/team/docs/box.js");
  const { ApiError } = await import("../src/http.js");
  type Base = { revision: number; title: string; content: string };
  type Draft = import("../src/team/docs/save.js").Draft;

  const rig = (content = "one") => {
    const server: Base = { revision: 1, title: "T", content };
    const world = {
      server,
      kept: null as Draft | null,
      patches: [] as unknown[],
      mode: "ok" as "ok" | "offline" | "lose" | "long" | "gone" | "hold",
      release: (): void => {},
      timers: [] as { run: () => void; ms: number; on: boolean }[],
      outed: 0,
      write: (text: string): void => {
        world.server = { ...world.server, revision: world.server.revision + 1, content: text };
      },
      deps: {
        save: async (patch: { baseRevision: number; title?: string; content?: string }): Promise<Base> => {
          world.patches.push(patch);
          if (world.mode === "offline") throw new TypeError("offline");
          if (world.mode === "long") throw new ApiError(413, "field_too_long", "too long");
          if (world.mode === "hold") await new Promise<void>((resolve) => (world.release = resolve));
          if (world.mode === "gone") throw new ApiError(404, "not_found", "gone");
          if (patch.baseRevision !== world.server.revision) throw new ApiError(409, "revision_conflict", "changed", { current: { ...world.server } });
          world.server = { revision: world.server.revision + 1, title: patch.title ?? world.server.title, content: patch.content ?? world.server.content };
          if (world.mode === "lose") throw new TypeError("connection lost");
          return { ...world.server };
        },
        read: async (): Promise<Base> => {
          if (world.mode === "gone") throw new ApiError(404, "not_found", "gone");
          return { ...world.server };
        },
        later: (run: () => void, ms: number) => {
          const timer = { run, ms, on: true };
          world.timers.push(timer);
          return () => void (timer.on = false);
        },
        keep: (draft: Draft | null) => {
          world.kept = draft === null ? null : (JSON.parse(JSON.stringify(draft)) as Draft);
          return true;
        },
        changed: () => {},
        signedOut: () => void (world.outed += 1),
      },
    };
    return world;
  };
  const tick = async (world: ReturnType<typeof rig>): Promise<void> => {
    const due = world.timers.filter((one) => one.on);
    for (const one of due) {
      one.on = false;
      one.run();
    }
    await sleep(0);
  };

  {
    const world = rig();
    const session = DocSession.create({ ...world.server }, [], world.deps);
    session.edit({ content: "one two" });
    session.edit({ content: "one two three" });
    check("typing is kept on the device at once and sent once it pauses", [world.kept?.content, world.patches.length, world.timers.filter((one) => one.on).map((one) => one.ms)], ["one two three", 0, [SAVE_AFTER_MS]]);
    await tick(world);
    check("saved: only what changed is sent, and no draft stays", [session.state, world.patches, world.kept], ["saved", [{ baseRevision: 1, content: "one two three" }], null]);
    session.edit({ title: "Name " });
    await tick(world);
    check("a space being typed after the title is not eaten", [session.title, world.server.title, session.dirty], ["Name ", "Name", false]);
  }
  {
    const world = rig();
    const session = DocSession.create({ ...world.server }, [], world.deps);
    world.mode = "hold";
    session.edit({ content: "mine" });
    await tick(world);
    check("while the request goes it says saving", session.state, "saving");
    session.edit({ content: "mine and more" });
    world.write("theirs");
    world.mode = "ok";
    world.release();
    await sleep(0);
    check("a conflict while typing goes on: their text in the editor, all of mine beside it", [session.state, session.content, session.copies.map((one) => one.content), world.kept?.copies.length], ["conflict", "theirs", ["mine and more"], 1]);
    session.edit({ content: "theirs, merged by hand" });
    await tick(world);
    check("and nothing is sent until the copy is let go", [world.patches.length, world.server.content, world.kept?.content], [1, "theirs", "theirs, merged by hand"]);
    session.dropCopy(0);
    await tick(world);
    check("then saving goes on", [session.state, world.server.content], ["saved", "theirs, merged by hand"]);
  }
  {
    const world = rig();
    const session = DocSession.create({ ...world.server }, [], world.deps);
    world.mode = "lose";
    session.edit({ content: "written" });
    await tick(world);
    check("an answer lost is an error, with the draft kept", [session.state, world.kept?.content], ["error", "written"]);
    session.edit({ content: "written, then more" });
    check("an error stops the autosave", world.timers.filter((one) => one.on).length, 0);
    world.mode = "ok";
    await session.retry();
    await tick(world);
    check("retried, its own earlier words are no conflict", [session.state, session.copies.length, world.server.content], ["saved", 0, "written, then more"]);
    world.mode = "lose";
    session.edit({ content: "again" });
    await tick(world);
    const left = world.kept!;
    const reopened = DocSession.create({ ...world.server }, [left], { ...world.deps });
    check("reopened after a lost answer that had gone through, it is simply saved", [reopened.state, reopened.dirty, world.kept], ["saved", false, null]);
  }
  {
    const world = rig();
    const session = DocSession.create({ ...world.server }, [], world.deps);
    world.mode = "long";
    session.edit({ content: "very long" });
    await tick(world);
    check("too long is said and not tried again by itself", [session.state, world.timers.filter((one) => one.on).length, world.kept?.content], ["too_long", 0, "very long"]);
    world.mode = "ok";
    session.edit({ content: "short" });
    await tick(world);
    check("the next edit tries again", [session.state, world.server.content], ["saved", "short"]);
  }
  {
    const world = rig();
    const session = DocSession.create({ ...world.server }, [], world.deps);
    world.write("theirs");
    session.remote(2);
    await sleep(0);
    check("another's save is read in where nothing is waiting", [session.content, session.base.revision], ["theirs", 2]);
    session.edit({ content: "mine" });
    world.write("theirs again");
    session.remote(3);
    await sleep(0);
    check("and never over a draft", [session.content, session.base.revision], ["mine", 2]);
    world.mode = "gone";
    session.deleted();
    await tick(world);
    check("deleted while being typed in: the words stay to be copied and nothing is sent", [session.gone, session.content, world.kept?.content, world.patches.length], [true, "mine", "mine", 0]);
  }
  {
    const world = rig();
    const session = DocSession.create({ ...world.server }, [], world.deps);
    world.mode = "gone";
    session.edit({ content: "taken private meanwhile" });
    await tick(world);
    check("a save refused as not there keeps the words", [session.gone, world.kept?.content], [true, "taken private meanwhile"]);
  }
  {
    const world = rig("base");
    const old = (content: string, revision: number, from = "base"): Draft => ({ base: { revision, title: "T", content: from }, title: "T", content, copies: [], sent: [] });
    const same = DocSession.create({ ...world.server }, [old("own", 1)], world.deps);
    check("a draft over the same revision is back in the editor", [same.content, same.copies.length], ["own", 0]);
    const stale = DocSession.create({ revision: 5, title: "T", content: "newer" }, [old("own", 1)], world.deps);
    check("one over an older text is set beside the newer", [stale.content, stale.copies.map((one) => one.content), stale.state], ["newer", ["own"], "conflict"]);
    const two = DocSession.create({ ...world.server }, [old("this tab", 1), old("a closed tab", 1)], world.deps);
    check("two drafts: one in the editor, the other beside, neither lost", [two.content, two.copies.map((one) => one.content)], ["this tab", ["a closed tab"]]);
  }
  {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
      removeItem: (key: string) => void map.delete(key),
      key: (at: number) => [...map.keys()][at] ?? null,
      get length() {
        return map.size;
      },
    };
    const draft = (content: string): Draft => ({ base: { revision: 1, title: "T", content: "" }, title: "T", content, copies: [], sent: [] });
    keep(storage, "u", "w", "d", "a", draft("from a"));
    keep(storage, "u", "w", "d", "b", draft("from b"));
    check("two tabs on one document keep two drafts", drafts(storage, "u", "w", "d", "a", new Set(["a", "b"])).list.map((one) => one.content), ["from a"]);
    check("a closed tab's is taken up", drafts(storage, "u", "w", "d", "a", new Set(["a"])).list.map((one) => one.content), ["from a", "from b"]);
    check("another person sees none", drafts(storage, "v", "w", "d", "a", new Set()).list, []);
    map.clear();

    const world = rig();
    const meta = { id: "d1", number: 1, folderId: null, position: null, versions: 1, visibility: "workspace", createdBy: { type: "person", id: "u" }, createdAt: 0, updatedBy: { type: "person", id: "u" }, updatedAt: 0, may: { publish: false, take: true, delete: true } };
    const other: Base = { revision: 1, title: "Other", content: "other" };
    const refused: string[] = [];
    const box = DocsBox.create({
      api: {
        list: async () => ({ folders: [], docs: [] }),
        get: async (_w: string, d: string) => ({ ...meta, id: d, ...(d === "d1" ? await world.deps.read() : other) }),
        patch: async (_w: string, d: string, patch: { baseRevision: number; content?: string }) => ({ ...meta, id: d, ...(await world.deps.save(patch)) }),
      } as never,
      user: () => "u",
      workspace: () => "w",
      refused: (text) => refused.push(text),
      signedOut: () => {},
      storage,
      tab: async () => "a",
      alive: async () => new Set(["a"]),
      later: world.deps.later,
    });
    const first = await box.open("d1");
    if (first === "missing" || "failed" in first) throw new Error("not opened");
    world.mode = "hold";
    first.edit({ content: "left behind" });
    box.leave("d1");
    await sleep(0);
    const second = await box.open("d2");
    if (second === "missing" || "failed" in second) throw new Error("not opened");
    check("leaving a document saves it at once", [world.patches.length, box.unsaved()], [1, true]);
    world.mode = "ok";
    world.release();
    await sleep(0);
    check("a save finishing after the move lands on its own document alone", [world.server.content, second.content, second.base.revision, box.session("d1"), map.size], ["left behind", "other", 1, undefined, 0]);

    const again = await box.open("d1");
    if (again === "missing" || "failed" in again) throw new Error("not opened");
    world.mode = "offline";
    again.edit({ content: "offline words" });
    box.leave("d1");
    await sleep(0);
    check("one that could not be saved is said, kept and marked", [refused.length, [...box.waiting()], box.session("d1")?.content], [1, ["d1"], "offline words"]);
    box.reset();
    await sleep(0);
    check("reading the workspace anew drops nothing unsaved", box.session("d1")?.content, "offline words");
    box.drop();
    check("a session that ran out keeps the drafts", [...box.waiting()], ["d1"]);
    box.wipe();
    check("signing out wipes them", map.size, 0);
  }
}

process.stdout.write("\nthe team page: a document's marks, quotes and tree\n");
{
  const { anchor, outline, toggled, tree, linkItem, reordered } = await import("../src/team/docs/model.js");
  const { triggerAt } = await import("../src/team/docs/suggest.js");
  const text = "# A\n\n- [ ] ship **it**\n\n```\n# not a heading\n- [ ] not a box\n```\n\n## B\n\nsame words here. Later: same words there.\n";
  check("headings outside code, up to three", outline(text).map((one) => [one.level, one.text]), [[1, "A"], [2, "B"]]);
  check("a ticked box changes its own line only", toggled(text, 3).split("\n")[2], "- [x] ship **it**");
  const second = anchor(text, "same words", "Later: ", " there");
  check("a quote is found by what surrounds it", second === null ? null : text.slice(second.start, second.end + 6), "same words there");
  const marked = anchor(text, "ship it");
  check("and through the marks of the source", marked === null ? null : text.slice(marked.start, marked.end), "ship **it");
  check("words no longer there have no place", anchor(text, "gone words"), null);
  check("a task's link lands on the item it came from", linkItem("x\n- [ ] a\n", 1, "a", "[K](mention://task/t)"), "x\n- [ ] a [K](mention://task/t)\n");
  check("a moved item goes before the named one", reordered(["a", "b", "c"], "c", "a"), ["c", "a", "b"]);
  const folder = { id: "f", parentId: null, name: "F", position: null, visibility: "workspace", createdAt: 0, updatedAt: 0 } as never;
  const doc = (id: string, title: string, folderId: string | null): never => ({ id, title, folderId, position: null, createdAt: 0, updatedAt: id === "a" ? 9 : 1 }) as never;
  const made = tree([folder], [doc("a", "Note 10", "f"), doc("b", "Note 9", "f")], "title");
  check("folders hold their documents, numbers sorted as numbers", [made.folders[0]?.docs.map((one) => one.id), made.folders[0]?.count, made.folders[0]?.touched, made.docs], [["b", "a"], 2, 9, []]);
  check("@ and # offer names, a heading does not", [triggerAt("hi @Bu", 6)?.sign, triggerAt("see #12", 7)?.query, triggerAt("## ", 3)], ["@", "12", null]);
}

process.stdout.write("\nthe team page: views, their filter, columns, dates, recent rows and pins\n");
{
  const { toggleValue, ruleWords, trimmed, conditionCount } = await import("../src/team/views/filter.js");
  const { tableRows, columnsOf, movedColumn } = await import("../src/team/views/columns.js");
  const { barOf, spanOf, split } = await import("../src/team/views/dates.js");
  const { arranged, movedIn } = await import("../src/team/views/arrange.js");
  const { rank, rankProjects, noteRecent, readRecent, openedBy } = await import("../src/team/views/recent.js");
  const { readDisplay, writeDisplay, wipeDevice } = await import("../src/team/views/places.js");
  const { demoBulk } = await import("../src/team/views/demoBulk.js");
  const { ViewsBox } = await import("../src/team/views/box.js");
  const { demoViews } = await import("../src/team/views/demo.js");
  const { ApiError } = await import("../src/http.js");
  type Task = import("../src/team/types.js").Task;
  const one = (id: string, extra: Partial<Task> = {}): Task =>
    filledTask({ id, number: 1, title: id, description: "", status: "todo", agentId: null, createdBy: "u", createdAt: 0, updatedAt: 0, run: null, projectId: null, key: id, ...extra });

  const none = { match: "all" as const, rules: [] };
  const two = toggleValue(toggleValue(none, "priority", "high"), "priority", "urgent");
  check("values of one field are one condition", two.rules, [{ field: "priority", values: ["high", "urgent"] }]);
  check("and it goes with its last value", toggleValue(toggleValue(two, "priority", "high"), "priority", "urgent").rules, []);
  const grouped = { match: "all" as const, rules: [{ match: "any" as const, rules: [{ field: "status" as const, values: [] }, { field: "priority" as const, values: ["low"] }] }] };
  check("a group is counted by its conditions and saved without the empty ones", [conditionCount(grouped), conditionCount(trimmed(grouped))], [2, 1]);
  check("said in words", ruleWords({ field: "assignee", values: ["none", "u"], not: true }, { members: [{ userId: "u", name: "Ada", email: null }], agents: [], projects: [], labels: [] }), "Assignee is not Unassigned, Ada");

  const table = { ...DEFAULT_DEFINITION, layout: "table" as const, group: "none" as const, subtasks: true };
  const family = [one("c", { parentId: "p" }), one("p"), one("o", { parentId: "gone" })];
  check("a subtask stands under its parent", tableRows([{ key: "", tasks: family }], "none", true, new Set()).map((row) => (row.kind === "task" ? [row.task.id, row.depth] : [])), [["p", 0], ["c", 1], ["o", 0]]);
  check("and is folded away with it", tableRows([{ key: "", tasks: family }], "none", true, new Set(["p"])).length, 2);
  check("a column moves, the title is never lost", [movedColumn(table, "title", -1)[0]?.id, columnsOf({ ...table, columns: [{ id: "key", width: 90 }, { id: "nonsense", width: 1 }] }).map((c) => c.id)], ["title", ["title", "key"]]);

  check("a bar with one date is a day, a wrong way round is turned", [barOf({ startOn: null, dueOn: "2026-05-02" }), barOf({ startOn: "2026-05-09", dueOn: "2026-05-02" })], [
    { from: "2026-05-02", to: "2026-05-02" }, { from: "2026-05-02", to: "2026-05-09" },
  ]);
  const dated = split([one("a", { startOn: "2026-05-01", dueOn: "2026-05-05" }), one("b")]);
  check("undated ones are apart, and the days cover the bars", [dated.dated.length, dated.undated.length, spanOf(dated.dated, "2026-05-03")], [1, 1, { first: "2026-04-28", days: 11 }]);
  check("views stand in the person's order, the rest after", [arranged(["all", "mine", "v"], { order: ["v", "all"], hidden: [], projects: [] }), movedIn([1, 2, 3], 0, 2)], [["v", "all", "mine"], [2, 3, 1]]);
  check("rank: exact, start, word, inside", ["abc", "abcd", "x abc", "xabc", "no"].map((name) => rank(name, "abc")), [0, 1, 2, 3, null]);
  const projects = [
    { name: "Old relay", status: "in_progress", archived: true }, { name: "Relay", status: "completed", archived: false }, { name: "Web", status: "in_progress", archived: false, description: "talks to the relay" },
  ];
  check("projects: closed and archived lower", rankProjects(projects, "relay").map((each) => each.project.name), ["Web", "Relay", "Old relay"]);

  const map = new Map<string, string>();
  const shelf = { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value), removeItem: (key: string) => void map.delete(key), get length() { return map.size; }, key: (at: number) => [...map.keys()][at] ?? null };
  noteRecent(shelf, "w", { type: "task", id: "a" });
  noteRecent(shelf, "w", { type: "project", id: "p" });
  noteRecent(shelf, "w", { type: "task", id: "a" });
  check("the last opened leads, once", readRecent(shelf, "w").map((each) => each.id), ["a", "p"]);
  check("an address says what it opens", [openedBy({ section: "work", page: "task", id: "t" }), openedBy({ section: "work", page: "views", id: "v" })], [{ type: "task", id: "t" }, null]);
  writeDisplay(shelf, "w", "all", table);
  check("how a place was shown is kept, another has its default", [readDisplay(shelf, "w", "all").layout, readDisplay(shelf, "w", "mine").layout, readDisplay(shelf, "w", "working").filter.rules.length], ["table", "board", 1]);
  shelf.setItem("other", "kept");
  wipeDevice(shelf);
  check("sign-out wipes display and recent rows alone", [...map.keys()], ["other"]);

  const said: string[] = [];
  const api = demoViews("u", [], () => {});
  const box = ViewsBox.create({ api, workspace: () => "w", refused: (text) => said.push(text), signedOut: () => {}, storage: null });
  await box.load();
  const view = box.get().views![0]!;
  box.draft(view.id, { ...view.definition, layout: "board" });
  await api.patch("w", view.id, { expectedRevision: view.revision, name: "Renamed elsewhere" });
  check("a save over somebody's change is refused and said", [await box.patch(view.id, { definition: box.get().drafts.get(view.id) }), box.get().conflict, box.get().drafts.has(view.id), said], [false, view.id, true, ["The view was changed by somebody else."]]);
  check("saving once more goes through", [await box.patch(view.id, { definition: box.get().drafts.get(view.id) }), box.get().drafts.size], [true, 0]);
  await box.togglePin({ type: "task", id: "t" });
  await box.orderPins([...box.get().pins].reverse());
  check("pins are added at the end and reordered", (await api.pins("w")).map((pin) => pin.id), ["t", view.id]);
  check("a refusal of a pin twice is the server's", await api.pin("w", { type: "task", id: "t" }).then(() => "", (cause) => (ApiError.isApiError(cause) ? cause.code : "?")), "already_pinned");

  const many = demoBulk([one("s", { key: "W-1" })], 5000);
  const ctx = { me: "u", myAgents: [], projects: [], subscribed: [], unread: [], today: "2026-05-03", tz: "UTC" };
  const definition = { ...DEFAULT_DEFINITION, sort: { key: "title" as const, dir: "asc" as const }, filter: { match: "all" as const, rules: [{ field: "priority" as const, values: ["high", "low"] }] } };
  applyView(many, definition, ctx);
  const started = performance.now();
  for (let round = 0; round < 10; round += 1) applyView(many, definition, ctx);
  const passed = (performance.now() - started) / 10;
  process.stdout.write(`  the pass over ${many.length + 1} tasks: ${passed.toFixed(1)} ms\n`);
  check("the pass over 5000 tasks is well under a tenth of a second", passed < 100, true);
}

const auto = await import("../src/team/automation/words.js");
const forms = await import("../src/team/automation/form.js");

process.stdout.write("\nthe team page: schedules in words and back\n");
{
  const lines = ["5 * * * *", "0 9 * * *", "30 18 * * 1-5", "0 8 * * 0"];
  check("a simple choice writes the line it was read from", lines.map((line) => auto.toCron(auto.fromCron(line))), lines);
  check("and is a time, on every day, on days of the week, on a day of the month", ["0 9 * * *", "30 18 * * 1-5", "0 8 * * 0", "0 9 1 * *"].map((line) => [auto.fromCron(line)].map((one) => [one.mode, one.time, one.days, one.week.join(), one.date])[0]), [
    ["time", "09:00", "every", "1,2,3,4,5", 1], ["time", "18:30", "week", "1,2,3,4,5", 1], ["time", "08:00", "week", "0", 1], ["time", "09:00", "month", "1,2,3,4,5", 1],
  ]);
  check("or an interval, between two hours", ["*/30 9-18 * * 1-5", "15 */4 * * *", "5 * * * *"].map((line) => [auto.fromCron(line)].map((one) => [one.mode, one.every, one.unit, one.from, one.to, one.minute])[0]), [
    ["interval", 30, "minutes", 9, 18, 0], ["interval", 4, "hours", 0, 23, 15], ["interval", 1, "hours", 0, 23, 5],
  ]);
  check("Sunday as 7 is Sunday, names of the week are weekdays", [auto.fromCron("0 8 * * 7").week, auto.fromCron("0 8 * * MON-FRI").week], [[0], [1, 2, 3, 4, 5]]);
  const own = ["0 9,18 * * *", "0 9 1 6 *", "0 9 1 * 1", "0,20 9 * * *", "0 25 * * *", "TZ=UTC 0 9 * * *"];
  check("anything else stays an own line, as it was", own.map((line) => [auto.fromCron(line).mode, auto.toCron(auto.fromCron(line))]), own.map((line) => ["cron", line]));
  // Every choice of the two forms is written as a line that is read back as the very same times.
  const wrong: string[] = [];
  const weeks = [[1, 2, 3, 4, 5], [0, 6], [3], [0, 2, 4], [0, 1, 2, 3, 4, 5, 6]];
  const days = [{ days: "every" as const }, ...weeks.map((week) => ({ days: "week" as const, week })), { days: "month" as const, date: 31 }];
  for (const day of days) {
    const made = [
      { ...auto.blankSchedule(), ...day, time: "23:59" },
      ...([["minutes", 1], ["minutes", 15], ["minutes", 45], ["hours", 1], ["hours", 5]] as const).flatMap(([unit, every]) => [[0, 23], [9, 18], [7, 7]].map(([from, to]) => ({ ...auto.blankSchedule(), ...day, mode: "interval" as const, unit, every, from: from!, to: to!, minute: unit === "hours" ? 20 : 0 }))),
    ];
    for (const one of made) {
      const line = auto.toCron(one);
      if (auto.cronValues(line) === null || JSON.stringify(auto.cronValues(auto.toCron(auto.fromCron(line)))) !== JSON.stringify(auto.cronValues(line)) || auto.fromCron(line).mode === "cron") wrong.push(line);
    }
  }
  check("whatever the forms choose is read back as they chose it", wrong, []);
  const { TEMPLATES } = await import("../src/team/automation/templates.js");
  check("the ready-made ones: six, each a schedule the forms can show and four to six steps", TEMPLATES.map((one) => [auto.fromCron(one.cron).mode, one.runbook.split("\n").filter((line) => /^\d\. /.test(line)).length].map((x) => typeof x === "number" ? x >= 4 && x <= 6 : x)), Array(6).fill(["time", true]));
  check(
    "said in words, the zone only where it is not the reader's",
    [auto.scheduleWords("5 * * * *", "UTC", "UTC"), auto.scheduleWords("0 9 * * 1", "Europe/London", "UTC"), auto.scheduleWords("0 9 * * 1-5", null, "UTC"), auto.scheduleWords("*/5 * * * *", "UTC", "UTC")],
    ["Every hour at :05", "Every Monday at 09:00 (Europe/London)", "Weekdays at 09:00", "Every 5 minutes"],
  );
  check(
    "a listed autopilot's triggers, before and after its schedules are read",
    [auto.triggerWords(["schedule", "webhook"], null), auto.triggerWords(["schedule"], [{ cron: "0 9 * * *", timezone: "UTC" }], "UTC"), auto.triggerWords([], null)],
    ["On a schedule · Webhook", "Every day at 09:00", "By hand only"],
  );
  check("spans are said in their largest whole unit", [auto.spanWords(60), auto.spanWords(7200), auto.spanWords(172_800), auto.spanWords(90)], ["minute", "2 hours", "2 days", "90 seconds"]);
}

process.stdout.write("\nthe team page: what the autopilot form sends\n");
{
  const blank = forms.draftOf(null, "UTC");
  const filled = { ...blank, title: " Triage ", prompt: "Sort it", agentId: "g", subscribers: ["u"] };
  check("a new one is sent whole, empty choices as null", forms.createBody(filled), {
    title: "Triage", prompt: "Sort it", assignee: { type: "agent", id: "g" }, mode: "create_task", taskTitle: null, projectId: null, quiet: null, subscribers: ["u"],
  });
  check("an edit sends only what changed, over the revision read", forms.patchBody(filled, { ...filled, projectId: "p", quiet: { ...filled.quiet, use: "off" } }, 4), { projectId: "p", quiet: { off: true }, revision: 4 });
  check("own quiet hours carry their zone", forms.quietBody({ use: "own", start: "22:00", end: "07:00", timezone: "UTC" }), { start: "22:00", end: "07:00", timezone: "UTC" });
  check(
    "what is missing is said",
    [forms.draftProblem(blank), forms.draftProblem({ ...filled, taskTitle: "{{day}}" }), forms.draftProblem({ ...filled, taskTitle: "Triage {{date}}" }), forms.draftProblem({ ...filled, quiet: { use: "own", start: "01:00", end: "01:00", timezone: "UTC" } })],
    ["Give it a name.", "A title knows no placeholder but {{date}}.", null, "Quiet hours cannot start and end at the same time."],
  );
  const theirs = { ...filled, title: "Theirs", projectId: "p" };
  const merged = forms.mergeDraft(filled, { ...filled, title: "Mine", prompt: "My words" }, theirs);
  check("after somebody's change: theirs where both wrote, mine elsewhere", [merged.draft.title, merged.draft.prompt, merged.draft.projectId, merged.lost], ["Theirs", "My words", "p", [{ name: "Name", text: "Mine" }]]);
  check("filters are sent one value a line, and refused when half written", [
    forms.filterBody([{ event: "push", action: "", conditions: [{ path: "ref", op: "in", values: "a\nb, c\n" }, { path: "head", op: "exists", values: "" }] }]),
    forms.filterBody([{ event: " ", action: "", conditions: [] }]),
  ], [
    [{ event: "push", conditions: [{ path: "ref", op: "in", values: ["a", "b, c"] }, { path: "head", op: "exists", values: [] }] }],
    "Every filter needs an event name.",
  ]);
}

process.stdout.write("\nthe team page: the table of autopilots\n");
{
  const table = await import("../src/team/automation/list.js");
  const one = (id: string, more: Record<string, unknown> = {}) => ({ id, title: id, status: "active", assignee: { type: "agent", id: "g" }, triggerKinds: [], mode: "run_only", createdBy: "u", createdAt: 1, lastRunAt: null, nextRunAt: null, ...more }) as never;
  const rows = [one("a", { lastRunAt: 5, nextRunAt: 9 }), one("b", { lastRunAt: 7, status: "paused", triggerKinds: ["webhook"] }), one("c", { nextRunAt: 3, assignee: { type: "squad", id: "g" }, triggerKinds: ["schedule", "webhook"] }), one("z", { status: "archived" })] as never[];
  const ids = (list: readonly { id: string }[]): string => list.map((each) => each.id).join("");
  check("one put away is in no view", (["all", "active", "paused"] as const).map((which) => ids(table.inView(rows, which))), ["abc", "ac", "b"]);
  check("what never ran or has no next time is last either way round", [ids(table.ordered(rows.slice(0, 3), "lastRun", "desc")), ids(table.ordered(rows.slice(0, 3), "lastRun", "asc")), ids(table.ordered(rows.slice(0, 3), "nextRun", "asc")), ids(table.ordered(rows.slice(0, 3), "name", "desc"))], ["bac", "abc", "cab", "cba"]);
  check("an agent and a squad of one id are two assignees; by hand is no trigger", [ids(table.filtered(rows.slice(0, 3), { ...table.NO_FILTER, assignee: ["squad:g"] })), ids(table.filtered(rows.slice(0, 3), { ...table.NO_FILTER, trigger: ["webhook"] })), ids(table.filtered(rows.slice(0, 3), { ...table.NO_FILTER, trigger: ["none"] }))], ["c", "bc", "a"]);
  const kept = (text: string | null) => table.readListDisplay({ getItem: () => text, setItem: () => {} }, "w");
  check("what is kept on the device is read with care", [kept(null), kept("{broken"), kept('{"order":"gone","columns":["nextRun","gone"],"filter":{"mode":7}}')], [table.DEFAULT_DISPLAY, table.DEFAULT_DISPLAY, { ...table.DEFAULT_DISPLAY, columns: ["nextRun"] }]);
}

process.stdout.write("\nthe team page: the table of squads, and a package made of a folder\n");
{
  const table = await import("../src/team/squads/list.js");
  const one = (id: string, more: Record<string, unknown> = {}) => ({ id, name: id, archivedAt: null, createdBy: "u2", createdAt: 1, leaderId: "g2", members: [{ type: "agent", id: "g2", role: "" }], ...more }) as never;
  const rows = [one("a", { createdBy: "me", createdAt: 3 }), one("b", { members: [{ type: "person", id: "me", role: "" }, { type: "agent", id: "g2", role: "" }] }), one("c", { leaderId: "mine", createdAt: 2 }), one("d"), one("z", { createdBy: "me", archivedAt: 5 })];
  const ids = (list: readonly { id: string }[]): string => list.map((each) => each.id).join("");
  const mine = new Set(["mine"]);
  check("mine are those I made, those I or an agent of mine is in; one put away is in no view", [ids(table.inView(rows, "mine", "me", mine)), ids(table.inView(rows, "all", "me", mine))], ["abc", "abcd"]);
  const names = { agent: (id: string) => (id === "mine" ? "Ada" : "Bee"), person: (id: string) => id };
  check("ordered by each column, a tie by name", [ids(table.ordered(rows.slice(0, 4), "leader", "asc", names)), ids(table.ordered(rows.slice(0, 4), "members", "desc", names)), ids(table.ordered(rows.slice(0, 4), "created", "desc", names))], ["cabd", "bacd", "acbd"]);
  check("filters narrow together", ids(table.filtered(rows.slice(0, 4), { leader: ["g2"], createdBy: ["me"] })), "a");
  const kept = (text: string | null) => table.readListDisplay({ getItem: () => text, setItem: () => {} }, "w");
  check("what is kept on the device is read with care", [kept(null), kept("{broken"), kept('{"which":"gone","order":"gone","columns":["created","gone"],"filter":{"leader":7}}')], [table.DEFAULT_DISPLAY, table.DEFAULT_DISPLAY, { ...table.DEFAULT_DISPLAY, columns: ["created"] }]);

  const pack = await import("../src/team/squads/pack.js");
  const { zipEntries } = await import("../../team/src/zip.js");
  const files = [{ path: "SQUAD.md", data: new TextEncoder().encode("hello") }, { path: "agents/\u042F.md", data: new Uint8Array([0, 255, 7]) }];
  const read = zipEntries(Buffer.from(await pack.packZip(files).arrayBuffer()), 10);
  check("the page's archive is one the server reads, names and bytes whole", read?.map((each) => [each.name, [...each.read(100)]]), files.map((each) => [each.path, [...each.data]]));
  check("a folder's own name and hidden files stay out", pack.inside(["crew/SQUAD.md", "/crew/agents/a.md", "crew/.git/config", "crew/__MACOSX/x", "SQUAD.md"]), ["SQUAD.md", "agents/a.md", null, null, "SQUAD.md"]);
  check("the limits are the server's, said before anything is sent", [pack.packRefusal([]), pack.packRefusal([{ path: "a", size: 1 << 20 }]), pack.packRefusal([{ path: "a", size: (1 << 20) + 1 }]) !== null, pack.packRefusal(Array.from({ length: 513 }, () => ({ path: "a", size: 1 }))) !== null, pack.packRefusal(Array.from({ length: 17 }, () => ({ path: "a", size: 1 << 20 }))) !== null], ["That folder is empty.", null, true, true, true]);
}

process.stdout.write("\nthe team page: what the wake-up form sends\n");
{
  const draft = { ...forms.wakeDraft(null, "g", 0, "UTC"), instruction: "Look again" };
  const body = (patch: Partial<typeof draft>): unknown => forms.wakeBody({ ...draft, ...patch }, null);
  const base = { agentId: "g", instruction: "Look again" };
  const week = { deadline: { seconds: 604_800 }, onDeadline: "wake" };
  check("after a while and every so often are seconds", [body({ amount: "2", unit: "hours" }), body({ how: "every", amount: "1.5", unit: "minutes" })], [{ ...base, inSeconds: 7200 }, { ...base, everySeconds: 90, ...week }]);
  check("a single time takes no deadline and no limit", body({ amount: "1", unit: "days", deadline: "after", maxFires: "3" }), { ...base, inSeconds: 86_400 });
  check("an event with a deadline and a limit", body({ how: "event", events: ["run.failed"], by: "g2", repeat: true, deadline: "after", onDeadline: "wake", maxFires: "3" }), {
    ...base, events: ["run.failed"], filter: { agentId: "g2" }, repeat: true, deadline: { seconds: 604_800 }, onDeadline: "wake", maxFires: 3,
  });
  check("conditions of each shape", [body({ how: "condition" }), body({ how: "condition", field: "children", stage: "2" }), body({ how: "condition", field: "task", task: "t", is: "ended" })], [
    { ...base, condition: { field: "status", equals: "in_review" }, repeat: false, ...week },
    { ...base, condition: { children: "done", stage: 2 }, repeat: false, ...week },
    { ...base, condition: { task: "t", is: "ended" }, repeat: false, ...week },
  ]);
  check("a schedule with its zone", body({ how: "cron", timezone: "UTC" }), { ...base, cron: "0 9 * * *", timezone: "UTC", ...week });
  check("a repeated check wants an end", body({ how: "every", deadline: "none" }), "A repeated check needs a time to end.");
  check("too short, and nothing to say, are refused", [body({ amount: "0" }), body({ instruction: " " })], ["Choose a time from one minute to a year.", "Say what the agent should do when it wakes."]);
  const rule = {
    id: "w", taskId: "t", agentId: "g", instruction: "x", kind: "event" as const, at: null, seconds: null, cron: null, timezone: null, events: ["run.failed"], filter: { runId: "r" }, condition: null, repeat: true,
    deadline: 10_000_000, onDeadline: "end" as const, maxFires: 5, fires: 2, threadId: "c", createdBy: "u", byRun: null, enabled: true, pausedReason: null, disabledAt: null, disabledBy: null, disabledReason: null,
    expiredAt: null, nextAt: null, problem: null, revision: 1, may: { change: true },
  };
  check("an edit keeps the filter, thread and deadline the form does not show", forms.wakeBody(forms.wakeDraft(rule, "g", 0, "UTC"), rule), {
    agentId: "g", instruction: "x", threadId: "c", events: ["run.failed"], filter: { runId: "r" }, repeat: true, deadline: { at: 10_000_000 }, onDeadline: "end", maxFires: 5,
  });
  const names = { status: (id: string) => `S:${id}`, agent: (id: string) => `A:${id}`, label: (id: string) => id, task: (id: string) => `T-${id}` };
  check("a rule said in words", [auto.wakeWhat(rule, names), auto.wakeWhat({ ...rule, kind: "every", seconds: 3600, events: null }, names), auto.timesWords(rule)], [
    "Each time a run fails, for one run", "Every hour", "3 times left",
  ]);
  const off = { ...rule, enabled: false, disabledAt: 1000, disabledBy: "u", disabledReason: "user" };
  check("turning off is taken back by who did it, for ten minutes", [auto.undoable(off, "u", 2000), auto.undoable(off, "v", 2000), auto.undoable(off, "u", 700_000)], [true, false, false]);
  check("why it stands", [auto.wakeState(off, () => "Ada").words, auto.wakeState({ ...rule, enabled: false, pausedReason: "loop" }, () => "Ada").state], ["Turned off by Ada", "paused"]);
}

process.stdout.write("\nthe team page: autopilots grouped, their rows and their feed\n");
{
  const listed = (id: string, status: "active" | "paused" | "archived", nextRunAt: number | null) => ({ id, title: id, status, nextRunAt }) as never;
  const groups = auto.groupAutopilots([listed("b", "active", null), listed("p", "paused", null), listed("a", "active", 5), listed("gone", "archived", null)]);
  check("active first by the next run, archived not listed", groups.map((group) => [group.title, group.items.map((one) => one.id)]), [["Active", ["a", "b"]], ["Paused", ["p"]]]);

  const { filledRow } = await import("../src/team/api.js");
  check("an inbox row about an autopilot is taken by its id", filledRow({ taskId: null as never, autopilotId: "ap", key: null as never } as never), { taskId: "ap", autopilotId: "ap", key: "" } as never);

  const { AutoBox } = await import("../src/team/automation/box.js");
  let reads = 0;
  const box = AutoBox.create({
    api: { list: async () => [], get: async () => Promise.reject(new Error("down")), wakeups: async () => ((reads += 1), []) } as never,
    workspace: () => "w",
    signedOut: () => {},
  });
  box.heard({ seq: 1, kind: "wakeups.changed", data: { taskId: "t" } });
  check("a hint about a task nobody opened reads nothing", reads, 0);
  await box.loadWakeups("t");
  box.heard({ seq: 2, kind: "wakeups.changed", data: { taskId: "t" } });
  await sleep(0);
  check("and about an opened one reads it again", reads, 2);
  await box.open("x");
  check("a failed read is said, not taken for a missing one", box.get().details.get("x"), "failed");
  box.reset();
  check("another workspace starts empty", [box.get().details.size, box.get().wakeups.size], [0, 0]);
}

process.stdout.write("\nthe team page: an agent's page\n");
{
  const m = await import("../src/team/agents/model.js");
  const { AvatarUrls } = await import("../src/team/agents/avatars.js");
  const agent = { id: "g", name: "Ada", machineId: "m", harness: "claude", cwd: "/a", instructions: "", online: false, busy: false, model: "opus", effort: null, args: ["--api-key", "hush"] };

  check("a list keeps no arguments", "args" in m.filledAgent(agent), false);
  const before = m.filledAgent({ ...agent, description: "d" });
  check("a whole row of the feed keeps what it leaves out, a brief one does not", [
    m.toldAgent(before, { id: "g", name: "B", cwd: "/a" }).description,
    m.toldAgent(before, { id: "g", name: "B" }).description,
  ], ["d", undefined]);
  check("away is told by how long", [m.presence({ online: false, offlineSince: 1000 }, 2000).word, m.presence({ online: false, offlineSince: 0 }, 3_600_000).word, m.presence({ online: false, offlineSince: 0 }, 7 * 86_400_000).word, m.presence({ online: true, archived: true }, 0).word], [
    "Connection just lost", "Offline", "Offline for a long time", "Archived",
  ]);
  check("nobody picked is no access list, the server reading an empty one as everyone", [m.accessOf("people", []), m.accessOf("me", ["u"]), m.accessChoice({ mode: "public_to", targets: [] }).choice], [null, { mode: "private" }, "everyone"]);

  const saved = m.fieldsOf(agent);
  check("only what was changed is sent", m.patchOf(saved, { name: "Ada", model: "", emoji: "x", maxRuns: 6 }), { model: null, avatarEmoji: "x" });
  check("a new agent is private unless changed", m.createInput({ ...m.EMPTY_FIELDS, name: "n", machineId: "m", harness: "h", cwd: "/c" }, { mode: "private" }).access, { mode: "private" });

  const machines = [{ id: "m", harnesses: [{ id: "claude" }] }];
  const copy = m.copyOf(agent, ["Ada", "Ada copy"], machines);
  check("a copy on the same machine keeps the model and takes a free name", [copy.fields.name, copy.fields.model, copy.args], ["Ada copy 2", "opus", ["--api-key", "hush"]]);
  const elsewhere = m.copyOf({ ...agent, args: ["--api-key", "****"] }, [], [{ id: "n", harnesses: [{ id: "codex" }] }]);
  check("elsewhere it drops the model and the folder, and hidden arguments are never sent", [elsewhere.fields.model, elsewhere.fields.cwd, elsewhere.args, elsewhere.argsLeft], ["", "", [], true]);
  check("who may not read an argument's secret is not shown it", m.shownArgs(["--api-key", "hush"]).includes("hush"), false);

  const rows = m.envRows({ A: "secret", B: "other" });
  const edited = [{ ...rows[0]!, value: "typed", typed: true }, rows[1]!, { key: "C", value: "new", kept: false, typed: true }];
  check("leaving the window masks every value that came by Show", m.leftEnv(edited).map((row) => row.value), ["typed", "****", "new"]);
  check("after another's change mine lie over theirs", m.envBody(m.mergeEnv({ A: "theirs", D: "d" }, edited, ["B"])), { A: "typed", D: "d", C: "new" });
  check("a new variable cannot keep a value it never had", [m.envProblem([{ key: "X", value: "****", kept: false, typed: true }]) !== null, m.envProblem(rows), m.envProblem([...rows, rows[0]!]) !== null], [true, null, true]);

  const revoked: string[] = [];
  let loads = 0;
  const urls = AvatarUrls.create({ create: () => `blob:${loads}`, revoke: (url) => revoked.push(url) });
  const load = async (): Promise<Blob> => (loads++, new Blob());
  const one = urls.take("k", load);
  const two = urls.take("k", load);
  await one.url;
  one.release();
  one.release();
  await sleep(0);
  check("an image drawn twice is read once and kept while one draws it", [loads, revoked], [1, []]);
  two.release();
  await sleep(0);
  check("and released by the last", revoked, ["blob:1"]);

  const { createDemoClient } = await import("../src/team/demo.js");
  const demo = createDemoClient();
  const listed = await demo.agents("w_demo");
  check("the stand-in lists no archived agent and no arguments", [listed.some((one) => one.archived === true), listed.some((one) => "args" in one)], [false, false]);
  check("another's arguments are read masked", (await demo.agent.get("w_demo", "g_courier")).args, ["--token", "****"]);
}

process.stdout.write("\nthe team page: pull requests and the code settings\n");
{
  const g = await import("../src/team/git/model.js");
  const checks = { available: true, stale: false, conclusion: null as "passed" | "failed" | "pending" | null, total: 0, passed: 0, failed: 0, running: 0, failedNames: [] as string[] };
  const of = (state: "open" | "draft" | "closed" | "merged", more: Partial<typeof checks> = {}, mergeState: string | null = null, mergeable: string | null = null): string | null =>
    g.verdict({ state, checks: { ...checks, ...more }, mergeState, mergeable })?.words ?? null;
  const failing = { conclusion: "failed" as const, total: 5, passed: 1, failed: 4, failedNames: ["a", "b", "c", "d"] };
  check("merged and closed say nothing of checks", [of("merged", failing), of("closed", failing)], ["Merged", "Closed without merging"]);
  check("failed checks name at most three reasons, a conflict first", of("open", failing, "dirty", "conflicting"), "4 checks failed: merge conflict, a, b, +2");
  check("then conflict, running, behind, blocked and draft, in that order", [
    of("open", { conclusion: "pending", total: 3 }, "behind", "conflicting"),
    of("draft", { conclusion: "pending", total: 3, passed: 1 }, "behind"),
    of("draft", { conclusion: "passed", total: 1 }, "behind"),
    of("draft", {}, "blocked"),
    of("draft", {}, "clean"),
  ], ["Has merge conflicts", "Checks running: 1 of 3 done", "Behind the base branch", "Merging is blocked by branch rules", "Draft"]);
  check("ready only when clean or with hooks, then passed, none found, and nothing", [
    of("open", { conclusion: "passed", total: 1 }, "clean"),
    of("open", {}, "has_hooks"),
    of("open", { conclusion: "passed", total: 1 }, "unstable"),
    of("open"),
    of("open", { available: false }),
  ], ["Ready to merge", "Ready to merge", "Checks passed", "No checks", null]);
  check("a size of nothing is not shown", [g.sizeWords({ additions: 0, deletions: 0, changedFiles: 0 }), g.sizeWords({ additions: 2, deletions: 1, changedFiles: 1 })], [null, "+2 −1 in 1 file"]);
  check("only http and https are links", [g.webUrl("javascript:alert(1)"), g.webUrl("git@github.com:a/b.git"), g.webUrl("https://github.com/a/b")], [null, null, "https://github.com/a/b"]);

  const said = { state: "not_merged" as const, pullIds: [], targetStatus: "done", enabled: true, issueDisabled: false };
  const pull = (id: string, state: "closed" | "merged") => ({ id, state }) as unknown as import("../src/team/git/types.js").Pull;
  const unlinks = (pulls: ReturnType<typeof pull>[], state: typeof said.state | "issue_disabled" | "waiting" = said.state): string | null => g.autoLine({ ...said, state }, pulls, (id) => id).unlink?.id ?? null;
  check("one closed one is offered to be unlinked, two are not", [unlinks([pull("a", "closed"), pull("b", "merged")]), unlinks([pull("a", "closed"), pull("b", "closed")]), unlinks([pull("a", "closed")], "issue_disabled"), unlinks([pull("a", "closed")], "waiting")], ["a", null, "a", null]);
  check("no line and no switch where nothing would move", [g.autoLine({ ...said, state: "at_target" }, [], (id) => id).words, g.switchShown({ ...said, targetStatus: null }), g.switchShown({ ...said, state: "terminal" }), g.switchShown(said)], [null, false, false, true]);

  check("a token is one word", [g.tokenOf("  ghp_abc \n"), "error" in g.tokenOf("a b"), "error" in g.tokenOf(" ")], [{ token: "ghp_abc" }, true, true]);
  check("problems are said in words", [g.problemWords("bad_answer 500"), g.problemWords("unauthorized").startsWith("GitHub refused")], ["GitHub answered with an error (500).", true]);
  check("the webhook's address is the page's own", g.hookAddress("https://x.test", "/team/v1/git/hooks/gc_1"), "https://x.test/team/v1/git/hooks/gc_1");
  const list = g.reposWith([], null, { url: " git@github.com:a/b.git ", description: "", paths: "src\n\n docs " });
  check("a repository is added with its folders", list, [{ url: "git@github.com:a/b.git", sparsePaths: ["src", "docs"] }]);
  check("a repeat and a word are refused", [typeof g.reposWith(list as never, null, { url: "git@github.com:a/b.git", description: "", paths: "" }), typeof g.reposWith([], null, { url: "nothing", description: "", paths: "" })], ["string", "string"]);
  check("empty fields of a project's repository are sent as none", g.resourceBody(g.resourceDraft({ url: "https://github.com/a/b", label: null, ref: null, defaultBranch: null, sparsePaths: null })), { type: "repo", url: "https://github.com/a/b", label: null, ref: null, defaultBranch: null, sparsePaths: null });

  const { wakeBody, wakeDraft } = await import("../src/team/automation/form.js");
  const { eventWords } = await import("../src/team/talk.js");
  const draft = { ...wakeDraft(null, "g", 0, "UTC"), instruction: "Look", how: "condition" as const, field: "pr" as const, equals: "merged" };
  check("a wake-up may wait on pull requests", (wakeBody(draft, null) as Record<string, unknown>)["condition"], { pr: "merged" });
  const names = { person: () => "Kim", agent: () => "A", project: () => "P", task: () => "T", label: () => "L", status: () => "Done" } as never;
  check("history says what was linked and what merging moved", [
    eventWords({ type: "event", id: "1", at: 0, kind: "pr_linked", actor: { type: "person", id: "u" }, data: { repo: "a/b", number: 2 } }, names),
    eventWords({ type: "event", id: "2", at: 0, kind: "status", actor: { type: "system", id: "system" }, data: { from: "todo", to: "done", source: "pr_automation", pulls: [2, 3] } }, names),
  ], ["Kim linked a/b#2", "Merging #2, #3 moved it to Done"]);

  const { createDemoClient } = await import("../src/team/demo.js");
  const demo = createDemoClient();
  const before = await demo.git.summary("w_demo");
  const taskId = before[0]!.taskId;
  const linked = await demo.git.link("w_demo", taskId, "https://github.com/lakeside/app/pull/77/files");
  check("the stand-in links by address and counts it in the summary", [linked.pulls.some((one) => one.number === 77), (await demo.git.summary("w_demo")).length], [true, before.length + 1]);
  check("and a disabled switch is read back", (await demo.git.setAutoComplete("w_demo", taskId, true)).autoComplete.issueDisabled, true);

  const s = await import("../src/team/git/setup.js");
  const { ApiError } = await import("../src/http.js");
  check("only the set-up address is the set-up page", [s.readArrival("/team.html", "?state=a"), s.readArrival("/team/git/setup/", "")], [null, { kind: "bare" }]);
  check("what GitHub sent is read as it goes to the server", s.readArrival("/team/git/setup", "?state=a.b&code=c1&installation_id=42&setup_action=install"), { kind: "send", body: { state: "a.b", code: "c1", installationId: 42 } });
  check("a request and a refusal send nothing", [s.readArrival("/team/git/setup", "?setup_action=request&state=a")?.kind, s.readArrival("/team/git/setup", "?error=access_denied&state=a")?.kind], ["requested", "declined"]);
  check("state and code leave the address", s.cleanedAddress("?demo=1&state=a&code=c&installation_id=4"), "/team.html?demo=1");
  const once = s.SetupReturn.create(s.readArrival("/team/git/setup", "?state=a&code=c")!);
  let posted = 0;
  let refuse = true;
  const post = async () => {
    posted += 1;
    if (refuse) throw new ApiError(401, "unauthorized", "no");
    return { installUrl: "https://github.com/x" };
  };
  await once.send(post)!.catch(() => {});
  refuse = false;
  await Promise.all([once.send(post), once.send(post)]);
  check("it is sent once, and again only after a refused sign-in", posted, 2);
  check("each refusal of the set-up has words", ["invalid_state", "bad_installation_id", "missing_authorization", "installation_not_authorized", "verification_failed", "github_not_configured", "forbidden", "not_found"].filter((code) => s.setupWords(new ApiError(400, code, "raw")) === "raw"), []);
  check("a state names its workspace, and anything else none", [s.workspaceOf(`${btoa('{"w":"w_1"}')}.mac`), s.workspaceOf("nonsense")], ["w_1", null]);

  check("each server's refusal has words naming it", [g.refusalWords(new ApiError(400, "token_refused", "raw"), "gitea"), g.refusalWords(new ApiError(400, "address_not_allowed", "raw"), "gitlab").includes("REEMOAT"), ["untrusted_certificate", "unreachable", "instance_exists"].filter((code) => g.refusalWords(new ApiError(409, code, "raw"), "forgejo") === "raw")], ["Gitea refused that token.", false, []]);
  check("an address not allowed names who may allow it, never a variable", g.problemWords("address_not_allowed", "gitlab"), `${g.NOT_ALLOWED} ${g.ASK_ADMIN}`);
  check("the events to tick differ", [g.hookOf("gitlab").secretName, g.hookOf("gitlab").events, g.hookOf("forgejo").events], ["Secret token", ["Merge request events", "Pipeline events"], ["Pull request", "Status"]]);
  check("no delivery yet is no fault", g.deliveryWords({ lastDeliveryAt: null }, String), "Not yet");
  const listed = (state: string, provider: string | null, account: string | null, host: string): any => ({ url: "", name: "a/b", host, provider, state, source: account === null ? null : { kind: "connection", id: "c", account } });
  check(
    "a listed repository says through whom it is seen, or why it is not",
    [listed("followed", "github", "rends", "github.com"), listed("waiting", "gitea", "lake", "git.home.lan"), listed("unseen", "github", "rends", "github.com"), listed("failing", "gitlab", "bot", "git.lab"), listed("none", null, null, "codeberg.org")].map((one) => Object.values(g.repoLine(one))),
    [["GitHub · rends", false], ["Gitea · git.home.lan", false], ["rends does not see it", true], ["bot is not working", true], ["No account for codeberg.org", false]],
  );
  check("a repository is named by its owner and name, however it is spelled", ["https://git.home.lan:3000/lake/Shop.git", "git@github.com:a/B.git", "ssh://git@h.test/grp/sub/x"].map(g.repoName), ["lake/Shop", "a/B", "grp/sub/x"]);
  check("words are searched, an address is taken", ["shop", "a/b", "https://x.test/a/b", "git@x.test:a/b"].map(g.looksLikeAddress), [false, false, true, true]);
  check("what an admin allows is the host and port alone", ["http://10.0.0.5:3000/git", "https://git.home.lan", "nonsense"].map(g.allowEntryOf), ["10.0.0.5:3000", "git.home.lan:443", null]);
  check("a server's address is checked before it is sent", ["https://git.example.com/gitlab", "git.example.com", "https://u:p@x.test", "https://x.test/?a=1"].map((one) => "url" in g.addressOf(one)), [true, false, false, false]);
  const lab = { url: "https://lab.test/a/b/-/merge_requests/3" };
  check("GitLab's are merge requests, with their own mark", [g.isMergeRequest(lab), g.pullNumber(true, 3), g.blockTitle([lab]), g.blockTitle([lab, { url: "https://github.com/a/b/pull/1" }])], [true, "!3", "Merge requests", "Pull requests"]);
  const repo = (name: string) => ({ htmlUrl: `https://github.com/a/${name}`, cloneUrl: "", sshUrl: "", description: "" });
  check("picked repositories join the list, one listed in another form not twice", g.reposAdded([{ url: "git@github.com:a/One.git" }], [repo("one"), repo("two")]), [{ url: "git@github.com:a/One.git" }, { url: "https://github.com/a/two" }]);
  check("and not past a hundred", typeof g.reposAdded(Array.from({ length: 100 }, (_, at) => ({ url: `https://x.test/a/${at}` })), [repo("two")]), "string");
}

process.stdout.write("\nthe team page: squads\n");
{
  const words = await import("../src/team/squads/words.js");
  const forms = await import("../src/team/automation/form.js");
  const auto = await import("../src/team/automation/words.js");
  const talk = await import("../src/team/talk.js");
  const { assigneeOf, assigneePatch } = await import("../src/team/board/Assign.js");

  const task = filledTask({ id: "t", agentId: "g_lead", personId: null, squadId: "sq_1" });
  check("a squad's task is assigned to the squad, not to its leader", [assigneeOf(task), assigneeOf({ ...task, squadId: null })], ["squad:sq_1", "g_lead"]);
  check("choosing a squad sends the squad alone", [assigneePatch("squad:sq_1"), assigneePatch("g_lead")], [{ squadId: "sq_1" }, { agentId: "g_lead" }]);

  const squad = { members: [{ type: "agent" as const, id: "a", role: "" }, { type: "person" as const, id: "u", role: "" }] };
  const spare = words.addable(squad, [{ id: "a" }, { id: "b" }, { id: "c", archived: true }], [{ userId: "u", role: "member" }, { userId: "v", role: "guest" }, { userId: "w", role: "admin" }]);
  check("only who is not in it may be added, and no guest or archived agent", [spare.agents.map((one) => one.id), spare.people.map((one) => one.userId)], [["b"], ["w"]]);
  check("archiving says who gets the work", words.archiveWords("Ada").slice(0, 2), ["Its tasks stay with Ada, the leader, and are no longer the squad's.", "Its autopilots are given to Ada."]);

  const filled = { ...forms.draftOf(null, "UTC"), title: "t", prompt: "p", agentId: words.squadValue("sq_1") };
  check("an autopilot of a squad names the squad as its assignee", forms.createBody(filled)["assignee"], { type: "squad", id: "sq_1" });
  check("a pause for failures has its own words", [auto.pauseWords("failures"), auto.pauseWords(null)], ["Paused: nearly every run of the last week failed.", "Paused by somebody."]);

  const names = { person: () => "Rin", agent: (id: string) => (id === "g" ? "Ada" : "an agent"), project: () => "p", status: () => "s", task: () => "t", label: () => "l", squad: () => "Crew" };
  const event = (kind: string, data: unknown): string => talk.eventWords({ type: "event", id: "h", at: 0, kind, actor: { type: "agent", id: "g" }, data }, names);
  check("history says what became of a squad's task", [
    event("squad", { from: null, to: "sq" }),
    event("squad", { from: "sq", to: null }),
    event("squad_decision", { squadId: "sq", action: "no_action", note: "Done already." }),
    event("squad_handoff", { to: "g", round: 2 }),
  ], ["Ada gave it to the squad Crew", "Ada took it from the squad Crew", "Ada, leading the squad, decided that nothing needs doing: Done already.", "Ada passed it to Ada (round 2)"]);
  check("a leader taking over says why", talk.systemWords({ code: "squad_handoff", detail: { code: null, message: null, reason: "daily_limit" } }, null), "The squad's leader takes over: it changed hands too often in a day.");
  check("a squad's mention is drawn and read back as one", [talk.shownText("[@Crew](mention://squad/sq_1) go"), talk.decomposed("[@Crew](mention://squad/sq_1)").picked[0]?.type], ["**@Crew** go", "squad"]);

  const rule = {
    id: "w", taskId: "t", agentId: "g", instruction: "x", kind: "every" as const, at: null, seconds: 3_600, cron: null, timezone: null, events: null, filter: null, condition: null, repeat: true, deadline: 10_000_000,
    deadlineSeconds: 7_200, onDeadline: "end" as const, maxFires: null, fires: 0, threadId: null, createdBy: "u", byRun: null, enabled: true, pausedReason: null, disabledAt: null, disabledBy: null, disabledReason: null,
    expiredAt: null, nextAt: null, problem: null, revision: 1, may: { change: true },
  };
  check("editing keeps a deadline given from now relative", (forms.wakeBody(forms.wakeDraft(rule, "g", 0, "UTC"), rule) as Record<string, unknown>)["deadline"], { seconds: 7_200 });

  const { createDemoClient } = await import("../src/team/demo.js");
  const demo = createDemoClient();
  const made = await demo.createTask("w_demo", { title: "For the crew", squadId: "sq_release", start: false });
  check("a task for a squad is its leader's", [made.squadId, made.agentId], ["sq_release", "g_builder"]);
  await demo.squads.archive("w_demo", "sq_release");
  const after = await demo.task("w_demo", made.id);
  check("and stays the leader's once the squad is archived", [after.squadId, after.agentId], [null, "g_builder"]);
}

process.stdout.write("\nthe team page: a machine's runtimes\n");
{
  const { lacksRuntime, readyRuntimes, runtimeWords, unlisted } = await import("../src/team/machine/model.js");
  const { machineDaemon } = await import("../src/team/machine/daemon.js");
  const { demoRuntimes } = await import("../src/team/machine/demo.js");
  const run = demoRuntimes();
  const asked: string[] = [];
  const daemon = machineDaemon("m_demo1", {
    auth: () => ({}),
    now: () => 0,
    later: () => () => {},
    socket: () => ({ onmessage: null, onclose: null, close: () => {} }),
    fetch: async (url, init) => {
      asked.push(`${init.method} ${url}`);
      if (url === "/v1/tokens") return { status: 200, ok: true, json: async () => ({ token: "t", expiresAt: 3_600_000 }) };
      return run(url, init) ?? { status: 404, ok: false, json: async () => ({ error: { code: "not_found", message: "no" } }) };
    },
  });
  const bare = (await daemon.client.agentAuth()).agents;
  check("a new machine has nothing ready", [readyRuntimes(bare).length, runtimeWords(bare[0]!, false), runtimeWords(bare[0]!, true)], [0, "Not installed", "Installing…"]);
  check("the daemon is asked through the server, with one token", [asked.filter((one) => one.includes("/v1/tokens")).length, asked.at(-1)], [1, "GET /team/v1/machines/m_demo1/live/agent-auth"]);
  await daemon.client.saveCredential("claude", "ANTHROPIC_API_KEY", "k");
  const other = (await daemon.client.agentAuth()).agents;
  check("a key alone does not make a missing runtime ready", readyRuntimes(other).length, 0);
  check("a refusal keeps the daemon's words", await daemon.client.readLogin("nope", 0).catch((error: unknown) => (error as Error).message), "no");
  check("a runtime the server was not told of is said so", [unlisted([{ id: "codex" }], [{ id: "claude" }]), unlisted([{ id: "claude" }], [{ id: "claude" }]), unlisted([], [])], [true, false, false]);
  check("only an online machine is called bare, by the daemon first", [lacksRuntime(false, true, 2), lacksRuntime(true, true, 0), lacksRuntime(null, true, 0), lacksRuntime(false, false, 0)], [true, false, true, false]);
}

process.stdout.write("\nthe team page: skills\n");
{
  const words = await import("../src/team/skills/model.js");
  const talk = await import("../src/team/talk.js");
  const { keyedSend, EMPTY_INPUT, titleOf } = await import("../src/team/chat/model.js");

  const skill = { name: "a", description: "d", text: "one", revision: 3 };
  const clean = words.editingOf(skill);
  const typed = { ...clean, mine: { ...clean.mine, text: "mine" } };
  check("an untouched form takes what is there now", words.rebase(clean, { ...skill, text: "two", revision: 4 }).mine.text, "two");
  check("a typed one moves on where only the rest changed", [words.rebase(typed, { ...skill, revision: 4 }).base.revision, words.rebase(typed, { ...skill, revision: 4 }).mine.text], [4, "mine"]);
  check("and keeps its base where the words changed, so that saving is refused", words.rebase(typed, { ...skill, text: "two", revision: 4 }).base.revision, 3);
  const over = words.overTheirs(typed, { ...skill, name: "theirs", text: "two", revision: 4 });
  check("kept over theirs, only what was typed is sent, from their revision", [words.patchOf(over), over.base.revision], [{ text: "mine" }, 4]);

  const snap = (text: string, files: [string, string][] = []): { name: string; description: string; text: string; files: { path: string; content: string }[] } => ({ name: "n", description: "", text, files: files.map(([path, content]) => ({ path, content })) });
  check("a first reading is all of it", words.changes(null, snap("body", [["a.md", ""]])).map((one) => one.path), ["Name", "SKILL.md", "a.md"]);
  check("afterwards only what differs", words.changes(snap("one", [["a.md", "x"], ["b.md", "y"]]), snap("one", [["a.md", "z"], ["c.md", "w"]])).map((one) => `${one.what} ${one.path}`), ["changed a.md", "added c.md", "removed b.md"]);
  const long = Array.from({ length: 300 }, (_, at) => `line ${at}`);
  const diff = words.lineDiff(long.join("\n"), [...long.slice(0, 150), "new", ...long.slice(150)].join("\n"));
  check("no line of what is accepted is left out", [diff.length, diff.filter((one) => one.kind === "add").map((one) => one.text)], [301, ["new"]]);
  const version = (number: number, content: number): { number: number; content: number; action: "update"; from: null; by: string; at: number } => ({ number, content, action: "update", from: null, by: "u", at: 0 });
  check("the accepted one is the newest version of that content", [words.acceptedVersion([version(3, 2), version(2, 1), version(1, 1)], 1), words.acceptedVersion([version(1, 1)], null)], [2, null]);
  check("the states say who is waited for", [words.stateWords({ state: "pending" }, false), words.stateWords({ state: "pending" }, true), words.waitsAcceptance({ state: "disabled" })], ["Waits for the machine's owner to accept", "Waits for you to accept", false]);
  check("paths are judged as the server judges them", [words.pathProblem("a/b.md", []), words.pathProblem("../a", []) === null, words.pathProblem("skill.md", []) === null, words.pathProblem("A.md", ["a.md"]) === null], [null, false, false, false]);
  check("bytes that were no text are binary", [words.isBinary("x.png", ""), words.isBinary("x", "\uFFFD"), words.isBinary("x.md", "a\tb\n")], [true, true, false]);

  const picked = talk.insertMention(talk.EMPTY_DRAFT, { start: 0, query: "" }, { type: "skill", id: "sk_1", name: "Release notes" });
  const sent = talk.composed(picked.draft);
  check("a picked skill is written as its link", sent, "[@Release notes](mention://skill/sk_1) ");
  check("read back as picked, and found for its chip", [talk.decomposed(sent).text, talk.pickedSkills(`${sent}${sent}\n\`[@x](mention://skill/sk_2)\``)], ["@Release notes ", [{ id: "sk_1", name: "Release notes" }]]);
  check("a chat is titled by the words, not the link", titleOf({ title: "", last: { excerpt: sent.trim() } } as never), "@Release notes");
  check("a chat input keeps its picks with the key", keyedSend({ ...EMPTY_INPUT, text: "t", picked: picked.draft.picked }, [], () => "k").picked?.length, 1);

  const demo = (await import("../src/team/demo.js")).createDemoClient();
  const links = async (): Promise<string[]> => (await demo.skills.links("w", "g_builder")).map((one) => `${one.skillId}:${one.state}`);
  check("the stand-in has one of each state", await links(), ["sk_review:changed", "sk_voice:disabled", "sk_release:active"]);
  const stale = await demo.skills.accept("w", "g_builder", "sk_review", 1).then(() => "accepted", (cause) => words.conflicted(cause));
  check("accepting a content number that moved is refused", stale, true);
  await demo.skills.accept("w", "g_builder", "sk_review", 2);
  check("and the one shown is taken", (await links())[0], "sk_review:active");
}

process.stdout.write("\nthe team page: tool servers\n");
{
  const tools = await import("../src/team/tools/model.js");
  const { ApiError } = await import("../src/http.js");
  check("arguments are one a line, as written", tools.argsOf("-y\n\n  two words \n\n"), ["-y", "", "  two words "]);
  const values = (rows: [string, string][]): { replace: boolean; rows: { key: number; name: string; value: string }[] } => ({ replace: true, rows: rows.map(([name, value], key) => ({ key, name, value })) });
  const made = tools.bodyOf({ ...tools.formOf(null), name: "db", command: "run", args: "a\nb", env: values([["TOKEN", "s3cret"]]) }, null, "g_1");
  check("a new command is sent whole", made, { body: { kind: "command", agentId: "g_1", name: "db", command: "run", args: ["a", "b"], env: { TOKEN: "s3cret" } } });
  const held = { id: "srv_1", name: "db", kind: "command" as const, agentId: null, content: 1, agents: 0, command: "run", args: ["a"], envKeys: ["TOKEN"] };
  check("an untouched one sends nothing, and leaves what is saved", tools.bodyOf(tools.formOf(held), held), { body: {} });
  check("no value can be read into the form", tools.formOf(held).env, { replace: false, rows: [] });
  check("replacing with no rows removes them all", tools.bodyOf({ ...tools.formOf(held), env: values([]) }, held), { body: { env: {} } });
  const refused = tools.bodyOf({ ...tools.formOf(held), env: values([["TOKEN", "s3cret"], ["TOKEN", "other"]]) }, held);
  check("what is refused is said without the value", ["error" in refused, JSON.stringify(refused).includes("s3cret")], [true, false]);
  const far = { id: "srv_2", name: "far", kind: "remote" as const, agentId: null, content: 1, agents: 0, url: "https://a.example.com/mcp", headerKeys: ["Authorization"] };
  check("another host drops the saved headers, another path does not", [tools.dropsHeaders({ ...tools.formOf(far), url: "https://b.example.com/mcp" }, far), tools.dropsHeaders({ ...tools.formOf(far), url: "https://a.example.com/x" }, far)], [true, false]);
  for (const code of ["secrets_not_configured", "address_not_allowed", "name_taken", "too_many_servers", "revision_conflict"]) {
    check(`${code} is said in words`, tools.refusalWords(new ApiError(409, code, "raw")) === "raw", false);
  }

  const { waitingTab } = await import("../src/team/agents/waiting.js");
  check("an approval leads to where something waits", [waitingTab([{ state: "active" }], [{ state: "changed" }]), waitingTab([{ state: "pending" }], [{ state: "pending" }]), waitingTab([], [])], ["tools", "skills", "skills"]);

  const demo = (await import("../src/team/demo.js")).createDemoClient();
  const links = async (): Promise<string[]> => (await demo.tools.links("w", "g_builder")).map((one) => `${one.serverId}:${one.state}`);
  check("the stand-in has a changed one and an active one", await links(), ["srv_notes:active", "srv_db:changed"]);
  const stale = await demo.tools.accept("w", "g_builder", "srv_db", 1).then(() => "accepted", () => "refused");
  await demo.tools.accept("w", "g_builder", "srv_db", 2);
  check("only the content that was shown is accepted", [stale, (await links())[1]], ["refused", "srv_db:active"]);
  const saved = await demo.tools.create("w", { name: "k", kind: "command", command: "x", env: { A: "s3cret" } });
  check("a saved value is not answered back", JSON.stringify([saved, await demo.tools.list("w")]).includes("s3cret"), false);

  const skillWords = await import("../src/team/skills/model.js");
  check("a refresh that moved nothing says so", skillWords.refreshedWords({ content: 1 }, { content: 1 }) === skillWords.refreshedWords({ content: 1 }, { content: 2 }), false);
  const url = "https://github.com/example/skills/tree/main/Sprint%20summary";
  const options = { conflict: "fail" as const, visibility: "workspace" as const, people: [] };
  const got = await demo.skills.importUrl("w", url, options);
  check("an address is imported, and again is a conflict", [got.status, got.skill?.source.type, await demo.skills.importUrl("w", url, options).then(() => "", (cause) => (cause as { code: string }).code)], ["created", "github", "conflict"]);
}

process.stdout.write("\nthe team page: usage, limits and their words\n");
{
  const usage = await import("../src/team/usage/model.js");
  const { fieldsProblem, EMPTY_FIELDS } = await import("../src/team/agents/model.js");
  const tokens = (n: number): { input: number; output: number; cacheRead: number; cacheWrite: number } => ({ input: n, output: n, cacheRead: n, cacheWrite: n });
  const day = (date: string, more: object): never => ({ date, runs: 1, succeeded: 1, failed: 0, cancelled: 0, seconds: 10, reported: 0, priced: 0, tokens: null, costUsd: null, ...more }) as never;
  const known = day("2026-03-02", { reported: 1, priced: 1, tokens: tokens(5), costUsd: 0.1 });
  const more = day("2026-03-04", { runs: 2, succeeded: 2, reported: 1, priced: 1, tokens: tokens(7), costUsd: 0.2 });
  const unknown = day("2026-03-09", {});
  const sum = usage.addNumbers([known, more, unknown]);
  check("sums add what is known", [sum.runs, sum.reported, sum.costUsd, sum.tokens?.input], [4, 2, 0.3, 12]);
  check("and leave unknown unknown, never nought", [usage.addNumbers([unknown]).tokens, usage.addNumbers([unknown]).costUsd], [null, null]);
  check("cost is said in words", [usage.costWords(sum), usage.costWords(usage.addNumbers([unknown])), usage.costWords(usage.addNumbers([known]))], ["at least $0.30 · price known for 2 of 4 runs", "No price", "$0.10"]);
  check("a small known cost is not nought", usage.money(0.0001), "under $0.01");
  check("tokens are said short", [usage.tokenWords(null), usage.countWords(999), usage.countWords(1_500), usage.countWords(999_999), usage.countWords(2_000_000)], ["Not reported", "999", "1.5k", "1M", "2M"]);
  check("a run's usage", [usage.runUsageWords(null), usage.runUsageWords({ models: [], costUsd: 1 }), usage.runUsageWords({ models: [{ model: "", ...tokens(250) }], costUsd: null })], ["Usage not reported", "Tokens not reported · $1.00", "1k tokens · No price"]);
  check("the days of a period end today", usage.periodDates(3, "2026-03-01"), ["2026-02-27", "2026-02-28", "2026-03-01"]);
  check("a day is the reader's zone's", [usage.dayIn("Asia/Kolkata", Date.UTC(2026, 2, 1, 20)), usage.dayIn("America/St_Johns", Date.UTC(2026, 2, 1, 1))], ["2026-03-02", "2026-02-28"]);
  check("weeks start on Monday", [usage.weekOf("2026-03-02"), usage.weekOf("2026-03-08"), usage.weekOf("2026-03-09")], ["2026-03-02", "2026-03-02", "2026-03-09"]);
  const daily = usage.buckets([known, more, unknown], 30, "2026-03-09");
  check("by day every day is there, the empty ones without numbers", [daily.length, daily.filter((one) => one.numbers !== null).length], [30, 3]);
  const weekly = usage.buckets([known, more, unknown], 90, "2026-03-09");
  check("from 90 days it is by week", weekly.slice(-2).map((one) => [one.key, one.numbers?.runs]), [["2026-03-02", 3], ["2026-03-09", 1]]);
  check("failure share counts succeeded and failed alone", [usage.failureShare({ succeeded: 3, failed: 1 }), usage.failureShare({ succeeded: 0, failed: 0 })], ["25%", "No finished runs"]);
  check("reasons in words, an unknown code as it is", [usage.reasonName("daily_limit") === "daily_limit", usage.reasonName("brand_new")], [false, "brand_new"]);
  check("the limit of a day is said in words", usage.runErrorWords({ code: "daily_limit", message: "raw" }).includes("Settings"), true);
  const { fileRefusal } = await import("../src/team/files.js");
  const { ApiError } = await import("../src/http.js");
  check("and a full storage", fileRefusal(new ApiError(409, "storage_full", "raw")), usage.STORAGE_FULL);
  const held = { atOnce: null, perDay: 5, storageBytes: 1_234_567_890 };
  check("limits: an empty field is none and an untouched size keeps its bytes", usage.limitsInput(usage.limitsDraft(held), held), held);
  check("limits: gigabytes become bytes", usage.limitsInput({ atOnce: "2", perDay: "", storage: "2" }, held), { atOnce: 2, perDay: null, storageBytes: 2 * 1024 ** 3 });
  check("limits: out of range is refused here", ["error" in usage.limitsInput({ atOnce: "0", perDay: "", storage: "" }, held), "error" in usage.limitsInput({ atOnce: "", perDay: "1.5", storage: "" }, held), "error" in usage.limitsInput({ atOnce: "", perDay: "", storage: "2000" }, held)], [true, true, true]);
  const full = { atOnce: 2, perDay: null, storageBytes: null, used: { atOnce: 2, perDay: 0, storageBytes: 0 } };
  check("a queued run waits for a place only when all are taken", [usage.waitsForPlace(full), usage.waitsForPlace({ ...full, atOnce: 3 }), usage.waitsForPlace({ ...full, atOnce: null }), usage.waitsForPlace(null)], [true, false, false, false]);
  const folder = (cwd: string): boolean => fieldsProblem({ ...EMPTY_FIELDS, name: "a", harness: "claude", cwd }) === null;
  check("home and system folders are refused before sending", ["~", "~/", "/", "/home/lea", "/Users/lea/", "/root"].map(folder), [false, false, false, false, false, false]);
  check("a project's folder is not", ["~/work/app", "/home/lea/app", "/srv/app"].map(folder), [true, true, true]);

  const demo = (await import("../src/team/demo.js")).createDemoClient();
  const read = await demo.usage.analytics("w", { days: 30, tz: "UTC" });
  check("the stand-in's days add up to its totals", usage.addNumbers(read.series), read.totals);
  check("and part of its cost is not known", usage.partlyPriced(read.totals), true);
  const task = await demo.usage.task("w", "t_demo03");
  check("a task's usage counts its ended runs", [task.finished, task.reported, task.costUsd], [3, 3, 0.48]);
}

process.stdout.write("\nthe team page: messengers, their words and the QR code\n");
{
  const words = await import("../src/team/messengers/model.js");
  const qr = await import("../src/team/messengers/qr.js");
  const { ApiError } = await import("../src/http.js");
  const { createHash } = await import("node:crypto");
  const print = (text: string): [number, string] => {
    const modules = qr.qrModules(text);
    return [modules.length, createHash("sha256").update(modules.map((row) => row.map((dark) => (dark ? 1 : 0)).join("")).join("\n")).digest("hex").slice(0, 16)];
  };
  check("QR: the known error correction of the 1-M example", qr.reedSolomon([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  check("QR: the known format and version words", [qr.formatBits(0), qr.formatBits(5), qr.versionBits(7)], [0b101010000010010, 0b100000011001110, 0b000111110010010100]);
  check("QR: byte capacities at level M", [14, 15, 213, 214, 2331].map(qr.versionFor), [1, 2, 10, 11, 40]);
  // Each of these matrices was read back by a system QR reader before it was written down.
  check(
    "QR: the codes themselves",
    ["a", "https://example.com/reemoat/signin?ticket=abc123", "t".repeat(1000)].map(print),
    [[21, "e8ab680854e4019c"], [33, "eed693a8cfc50f56"], [121, "4e79195d649db016"]],
  );
  check("who connects which", [words.mayConnect("telegram", false, true), words.mayConnect("slack", false, true), words.mayConnect("wecom", true, false), words.mayConnect("wecom", false, true)], [false, true, true, false]);
  check("a bot's state in words", [words.stateWords({ status: "active", link: "connected", problem: null }).word, words.stateWords({ status: "active", link: "connecting", problem: null }).word, words.stateWords({ status: "revoked", link: "connecting", problem: null }).word], ["Connected", "Connecting", "Disconnected"]);
  const problems = ["keys_rejected", "unreachable", "conflict", "secret_unreadable", "rate_limited", "unknown", "garbage", "expired", "failed"];
  check("every problem has words of its own", new Set(problems.map((problem) => words.stateWords({ status: "active", link: "failing", problem }).detail)).size, problems.length);
  const codes = ["bad_request", "keys_rejected", "webhook_set", "messenger_unreachable", "not_found", "forbidden", "run_forbidden", "agent_archived", "secrets_not_configured", "bot_taken_here", "bot_taken_archived", "bot_taken_elsewhere", "not_active", "other_bot_connected", "too_many", "channel_chat"];
  check("every refusal has words of its own", codes.filter((code) => words.refusalWords(new ApiError(409, code, "raw")).includes("raw")), []);
  check("the time a code has left", [words.timeLeft(600_000, 0), words.timeLeft(61_500, 0), words.timeLeft(1000, 1000)], ["10:00", "1:02", null]);
  check("what to send and where", [words.linkCommand("K7QM4XRD"), words.botAddress({ kind: "telegram", name: "Builder", handle: "b_bot" }), words.botAddress({ kind: "slack", name: "Reviewer", handle: "r" })], ["/link K7QM4XRD", "@b_bot", "Reviewer"]);
  const link = (id: string, botId: string): { id: string; botId: string; accountName: string; at: number } => ({ id, botId, accountName: "a", at: 1 });
  check("a code has worked once a link that was not there is", [words.linkedNow(new Set(["l1"]), [link("l1", "b")], "b")?.id, words.linkedNow(new Set(["l1"]), [link("l1", "b"), link("l2", "c"), link("l3", "b")], "b")?.id], [undefined, "l3"]);
  const group = { kind: "telegram", botId: "b", group: true, current: true };
  check("a group's chat says why there is no input", words.channelNote(group).includes("nothing to type"), true);
  check("delivery in words", [words.deliveryWords("failed", "telegram"), words.deliveryWords("unknown", "slack")], ["Not delivered to Telegram", "Not known whether it was delivered to Slack"]);

  const demo = (await import("../src/team/demo.js")).createDemoClient();
  const chats = await demo.chat.list("w");
  const inGroup = chats.find((one) => one.channel?.group === true)!;
  check("the stand-in's group chat takes no writing", await demo.chat.send("w", inGroup.id, { text: "hi", key: "k" }).then(() => "sent", (cause) => (cause as { code: string }).code), "channel_chat");
  const held = await demo.messengers.list("w");
  check("and it shows a sign-in by scanning", held.kinds.some((one) => one.connect !== "keys"), true);
  check("keys are not answered back", JSON.stringify([await demo.messengers.connect("w", "g_builder", "telegram", { bot_token: "s3cret" }), await demo.messengers.list("w")]).includes("s3cret"), false);
}

process.stdout.write("\nthe team page: a workspace's own statuses\n");
{
  const s = await import("../src/team/statuses.js");
  const { closed, marking, overdue } = await import("../src/team/ties.js");
  const { pageOf } = await import("../src/team/board/view.js");
  const { choices, conditionWords } = await import("../src/team/views/filter.js");
  const { applyView, DEFAULT_DEFINITION, readDefinition } = await import("@reemoat/protocol");
  const shipped = { key: "shipped", name: "Shipped", description: "", category: "done" as const, color: "teal" as const, parking: false, archived: false };
  const old = { ...shipped, key: "old", name: "Old", archived: true };
  const all = [...s.SYSTEM, shipped, old];
  check("an archived or unknown status still has a name", [s.statusName(all, "old"), s.statusName(all, "gone"), s.statusName(s.SYSTEM, "in_review")], ["Old", "gone", "In review"]);
  check("finished goes by category", [closed({ status: "shipped", category: "done" }), closed({ status: "shipped" }), closed({ status: "cancelled" })], [true, false, true]);
  check("so a finished one of one's own is never late", overdue({ dueOn: "2020-01-01", status: "shipped", category: "done" }, Date.now()), false);
  check("and its column is drawn as a finished one", [pageOf("shipped", all), pageOf("todo", all)], [30, 100]);
  check("a change of status carries the category", s.categorised(all, { status: "shipped" }).category, "done");
  check("a mark stays on any closed status", "duplicateOf" in marking({ status: "wontfix" }, true), false);
  const named = { members: [], agents: [], projects: [], labels: [], statuses: all };
  check("only live ones are offered", choices("status", named).map((one) => one.value).slice(-2), ["cancelled", "shipped"]);
  check("with the seven alone the choices are as before", choices("status", { members: [], agents: [], projects: [], labels: [] }).map((one) => one.label), ["Backlog", "To do", "In progress", "In review", "Blocked", "Done", "Cancelled"]);
  check("a filter on an archived one is still said", conditionWords({ field: "status", values: ["old"] }, named), "Status: Old");
  const columns = applyView([], DEFAULT_DEFINITION, { me: "u", statuses: s.liveKeys(all), myAgents: [], projects: [], subscribed: [], unread: [], today: "2026-01-01", tz: "UTC" }).groups.map((one) => one.key);
  check("the board has a column for each live one", columns, [...s.SYSTEM.map((one) => one.key), "shipped"]);
  const definition = { layout: "board", filter: { match: "all", rules: [{ field: "status", values: ["old"] }] } };
  check("a view naming one is read with every key, and not without", [readDefinition(definition, all.map((one) => one.key)).ok, readDefinition(definition).ok], [true, false]);
  check("a status in use says how many", [s.inUseWords("Shipped", 1).startsWith("1 task is"), s.inUseWords("Shipped", 3).startsWith("3 tasks are")], [true, true]);

  const { createDemoClient } = await import("../src/team/demo.js");
  const demo = createDemoClient();
  const made = await demo.createStatus("w", { name: "Staging", category: "started" });
  await demo.patchStatus("w", made.key, { position: 0 });
  const started = async (): Promise<string[]> => (await demo.statuses("w")).filter((one) => one.category === "started").map((one) => one.key);
  check("the stand-in orders among the category", (await started())[0], made.key);
  const refused = await demo.deleteStatus("w", "in_testing").then(() => null, (cause) => [(cause as { code: string }).code, (cause as { detail: { count: number } }).detail.count]);
  check("it will not archive one in use", refused, ["status_in_use", 1]);
  await demo.deleteStatus("w", made.key);
  check("and keeps an archived one", (await demo.statuses("w")).find((one) => one.key === made.key)?.archived, true);
  check("its tasks carry the category", (await demo.tasks("w")).tasks.find((one) => one.status === "in_testing")?.category, "started");
}

process.stdout.write("\nthe team page: processes\n");
{
  const p = await import("../src/team/processes/model.js");
  const { SYSTEM } = await import("../src/team/statuses.js");
  const { ApiError } = await import("../src/http.js");
  const qa = { name: "QA", category: "started" as const, color: "teal" as const };
  const draft = p.ordered([...p.startingSteps(), p.blankStep("", qa), p.blankStep("blocked")]);
  check("the fixed ones keep their places", draft.map(p.refOf), ["todo", "in_progress", "in_review", "QA", "blocked", "done", "cancelled"]);
  check("a middle step moves", p.moveStep(draft, 3, 1).map(p.refOf).slice(0, 3), ["todo", "QA", "in_progress"]);
  check("and never past a fixed one", [p.moveStep(draft, 1, 0).map(p.refOf), p.moveStep(draft, 3, 4).map(p.refOf)], [draft.map(p.refOf), draft.map(p.refOf)]);
  const pointing = draft.map((one) => (one.status === "in_progress" ? { ...one, next: "QA", back: "todo" } : one));
  check("a removed step takes the pointers to it", p.removeStep(pointing, "QA").find((one) => one.status === "in_progress")?.next, "");
  check("todo, done and cancelled stay", draft.filter((one) => !p.removable(one)).map(p.refOf), ["todo", "done", "cancelled"]);
  const handing = [{ ...p.blankStep("in_progress"), handler: { type: "member" as const, id: "u" }, instructions: "x", byInstructions: true, next: "done" }, { ...p.blankStep("", qa), instructions: "left" }];
  check("what is sent: by instructions only for agents, instructions only with a handler", p.stepsInput(handing), [
    { status: "in_progress", handler: { type: "member", id: "u" }, instructions: "x" },
    { newStatus: qa, handler: { type: "none" }, instructions: "" },
  ]);
  const keys = ["todo", "in_progress", "blocked", "done", "cancelled"];
  check("next without saying skips blocked and closed", [p.defaultNext(SYSTEM, keys, "in_progress"), p.defaultNext(SYSTEM, keys, "done")], ["done", null]);
  const step = (status: string): { status: string; handler: { type: "none" }; instructions: string; problem: null } => ({ status, handler: { type: "none" }, instructions: "", problem: null });
  const process_ = (id: string, held: string[]) => ({ id, name: id, description: "", isDefault: id === "default", ownerId: null, steps: held.map(step), projectIds: [], revision: 1, may: { change: false } });
  const processes = [process_("default", ["todo", "done"]), process_("pr", ["done", "todo", "in_review"])];
  const projects = [{ id: "a", processId: "pr" }, { id: "b" }];
  const offered = (id: string | null): string[] => p.allowedStatuses(SYSTEM, processes, projects, id).map((one) => one.key);
  check("a project offers its process's statuses, in its order", [offered("a"), offered("b"), offered(null)], [["done", "todo", "in_review"], ["todo", "done"], ["todo", "done"]]);
  check("many tasks offer what all have", p.allowedForAll(SYSTEM, processes, projects, ["a", "b"]).map((one) => one.key), ["done", "todo"]);
  check("until read, every live one", p.allowedStatuses(SYSTEM, null, projects, "a").length, 7);
  check("only where moves hand on may a run lose its say", [p.passesOn(processes, projects, null), p.passesOn(null, projects, "a"), p.passesOn([{ ...processes[0]!, id: "default", steps: [] }], [{ id: "z" }], "z")], [false, false, false]);
  const run = (status: "queued" | "succeeded" | "failed", at: string, queuedAt: number) => ({ status, step: at, queuedAt });
  const handler = { handler: { type: "agent" as const, id: "g" } };
  const task = { status: "todo", agentId: "g" };
  check("a step's state is its newest run", [p.stepState(handler, task, [run("failed", "todo", 1), run("queued", "todo", 2), run("succeeded", "done", 3)], false), p.stepState(handler, task, [], false), p.stepState(handler, { ...task, waiting: true }, [], false), p.stepState(handler, task, [], true)], ["queued", "held", "waiting", "skipped"]);
  check("skipped is said until something newer", [p.skippedReason([{ type: "event", kind: "step_skipped", data: { status: "todo", reason: "agent_archived" } }], "todo"), p.skippedReason([{ type: "event", kind: "step_skipped", data: { status: "todo", reason: "x" } }, { type: "event", kind: "status", data: {} }], "todo")], ["agent_archived", null]);
  const codes = ["handoff_not_allowed", "status_create_forbidden", "process_name_taken", "too_many_processes", "process_is_default", "process_mismatch", "revision_conflict", "mapping_required", "step_moved", "invocation_not_allowed", "project_access_blocked", "process_in_use", "status_not_in_process"];
  check("every refusal has words of its own", codes.filter((code) => p.processRefusal(new ApiError(409, code, "raw")) === null), []);
  check("with names for keys", p.processRefusal(new ApiError(400, "status_not_in_process", "no", { processName: "Dev", allowed: ["todo"] }), () => "To do"), "The process Dev has no such status. It has To do.");

  const { createDemoClient } = await import("../src/team/demo.js");
  const demo = createDemoClient();
  const app = (await demo.processes.list("w")).find((one) => one.id === "pr_app")!;
  check("the stand-in has a process a project uses", app.projectIds, ["p_web"]);
  const plan = await demo.processes.planChoose("w", "p_web", null);
  check("leaving it asks where tasks go", plan.required.length > 0, true);
  check("and refuses without", await demo.processes.choose("w", "p_web", null).then(() => "done", (cause) => (cause as { code: string }).code), "mapping_required");
  check("a stale save is refused", await demo.processes.change("w", "pr_app", { baseRevision: 9 }).then(() => "done", (cause) => (cause as { code: string }).code), "revision_conflict");
  const todo = (await demo.tasks("w")).tasks.find((one) => one.projectId === "p_web" && one.status === "todo")!;
  const preview = await demo.processes.handoff("w", todo.id, { status: "in_progress" });
  check("a move says who gets it first", preview.handoff && preview.handler, { type: "agent", id: "g_builder" });
  const moved = await demo.patchTask("w", todo.id, { status: "in_progress" });
  check("and hands it on", [moved.agentId, moved.run?.step], ["g_builder", "in_progress"]);
  const slack = await import("../src/team/messengers/model.js");
  check("the Slack manifest has what the server uses", ["socket_mode_enabled: true", "message.im", "users:read", "command: /link"].filter((one) => !slack.SLACK_MANIFEST.includes(one)), []);
}

process.stdout.write("\nthe team page: a project's check-ins and a copied process\n");
{
  const words = await import("../src/team/checkins/model.js");
  const { ApiError } = await import("../src/http.js");
  const last = (status: "idle" | "running" | "silent" | "failed" | "timeout", lastOutcome: string | null, lastNote: string | null = null): string => words.outcomeWords({ status, checkin: { lastOutcome, lastNote } });
  check("what came of the last one", [last("idle", null), last("running", "triggered"), last("silent", "silent", "All quiet."), last("timeout", "failed")], ["None yet.", "A check is running now.", "Nothing needed you: All quiet.", "It ran out of time."]);
  check("a skipped one is told from a run", [words.skipped("skipped_offline"), words.skipped("reported"), words.skipped(null)], [true, false, false]);
  check("every pause has words of its own", new Set(["idle_paused", "project_closed", "session_archived", "permission_revoked"].map(words.pausedWords)).size, 4);
  const codes = ["checkin_forbidden", "checkin_unavailable", "chat_busy", "lead_offline"];
  check("every check-in refusal is in words", codes.filter((code) => words.checkinRefusal(new ApiError(409, code, "raw")) === "raw"), []);

  const { createDemoClient } = await import("../src/team/demo.js");
  const demo = createDemoClient();
  const off = await demo.checkins.read("w", "p_web");
  check("a project has none until turned on", [off.checkin.state, off.checkin.chatId], ["off", null]);
  check("without a lead agent it is not turned on", await demo.checkins.change("w", "p_web", { enabled: true }).then(() => "done", (cause) => (cause as { code: string }).code), "bad_request");
  await demo.patchProject("w", "p_web", { leadType: "agent", leadId: "g_builder", openLead: true });
  const chatId = (await demo.checkins.read("w", "p_web")).checkin.chatId;
  check("choosing a lead agent opens a chat with it", (await demo.chat.list("w")).find((one) => one.id === chatId)?.agentId, "g_builder");
  const on = await demo.checkins.change("w", "p_web", { enabled: true });
  check("turned on, the chat is kept and the next one planned", [on.checkin.chatId === chatId, on.checkin.state, on.checkin.nextAt !== null], [true, "on", true]);

  const p = await import("../src/team/processes/model.js");
  const fresh = createDemoClient();
  const processes = await fresh.processes.list("w");
  const projects = await fresh.projects("w");
  check("a project with no process may copy another's", p.copySources(processes, projects, "p_daemon").map((one) => one.project.id), ["p_web"]);
  check("and one with its own may not", p.copySources(processes, projects, "p_web"), []);
  const source = processes.find((one) => one.id === "pr_app")!;
  const { status, step } = p.unchangedStep(source);
  check("the step written back hands to nobody", [status, step.handler.type], ["cancelled", "none"]);
  await fresh.processes.choose("w", "p_daemon", source.id, { in_progress: "in_progress" });
  const copy = await fresh.processes.copyFor("w", source.id, status, step, "p_daemon");
  check("the copy is that project's alone", [copy.id !== source.id, copy.projectIds], [true, ["p_daemon"]]);
}
