import { randomBytes } from "node:crypto";
import { LOST_AFTER_MS, Tape, check, sleep, until, world, type Machine, type Person } from "./teamcheck.world.js";

type Who = { id: string; key: string };
const EVERYONE = { mode: "public_to", targets: [{ type: "workspace" }] };
const PRIVATE = { mode: "private" };
const MIN = 60_000;

/** Work that stops goes on by itself or is said to somebody, and a task says what is so. */
export async function steady(): Promise<void> {
  let ahead = 0;
  const w = await world({ now: () => Date.now() + ahead, tickMs: 50 }, randomBytes(32).toString("base64"));
  const later = async (ms: number): Promise<void> => {
    ahead += ms;
    await sleep(600);
  };
  const link = async (machine: Machine, holding: object[] = [], more: object = {}) => {
    const tape = await Tape.open(`${w.url}/team/v1/machine/link`, machine.key);
    tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding, chats: true, docs: true, settings: true, automations: true, extensions: true, processes: true, places: true, says: true, ...more });
    await tape.wait((m) => m.type === "welcome");
    let n = 0;
    const ask = (message: object): Promise<any> => {
      const id = `${machine.id}-${++n}`;
      tape.send({ ...message, id });
      return tape.wait((m) => m.id === id);
    };
    const claim = async (): Promise<any[]> => (await ask({ type: "claim", max: 20 })).runs;
    const start = async (run: any): Promise<any> => run && ask({ type: "run_started", run: run.run, attempt: run.attempt, session: run.resume ?? `s_${run.run}` });
    const finish = async (run: any, text = "ok"): Promise<any> => run && ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome: "succeeded", text, error: null, handover: null });
    const fail = async (run: any, code: string, extra: object = {}): Promise<any> => run && ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome: "failed", text: "", error: { code, message: code, ...extra }, handover: null });
    const drain = async (): Promise<number> => {
      let all = 0;
      for (let held = await claim(); held.length > 0; held = await claim()) {
        for (const run of held) {
          await start(run);
          await finish(run);
          all += 1;
        }
      }
      return all;
    };
    const one = async (): Promise<any> => {
      const [run] = await claim();
      if (run !== undefined) await start(run);
      return run;
    };
    return { tape, ask, claim, start, finish, fail, drain, one };
  };
  const desk = async (tag: string, roles: Record<string, string> = {}) => {
    const boss = w.person(`boss-${tag}`);
    const at = `/workspaces/${(await w.call(boss, "POST", "/workspaces", { name: tag })).body.id as string}`;
    const api = (who: Who, method: string, path: string, body?: unknown): Promise<any> => w.call(who as Person, method, `${at}${path}`, body);
    const people: Record<string, Person> = { boss };
    for (const [name, role] of Object.entries({ ann: "member", mia: "member", ...roles })) {
      people[name] = w.person(`${name}-${tag}`);
      await w.call(people[name], "POST", `/links/${(await api(boss, "POST", "/links", { role })).body.code}/join`, {});
    }
    const { ann, mia } = people as { ann: Person; mia: Person };
    const mac = w.machine(mia, `mac-${tag}`);
    const l = await link(mac);
    const agent = async (name: string, access: unknown = EVERYONE, more: object = {}, who = mia, machine = mac): Promise<string> =>
      (await api(who, "POST", "/agents", { name, machineId: machine.id, harness: "claude", cwd: "/tmp/mia", maxRuns: 9, access, ...more })).body.id;
    const task = async (who: Person, more: object = {}): Promise<any> => (await api(who, "POST", "/tasks", { title: "Work", ...more })).body;
    const read = async (id: string): Promise<any> => (await api(boss, "GET", `/tasks/${id}`)).body;
    const lines = async (id: string): Promise<any[]> => (await api(boss, "GET", `/tasks/${id}/comments`)).body.comments;
    const codes = async (id: string): Promise<string[]> => (await lines(id)).filter((c) => c.system != null).map((c) => c.system.code);
    const inbox = async (who: Person, id: string): Promise<string[]> => (await api(who, "GET", "/inbox")).body.rows.filter((r: any) => r.taskId === id).flatMap((r: any) => r.kinds);
    const say = (who: Who, id: string, text: string, more: object = {}): Promise<any> => api(who, "POST", `/tasks/${id}/comments`, { text, ...more });
    return { at, api, agent, task, read, lines, codes, inbox, say, mac, l, boss, ann, mia, people };
  };
  const as = (run: any): Who => ({ id: "", key: run.token });
  const said = (answer: any): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];
  const call = (agent: string): string => `[@x](mention://agent/${agent})`;
  const live = (task: any): string[] => task.runs.map((r: any) => r.status);

  const part = async (name: string | null, work: () => Promise<void>): Promise<void> => {
    if (name !== null) process.stdout.write(`  ${name}\n`);
    // One part's surprise does not hide what the others find.
    await work().catch((error: unknown) => check(`${name ?? "the same, further"}: ran to its end`, String(error), null));
  };

  try {
    await part("a run cut off goes on", async () => {
      const { api, agent, task, read, codes, inbox, l, ann } = await desk("cut");
      const max = await agent("Max");
      const t = await task(ann, { agentId: max });
      const run = await l.one();
      await l.fail(run, "daemon_shutdown");
      const again = await l.one();
      check("a planned stop is tried again in the same conversation", [again?.resume, again?.run !== run.run], [`s_${run.run}`, true]);
      check("whose agent is told it was cut off", /cut off/.test(again?.prompt ?? ""), true);
      check("and nobody is alarmed", [await codes(t.id), await inbox(ann, t.id)], [[], []]);
      await l.fail(again, "daemon_shutdown");
      const third = await l.one();
      check("a second restart does not end it either", third !== undefined, true);
      await l.finish(third, "did it");
      check("the end is the answer", live(await read(t.id)).sort(), ["failed", "failed", "succeeded"]);

      const stopped = await task(ann, { agentId: max });
      const going = await l.one();
      await api(ann, "POST", `/runs/${going.run}/cancel`, {});
      await l.fail(going, "daemon_shutdown");
      check("one a person was stopping is not begun again", [(await l.claim()).length, live(await read(stopped.id)).length], [0, 1]);

      const shut = await task(ann, { agentId: max });
      const over = await l.one();
      await api(ann, "PATCH", `/tasks/${shut.id}`, { status: "done" });
      await l.fail(over, "machine_lost");
      check("nor is one whose task was closed meanwhile", (await l.claim()).length, 0);

      const busy = await task(ann, { agentId: max });
      const first = await l.one();
      await l.fail(first, "provider_overloaded");
      check("an overloaded provider is given a minute", (await l.claim()).length, 0);
      await later(MIN + 1_000);
      const second = await l.one();
      check("and then tried again", second?.resume, `s_${first.run}`);
      if (second !== undefined) await l.finish(second);
      check("with nothing said", await codes(busy.id), []);
    });

    await part(null, async () => {
      const { api, agent, l, ann } = await desk("cutchat");
      const max = await agent("Max");
      const chat = (await api(ann, "POST", "/chats", { agentId: max })).body.id;
      await api(ann, "POST", `/chats/${chat}/messages`, { text: "DO THE THING" });
      const run = await l.one();
      check("a first turn of a chat is told of no cut", /cut off/.test(run?.prompt ?? "none cut off"), false);
      await l.fail(run, "daemon_shutdown");
      const again = await l.one();
      check("a chat's turn cut off goes on, and is told", [again?.chat?.id === chat, /cut off/.test(again?.prompt ?? "")], [true, true]);
      await l.finish(again);
    });
    await part("a machine back after it was given up", async () => {
      const { agent, task, read, lines, l, ann, mac } = await desk("back");
      const max = await agent("Max");
      const done = await task(ann, { agentId: max });
      const other = await task(ann, { agentId: max });
      const [one, two] = await l.claim();
      await l.start(one);
      await l.start(two);
      l.tape.close();
      await until(async () => (live(await read(done.id)).includes("failed") && live(await read(other.id)).includes("failed")) || null, LOST_AFTER_MS + 8_000);
      check("both are given up and wait to be tried again", [live(await read(done.id)).sort(), live(await read(other.id)).sort()], [["failed", "queued"], ["failed", "queued"]]);
      const back = await link(mac, [one, two].map((r) => ({ run: r.run, attempt: r.attempt })));
      check("what it still holds is its own again, and is not handed out twice", [(await back.claim()).length, back.tape.got.some((m: any) => m.type === "cancel")], [0, false]);
      const mine = done.id === one.task.id ? one : two;
      await back.finish(mine, "FINISHED OFFLINE");
      check("the finished answer is kept", (await lines(done.id)).some((c) => c.text.includes("FINISHED OFFLINE")), true);
      await back.finish(mine === one ? two : one);
      const third = await task(ann, { agentId: max });
      const held = await back.one();
      back.tape.close();
      await until(async () => live(await read(third.id)).includes("failed") || null, LOST_AFTER_MS + 8_000);
      const empty = await link(mac);
      const retry = await empty.one();
      check("a machine that holds nothing gets the new try", retry?.resume, `s_${held.run}`);
      await empty.finish(retry);
    });

    await part("work that may not go on is said", async () => {
      const { api, agent, task, read, codes, inbox, say, l, boss, ann, mia, people } = await desk("drop", { bob: "member" });
      const bob = people["bob"]!;
      const max = await agent("Max");
      const t = await task(ann, { agentId: max, status: "in_progress" });
      await api(mia, "PATCH", `/agents/${max}`, { access: PRIVATE });
      check("access taken away: nothing is handed out", (await l.claim()).length, 0);
      const after = await read(t.id);
      check("the task says why, its starter hears, and it is not in progress", [await codes(t.id), await inbox(ann, t.id), after.status, after.runs[0].error?.code], [["run_dropped"], ["task_failed"], "todo", "invocation_not_allowed"]);
      await api(mia, "PATCH", `/agents/${max}`, { access: EVERYONE });

      const both = await task(ann);
      const top = (await say(ann, both.id, `${call(max)} ANN'S BIG JOB`)).body;
      const joined = await say(bob, both.id, `${call(max)} BOB'S TIDY`, { parentId: top.id ?? top.comment.id });
      check("a second writer joins the waiting run", joined.body.outcomes?.[0]?.status, "coalesced");
      await api(boss, "DELETE", `/members/${bob.id}`);
      const run = await l.one();
      check("one writer gone, the other's words still run, in their own name", [run?.prompt.includes("ANN'S BIG JOB"), run?.prompt.includes("BOB'S TIDY"), (await read(both.id)).runs.find((r: any) => r.id === run?.run)?.startedBy], [true, false, ann.id]);
      if (run !== undefined) await l.finish(run);

      const failing = await task(ann, { agentId: max });
      const bad = await l.one();
      await l.fail(bad, "agent_error");
      check("a colleague's agent failed on your task: you hear of it", await inbox(ann, failing.id), ["task_failed"]);

      const left = await task(ann, { agentId: max, status: "in_progress" });
      const waiting = await task(ann, { agentId: max });
      await l.one();
      await api(boss, "DELETE", `/members/${mia.id}`);
      check("the agent's owner leaves: both say so", [await codes(left.id), await codes(waiting.id), (await read(left.id)).status], [["run_dropped"], ["run_dropped"], "todo"]);
      check("and their starter hears of both", [await inbox(ann, left.id), await inbox(ann, waiting.id)], [["task_failed"], ["task_failed"]]);
    });
    await part(null, async () => {
      const { agent, task, read, codes, inbox, l, ann, mia, mac } = await desk("gone");
      const max = await agent("Max");
      const going = await task(ann, { agentId: max, status: "in_progress" });
      await l.one();
      const waiting = await task(ann, { agentId: max });
      await w.call(mia, "DELETE", `/machines/${mac.id}`);
      await sleep(300);
      check("a machine is removed: each says so once, and no try is made to be thrown away", [await codes(going.id), await codes(waiting.id), live(await read(going.id)).length], [["run_dropped"], ["run_dropped"], 1]);
      check("with word to whoever waits", [await inbox(ann, going.id), await inbox(ann, waiting.id)], [["task_failed"], ["task_failed"]]);
    });

    await part("a closed task", async () => {
      const { api, agent, task, read, say, l, ann } = await desk("closed");
      const max = await agent("Max");
      const t = await task(ann, { agentId: max });
      const asked = await task(ann);
      await say(ann, asked.id, `${call(max)} write a summary`);
      await api(ann, "PATCH", `/tasks/${t.id}`, { status: "cancelled" });
      await api(ann, "PATCH", `/tasks/${asked.id}`, { status: "done" });
      const held = await l.claim();
      check("closing it takes its waiting start away, and a question asked stays", held.map((r) => r.task.id), [asked.id]);
      check("whose agent is told it is closed and nothing of statuses", [/task is closed/i.test(held[0]?.prompt), /in_progress/.test(held[0]?.prompt)], [true, false]);
      await l.start(held[0]);
      check("and does not open it again", [said(await api(as(held[0]), "PATCH", `/tasks/${asked.id}`, { status: "in_progress", priority: "high" })), (await read(asked.id)).priority === "high"], [[409, "task_closed"], false]);
      await l.finish(held[0]);
      await say(ann, asked.id, `${call(max)} please open it again and go on`);
      const called = await l.one();
      check("called after the closing, it may", (await api(as(called), "PATCH", `/tasks/${asked.id}`, { status: "in_progress" })).status, 200);
      await l.finish(called);
      const mine = await task(ann, { agentId: max });
      const own = await l.one();
      check("an agent may take back its own closing", [(await api(as(own), "PATCH", `/tasks/${mine.id}`, { status: "done" })).status, (await api(as(own), "PATCH", `/tasks/${mine.id}`, { status: "in_progress" })).status], [200, 200]);
      await l.finish(own);
    });

    await part("the result is on the task", async () => {
      const { api, agent, task, read, lines, l, ann } = await desk("result");
      const max = await agent("Max");
      const t = await task(ann, { agentId: max });
      const run = await l.one();
      const note = await api(as(run), "POST", `/tasks/${t.id}/comments`, { text: "looking at it", kind: "progress_update" });
      check("a progress note is taken", note.status, 201);
      check("it is no result", [said(await api(as(run), "PATCH", `/tasks/${t.id}`, { status: "in_review", priority: "high" })), (await read(t.id)).priority === "high"], [[409, "comment_first"], false]);
      await l.finish(run, "THE RESULT");
      check("and what was said last is posted beside it", (await lines(t.id)).some((c) => c.text === "THE RESULT"), true);
      const u = await task(ann, { agentId: max });
      const two = await l.one();
      await api(as(two), "POST", `/tasks/${u.id}/comments`, { text: "done: all of it" });
      check("with the result written it goes to review, a field of its own beside", [(await api(as(two), "PATCH", `/tasks/${u.id}`, { status: "in_review", prAutoCompleteDisabled: true })).status, (await read(u.id)).status], [200, "in_review"]);
      const no = await api(as(two), "PATCH", `/tasks/${u.id}`, { agentId: max });
      check("a field it may not send is named", [said(no), JSON.stringify(no.body).includes("agentId")], [[403, "run_forbidden"], true]);
      await l.finish(two, "said twice");
      check("and is not said twice", (await lines(u.id)).filter((c) => c.system == null).length, 1);
    });

    await part("started when it is time", async () => {
      const { api, agent, task, read, say, codes, inbox, l, ann, mia } = await desk("time");
      const max = await agent("Max");
      const blocker = await task(ann);
      const t = await task(ann, { agentId: max, blockedBy: [blocker.id] });
      await say(ann, t.id, `${call(max)} what do you think?`);
      const answer = await l.one();
      await api(ann, "PATCH", `/tasks/${blocker.id}`, { status: "done" });
      await l.finish(answer);
      const [work, ...extra] = await l.claim();
      check("what it waited for closed during a comment's run: its work still begins, once", [work?.task.id, extra.length, /waited for/.test(work?.prompt)], [t.id, 0, true]);
      await l.start(work);
      await l.finish(work);

      const parent = await task(ann, { agentId: max, status: "in_progress" });
      await l.drain();
      const child = await task(ann, { parentId: parent.id });
      await say(ann, parent.id, `${call(max)} a question`);
      await api(ann, "PATCH", `/tasks/${child.id}`, { status: "done" });
      const first = await l.one();
      await l.finish(first);
      const next = await l.one();
      check("the last subtask likewise", [first?.prompt, next?.prompt].filter((p) => /subtasks/i.test(p ?? "") && /were closed/.test(p)).length, 1);
      if (next !== undefined) await l.finish(next);
      await l.drain();

      const parked = await task(ann, { agentId: max, status: "backlog" });
      await say(ann, parked.id, `${call(max)} is this clear?`);
      check("out of the backlog it gets a start of its own", (await api(ann, "PATCH", `/tasks/${parked.id}`, { status: "todo" })).body.outcome?.status, "queued");
      check("two runs, one after the other", await l.drain(), 2);
      await api(ann, "PATCH", `/tasks/${parked.id}`, { status: "backlog" });
      await api(ann, "PATCH", `/tasks/${parked.id}`, { status: "todo" });
      await api(ann, "PATCH", `/tasks/${parked.id}`, { status: "backlog" });
      await api(ann, "PATCH", `/tasks/${parked.id}`, { status: "todo" });
      check("and never two of the same", await l.drain(), 1);

      const own = await agent("Own", PRIVATE);
      const stop = await task(mia);
      const held = await task(mia, { agentId: own, blockedBy: [stop.id] });
      await api(ann, "PATCH", `/tasks/${stop.id}`, { status: "done" });
      const line = (await api(mia, "GET", `/tasks/${held.id}/comments`)).body.comments.find((c: any) => c.system?.code === "not_started");
      check("closed by somebody who may not start it: it says who and why, and its maker hears", [(await l.claim()).length, line?.system.reason, line?.system.by?.id ?? line?.system.by, await inbox(mia, held.id)], [0, "invocation_not_allowed", ann.id, ["task_failed"]]);
      check("nothing else is said there", await codes(held.id), ["not_started"]);
      void read;
    });

    await part("a step nobody else may start", async () => {
      const { api, agent, task, read, lines, l, boss, ann, mia } = await desk("step");
      const own = await agent("Reviewer", PRIVATE);
      const steps = [{ status: "todo" }, { status: "in_progress" }, { status: "in_review", handler: { type: "agent", id: own }, instructions: "Review it." }, { status: "done" }];
      const made = await api(mia, "POST", "/processes", { name: "Flow", steps });
      check("the step is saved, and says not everybody can start its agent", [made.status, made.body.steps?.find((s: any) => s.status === "in_review")?.problem], [201, "not_open_to_all"]);
      const project = (await api(boss, "POST", "/projects", { name: "p" })).body.id;
      await api(boss, "PUT", `/projects/${project}/process`, { processId: made.body.id });
      const t = await task(ann, { projectId: project });
      const moved = await api(ann, "PATCH", `/tasks/${t.id}`, { status: "in_review" });
      check("moved by somebody who may not start it, the task moves", [moved.status, (await read(t.id)).status, moved.body.outcome?.status, moved.body.outcome?.reason], [200, "in_review", "blocked", "invocation_not_allowed"]);
      check("nobody is started", (await l.claim()).length, 0);
      check("nor does it stand in the way where no start is wanted", (await api(ann, "POST", "/tasks", { title: "x", projectId: project, status: "in_review", start: false })).status, 201);
      const u = await task(ann, { projectId: project });
      await api(mia, "PATCH", `/tasks/${u.id}`, { status: "in_review" });
      check("moved by its owner it is started", (await l.claim()).map((r) => r.task.id), [u.id]);
      void lines;
    });

    await part("what is said before and after a comment", async () => {
      const { api, agent, task, say, l, ann, mia, codes } = await desk("said");
      const own = await agent("Own", PRIVATE);
      const t = await task(mia, { agentId: own });
      await l.drain();
      const seen = (await api(ann, "POST", `/tasks/${t.id}/comments/preview`, { text: "please redo it" })).body;
      check("the box does not promise an agent you may not start", [seen.agents, seen.outcomes.map((o: any) => [o.id, o.status, o.reason])], [[], [[own, "blocked", "invocation_not_allowed"]]]);
      const posted = await say(ann, t.id, "please redo it");
      check("nor after it is posted, and the thread stays clean", [posted.status, posted.body.outcomes.map((o: any) => o.reason), await codes(t.id)], [201, ["invocation_not_allowed"], []]);
      check("its owner's words start it", (await say(mia, t.id, "please redo it")).body.outcomes.length + (await l.claim()).length, 1);
    });

    await part("the plan's limit", async () => {
      const { api, agent, task, codes, inbox, l, ann, mia } = await desk("limit");
      const now = (): number => Date.now() + ahead;
      const off = await agent("Off");
      const a = await task(ann, { agentId: off });
      await l.fail(await l.one(), "provider_quota", { retryAt: now() + 30 * MIN });
      check("without the switch it fails and says so", [await codes(a.id), (await api(ann, "GET", `/agents/${off}`)).body.held], [["run_failed"], null]);

      const on = await agent("On");
      check("the switch is on the agent", (await api(mia, "PATCH", `/agents/${on}`, { waitLimit: true })).body.waitLimit, true);
      const t = await task(ann, { agentId: on });
      const other = await task(ann, { agentId: on });
      const [one, two] = await l.claim();
      await l.start(one);
      await l.start(two);
      const waiting = await task(ann, { agentId: on });
      const at = now() + 30 * MIN;
      await l.fail(one, "provider_quota", { retryAt: at });
      const held = (await api(ann, "GET", `/agents/${on}`)).body.held;
      check("with it, the agent waits for the time told", [held?.code, held?.until >= at && held?.until <= at + 2 * MIN], ["provider_quota", true]);
      await l.finish(two);
      await l.drain();
      await api(mia, "PATCH", `/agents/${on}`, { waitLimit: true });
      check("and says nothing is wrong", [await codes(t.id), await inbox(ann, t.id)], [[], []]);
      void [other, waiting];
    });
    await part(null, async () => {
      const { api, agent, task, codes, l, ann, mia } = await desk("hold");
      const now = (): number => Date.now() + ahead;
      const on = await agent("On", EVERYONE, { maxRuns: 9 });
      await api(mia, "PATCH", `/agents/${on}`, { waitLimit: true });
      const tasks = [];
      tasks.push(await task(ann, { agentId: on }));
      const one = await l.one();
      for (let i = 0; i < 3; i++) tasks.push(await task(ann, { agentId: on }));
      await l.fail(one, "provider_quota", { retryAt: now() + 30 * MIN });
      check("held: none of its work is handed out", (await l.claim()).length, 0);
      await later(32 * MIN);
      const probe = await l.claim();
      check("after the time one goes first, in its conversation", [probe.length, probe[0]?.resume], [1, `s_${one.run}`]);
      await l.start(probe[0]);
      await l.finish(probe[0]);
      const rest = await l.claim();
      check("and with it done, all the rest", [rest.length, (await api(ann, "GET", `/agents/${on}`)).body.held], [3, null]);
      for (const run of rest) {
        await l.start(run);
        await l.finish(run);
      }
      check("not one of them failed", (await Promise.all(tasks.map((t) => codes(t.id)))).flat(), []);

      const a = await task(ann, { agentId: on });
      await l.fail(await l.one(), "provider_quota", { retryAt: now() + 30 * MIN });
      check("Try now lets it go at once", [(await api(ann, "POST", `/agents/${on}/release`, {})).status, (await l.claim()).map((r) => r.task.id)], [200, [a.id]]);
      const c = await task(ann, { agentId: on });
      const d = await task(ann, { agentId: on });
      void [c, d];
    });
    await part(null, async () => {
      const { agent, task, codes, api, l, ann } = await desk("auth");
      const max = await agent("Max");
      const tasks: any[] = [await task(ann, { agentId: max })];
      const one = await l.one();
      for (let i = 0; i < 5; i++) tasks.push(await task(ann, { agentId: max }));
      await l.fail(one, "provider_auth");
      check("a sign-in ended: one is failed and five wait", [(await l.claim()).length, (await Promise.all(tasks.map((t) => codes(t.id)))).flat(), (await api(ann, "GET", `/agents/${max}`)).body.held?.code], [0, ["run_failed"], "provider_auth"]);
      await later(16 * MIN);
      check("then one is let through to see", (await l.claim()).length, 1);
    });

    await part("who used my machine", async () => {
      const { api, agent, l, ann, mia, boss } = await desk("mine");
      const max = await agent("Max");
      const chat = (await api(ann, "POST", "/chats", { agentId: max })).body.id;
      await api(ann, "POST", `/chats/${chat}/messages`, { text: "A PRIVATE QUESTION" });
      const run = await l.one();
      const rows = async (who: Person): Promise<any[]> => (await api(who, "GET", `/agents/${max}/runs`)).body.runs;
      const [hers] = await rows(mia);
      check("the machine's owner sees who started it and may stop it, not what it is about", [hers?.startedBy?.id, hers?.canStop, hers?.about, JSON.stringify(hers).includes("PRIVATE")], [ann.id, true, null, false]);
      check("others see no name on what they do not see", (await rows(boss))[0]?.startedBy ?? null, null);
      check("and she stops that one", [(await api(mia, "POST", `/runs/${run?.run}/cancel`, {})).status, l.tape.got.some((m: any) => m.type === "cancel" && m.run === run?.run)], [200, true]);
    });

    await part("agents, their doors and autopilots", async () => {
      const { api, agent, task, say, l, boss, ann, mia, mac, people } = await desk("doors", { bob: "admin" });
      const bob = people["bob"]!;
      const plain = (await api(mia, "POST", "/agents", { name: "Plain", machineId: mac.id, harness: "claude", cwd: "/tmp/x" })).body;
      check("an agent made without a word of access is its maker's alone", plain.access?.mode, "private");
      const max = await agent("Max");
      const ap = (await api(ann, "POST", "/autopilots", { title: "Nightly", prompt: "look", mode: "run_only", assignee: { type: "agent", id: max } })).body.id;
      await api(ann, "POST", `/autopilots/${ap}/triggers`, { kind: "schedule", cron: "* * * * *", timezone: "UTC" });
      await later(61_000);
      const run = await l.one();
      await l.fail(run, "daemon_shutdown");
      const next = await l.one();
      check("an occasion cut off by a restart is tried again", [next?.fire?.id === run?.fire?.id, next !== undefined], [true, true]);
      check("and told of it", /cut off/.test(next?.prompt ?? ""), true);
      if (next !== undefined) await l.finish(next);
      check("and ends well, once", (await api(ann, "GET", `/autopilots/${ap}/firings`)).body.firings?.filter((f: any) => f.status === "failed").length ?? 0, 0);
      await api(boss, "DELETE", `/members/${ann.id}`);
      const state = async (): Promise<any> => (await api(bob, "GET", `/autopilots/${ap}`)).body.autopilot;
      check("its maker gone, it is paused", (await state()).status, "paused");
      await api(bob, "PATCH", `/autopilots/${ap}`, { status: "active" });
      await later(61_000);
      const taken = await l.one();
      check("whoever resumes it, it works in their name", [(await state()).status, taken !== undefined], ["active", true]);
      if (taken !== undefined) await l.finish(taken);
      await api(mia, "PATCH", `/agents/${max}`, { access: PRIVATE });
      for (let i = 0; i < 4; i++) await later(61_000);
      const dead = await state();
      check("one that can start nobody says so and stops", [dead.status, dead.pauseReason], ["paused", "invocation_not_allowed"]);
      void [task, say];
    });
    await part(null, async () => {
      const { api, agent, l, mia, ann, mac, task } = await desk("removed");
      const max = await agent("Max");
      await l.drain();
      await w.call(mia, "DELETE", `/machines/${mac.id}`);
      const seen = (await api(ann, "GET", "/agents")).body.agents.find((one: any) => one.id === max);
      check("an agent whose machine is gone is not offered, and why is said", [seen?.may.start, seen?.whyNot], [false, "machine_removed"]);
      const t = await task(ann, { agentId: max });
      check("given work all the same, the task says the same reason", (await api(ann, "GET", `/tasks/${t.id}/comments`)).body.comments.map((c: any) => c.system?.reason), ["agent_runtime_required"]);
    });

    await part("try again", async () => {
      const { api, agent, task, l, ann } = await desk("again");
      const max = await agent("Max");
      const t = await task(ann, { agentId: max });
      await l.drain();
      const made = await api(ann, "POST", `/tasks/${t.id}/wakeups`, { instruction: "CHECK THE DEPLOY LOG", agentId: max, inSeconds: 60 });
      check("a wake-up is made", made.status, 201);
      await later(62_000);
      const woken = await l.one();
      await l.fail(woken, "agent_error");
      const retried = await api(ann, "POST", `/runs/${woken.run}/retry`, {});
      check("Try again keeps what it was to do", [retried.status < 300, (await l.one())?.prompt.includes("CHECK THE DEPLOY LOG")], [true, true]);
    });
  } finally {
    await w.close();
  }
}
