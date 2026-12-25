import { check, sleep } from "./webcheck.env.js";
import type { Task } from "../src/team/types.js";

const { foldRun } = await import("../src/team/steps.js");
const { feedStep, follow } = await import("../src/team/feed.js");
const { dropIndex } = await import("../src/team/board/view.js");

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
  const task = (id: string, updatedAt: number, title: string, priority?: Task["priority"]): Task => ({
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
  const task = (id: string, projectId: string | null): Task => ({
    id, number: 1, title: id, description: "", status: "todo", agentId: null, createdBy: "u", createdAt: 0, updatedAt: 0, run: null, projectId, key: "W-1",
  });
  const workspace = { id: "w", name: "W", slug: "w", prefix: "W", role: "member" as const, pinned: true };
  const held = {
    workspace,
    workspaces: [workspace],
    tasks: [task("a", "p"), task("b", null)],
    agents: [],
    members: [],
    projects: [{ id: "p", name: "P", access: "private" as const, mine: true, manager: "u" }],
    runs: new Map([["a", []]]),
    peopleTick: 0,
  };
  check("a hidden event changes nothing", applyEvent(held, { seq: 1, kind: "hidden" }), { patch: {} });
  check("a task out of sight is removed", applyEvent(held, { seq: 1, kind: "task.gone", data: { id: "a" } }).patch.tasks?.map((one) => one.id), ["b"]);
  const gone = applyEvent(held, { seq: 1, kind: "project.gone", data: { id: "p" } }).patch;
  check("a project out of sight takes its tasks and their runs", [gone.projects, gone.tasks?.map((one) => one.id), gone.runs?.size], [[], ["b"], 0]);
  const project = (id: string, mine: boolean): { id: string; name: string; access: "private"; manager: null; mine: boolean } => ({ id, name: id, access: "private", manager: null, mine });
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
