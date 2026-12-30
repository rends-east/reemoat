import { Tape, check, sleep, until, world, type Person, type World } from "./teamcheck.world.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** An agent started on its task again: at a time, when something happens, when something has become so. */
export async function wakes(_: World): Promise<void> {
  let ahead = 0;
  const w = await world({ now: () => Date.now() + ahead, tickMs: 50 });
  try {
    await rules(w, () => Date.now() + ahead, (ms) => (ahead += ms));
  } finally {
    await w.close();
  }
}

async function rules(w: World, now: () => number, go: (ms: number) => void): Promise<void> {
  const [ann, bob, cat] = ["ann-w", "bob-w", "cat-w"].map((name) => w.person(name)) as [Person, Person, Person];
  const mac = w.machine(ann, "mac");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true });
  await tape.wait((message) => message.type === "welcome");
  const { w: ws, agent: ada } = await w.desk(ann, mac);
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: { status: number; body: any }): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];
  for (const who of [bob, cat]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const ben = (await api(ann, "POST", "/agents", { name: "Ben", machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp/x", maxRuns: 9 })).body.id as string;
  await api(ann, "PATCH", `/agents/${ada}`, { maxRuns: 9 });
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => {
    const id = `w${++asked}`;
    tape.send({ ...message, id });
    return tape.wait((answer) => answer.id === id);
  };
  const claim = async (): Promise<any[]> => (await ask({ type: "claim", max: 9 })).runs;
  const start = (run: any): Promise<any> => ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` });
  const finish = (run: any, outcome = "succeeded", text = "", failure: string | null = null): Promise<any> =>
    ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome, text, error: failure === null ? null : { code: failure, message: "no luck" }, handover: null });
  /** What wakes within a while, taken by the machine. */
  const woken = async (ms = 2_000): Promise<any[]> => (await until(async () => { const runs = await claim(); return runs.length > 0 ? runs : null; }, ms)) ?? [];
  const still = async (): Promise<any[]> => { await sleep(250); return claim(); };
  const through = async (run: any, text = ""): Promise<void> => { await start(run); await finish(run, "succeeded", text); };
  const task = async (title: string, more: Record<string, unknown> = {}, who: Person = ann): Promise<string> => (await api(who, "POST", "/tasks", { title, ...more })).body.id;
  const set = (who: Person, id: string, body: Record<string, unknown>): Promise<any> => api(who, "POST", `/tasks/${id}/wakeups`, { instruction: "look again", agentId: ada, ...body });
  const list = async (id: string, who: Person = ann): Promise<any[]> => (await api(who, "GET", `/tasks/${id}/wakeups`)).body.wakeups;
  const rule = async (id: string, k: string): Promise<any> => (await list(id)).find((one) => one.id === k);
  const comments = async (id: string): Promise<any[]> => (await api(ann, "GET", `/tasks/${id}/comments`)).body.comments;
  const as = (run: any): Person => ({ id: "", key: run.token });

  // Who may, and what is no rule.
  const one = await task("One");
  const shown = (await api(ann, "POST", "/projects", { name: "shown" })).body.id as string;
  await api(ann, "PATCH", `/members/${cat.id}`, { role: "guest", projects: [shown] });
  check("a guest has none", [code(await api(cat, "GET", `/tasks/${one}/wakeups`)), code(await set(cat, one, { inSeconds: 60 }))], [[403, "forbidden"], [403, "forbidden"]]);
  const wrong = [{}, { inSeconds: 59 }, { inSeconds: 400 * 86_400 }, { everySeconds: 10 }, { inSeconds: 60, everySeconds: 60 }, { instruction: "", inSeconds: 60 }, { instruction: "é".repeat(6_001), inSeconds: 60 }, { cron: "nope" }, { cron: "0 0 30 2 *" }, { events: [] }, { events: ["moon.full"] }, { everySeconds: 60, maxFires: 0 }, { condition: { field: "status", equals: "sideways" } }, { events: ["run.failed"], filter: { runId: "r_1", agentId: ada } }, { agentId: undefined, inSeconds: 60 }];
  check("what makes no sense is refused", (await Promise.all(wrong.map((each) => set(ann, one, each)))).map((each) => each.status), Array(wrong.length).fill(400));
  const closed = (await api(bob, "POST", "/projects", { name: "closed", access: "private" })).body.id as string;
  const secret = await task("HIDDENTASK", { projectId: closed }, bob);
  check("one cannot watch what one does not see", [(await set(ann, one, { condition: { task: secret, is: "done" } })).status, (await api(ann, "GET", `/tasks/${secret}/wakeups`)).status], [404, 404]);

  // Looked, and nothing to say.
  const calm = await task("Calm");
  const checked = (await set(ann, calm, { everySeconds: 3_600 })).body;
  await api(ann, "POST", `/wakeups/${checked.id}/trigger`);
  const [look] = await woken();
  await start(look);
  const seen = await api(as(look), "POST", `/wakeups/${checked.id}/checkin`, { note: "nothing new" });
  await finish(look, "succeeded", "SILENTWORD");
  check("it says it looked, and nothing more is said", [seen.status, (await comments(calm)).length, (await api(ann, "GET", `/wakeups/${checked.id}/runs`)).body.runs?.[0]?.note], [204, 0, "nothing new"]);
  check("only from its own run, while that is on", [(await api(as(look), "POST", `/wakeups/${checked.id}/checkin`, { note: "x" })).status, (await api(ann, "POST", `/wakeups/${checked.id}/checkin`, { note: "x" })).status], [401, 403]);
  await api(ann, "DELETE", `/wakeups/${checked.id}`);

  // At a time.
  const soon = (await set(ann, one, { inSeconds: 60 })).body;
  check("it says when, whose, and what", [soon.kind, soon.enabled, soon.createdBy, soon.agentId, soon.nextAt > now() + 55_000, soon.may], ["at", true, ann.id, ada, true, { change: true }]);
  check("not before", (await still()).length, 0);
  go(61_000);
  const [first, ...more] = await woken();
  check("then its agent wakes on the task, once, told what for", [first?.task?.id, first?.agent.id, more.length, first?.prompt.includes("look again")], [one, ada, 0, true]);
  await through(first, "I looked");
  check("its answer is on the task", (await comments(one)).filter((each) => each.text?.startsWith("I looked")).length, 1);
  check("spent, it is over", [(await rule(one, soon.id)).enabled, (await rule(one, soon.id)).fires, (await still()).length], [false, 1, 0]);
  const past = (await set(ann, one, { at: now() - HOUR })).body;
  const [now1] = await woken();
  check("one already past wakes at once", now1?.task?.id, one);
  await through(now1);
  check("it is in the task's history", JSON.stringify((await api(ann, "GET", `/tasks/${one}/timeline`)).body).includes("wakeup_created"), true);
  check("spent again it is not switched on without being set again", (await api(ann, "POST", `/wakeups/${past.id}/enable`, { revision: (await rule(one, past.id)).revision })).status, 400);

  // Over and over.
  const often = (await set(ann, one, { everySeconds: 600, maxFires: 2 })).body;
  go(601_000);
  const [beat] = await woken();
  await through(beat);
  go(35 * MINUTE);
  const beats = await woken();
  check("missed ones are made up by one", [beats.length, (await still()).length], [1, 0]);
  await through(beats[0]);
  const spent = await rule(one, often.id);
  check("at its number of times it stops", [spent.fires, spent.enabled, spent.pausedReason], [2, false, "max_fires"]);
  go(HOUR);
  check("and stays so", (await still()).length, 0);

  // When something happens.
  const two = await task("Two", { agentId: ben });
  const [bens] = await woken();
  await start(bens);
  const heard = (await set(ann, two, { events: ["comment.created"], repeat: true })).body;
  await api(ann, "POST", `/tasks/${two}/comments`, { text: "SAIDWORD one" });
  await api(ann, "POST", `/tasks/${two}/comments`, { text: "SAIDWORD two" });
  const ear = (await woken()).filter((each) => each.agent.id === ada);
  check("a comment wakes it, with no word of what was said", [ear.length, ear[0]?.prompt.includes("SAIDWORD")], [1, false]);
  await start(ear[0]);
  const said = await api(as(ear[0]), "POST", `/tasks/${two}/comments`, { text: "noted" });
  await finish(ear[0]);
  const echo = await still();
  check("its own words do not", [said.status, echo.filter((each) => each.agent.id === ada && each.prompt.includes("look again")).length <= 1], [201, true]);
  for (const each of echo) await through(each);
  check("nor after that", (await still()).length, 0);
  await api(ann, "POST", `/wakeups/${heard.id}/disable`, {});
  await api(ann, "POST", `/tasks/${two}/comments`, { text: "nobody hears" });
  check("turned off it is deaf", (await still()).filter((each) => each.agent.id === ada).length, 0);
  const back = await api(ann, "POST", `/wakeups/${heard.id}/restore`, {});
  check("the one who turned it off takes that back", [back.status, back.body.enabled, back.body.fires], [200, true, (await rule(two, heard.id)).fires]);
  await api(ann, "DELETE", `/wakeups/${heard.id}`);
  const failing = (await set(ann, two, { events: ["run.failed", "run.succeeded"], filter: { runId: bens.run } })).body;
  await finish(bens, "succeeded", "done");
  const after = (await woken()).filter((each) => each.agent.id === ada);
  check("the end of a named run wakes it, once", [after.length, (await rule(two, failing.id)).enabled], [1, false]);
  await through(after[0]);
  check("one already over at once", [(await set(ann, two, { events: ["run.succeeded"], filter: { runId: bens.run } })).status, (await woken()).length], [201, 1]);
  await until(async () => (await claim()).length === 0);

  // When something has become so.
  const parent = await task("Parent");
  const child = await task("Child", { parentId: parent });
  const kids = (await set(ann, parent, { condition: { children: "done" } })).body;
  check("not yet so", (await still()).length, 0);
  await api(ann, "PATCH", `/tasks/${child}`, { status: "done" });
  const grown = await woken();
  check("its parts done, it wakes", [grown.map((each) => each.task.id), (await rule(parent, kids.id)).enabled], [[parent], false]);
  await through(grown[0]);
  const waits = await task("Waits");
  await set(ann, waits, { condition: { task: child, is: "done" } });
  const so = await woken();
  check("what is so already wakes at once", so.map((each) => each.task.id), [waits]);
  await through(so[0]);
  const flips = (await set(ann, waits, { condition: { field: "status", equals: "in_review" }, repeat: true })).body;
  await api(ann, "PATCH", `/tasks/${waits}`, { status: "in_review" });
  const [flip] = await woken();
  await through(flip);
  check("so still, it does not wake again", (await still()).length, 0);
  await api(ann, "PATCH", `/tasks/${waits}`, { status: "in_progress" });
  await sleep(200);
  await api(ann, "PATCH", `/tasks/${waits}`, { status: "in_review" });
  const flop = (await woken()).filter((each) => each.prompt.includes("look again"));
  check("no longer and then again, it does", [flop.length, (await rule(waits, flips.id)).fires >= 1], [1, true]);
  await through(flop[0]);
  await api(ann, "DELETE", `/wakeups/${flips.id}`);

  // Not in time.
  const quiet = (await set(ann, waits, { events: ["file.added"], deadline: { seconds: 60 } })).body;
  const loud = (await set(ann, waits, { events: ["file.added"], deadline: { seconds: 60 }, onDeadline: "wake" })).body;
  go(61_000);
  const over = await woken();
  check("out of time, one says so and one is silent", [over.length, over[0]?.prompt.includes("look again"), (await rule(waits, quiet.id)).enabled, (await rule(waits, quiet.id)).expiredAt !== null, (await rule(waits, loud.id)).enabled], [1, true, false, true, false]);
  for (const each of over) await through(each);

  // By hand, by its text, by another.
  const kept = (await set(ann, waits, { everySeconds: 3_600, instruction: "FIRSTWORDS" })).body;
  check("another member may not touch it", [code(await api(bob, "POST", `/wakeups/${kept.id}/trigger`)), code(await api(bob, "POST", `/wakeups/${kept.id}/disable`, {})), code(await api(bob, "DELETE", `/wakeups/${kept.id}`)), (await list(waits, bob)).find((each) => each.id === kept.id)?.may], [[403, "forbidden"], [403, "forbidden"], [403, "forbidden"], { change: false }]);
  check("its words are changed over the ones one saw", [(await api(ann, "PATCH", `/wakeups/${kept.id}/instruction`, { revision: kept.revision, previous: "FIRSTWORDS", instruction: "NEWWORDS" })).status, code(await api(ann, "PATCH", `/wakeups/${kept.id}/instruction`, { revision: kept.revision, previous: "FIRSTWORDS", instruction: "x" }))], [204, [409, "revision_conflict"]]);
  check("woken by hand", (await api(ann, "POST", `/wakeups/${kept.id}/trigger`)).status, 204);
  const [hand] = await woken();
  check("it wakes now, with the new words, and keeps its time", [hand?.prompt.includes("NEWWORDS"), (await rule(waits, kept.id)).nextAt === kept.nextAt, (await rule(waits, kept.id)).enabled], [true, true, true]);
  await start(hand);

  // Set by the agent itself.
  const own = await api(as(hand), "POST", `/tasks/${waits}/wakeups`, { instruction: "again", inSeconds: 60 });
  check("an agent wakes itself, in its person's name", [own.status, own.body.agentId, own.body.createdBy, own.body.byRun], [201, ada, ann.id, hand.run]);
  await finish(hand);
  await api(ann, "DELETE", `/wakeups/${kept.id}`);
  await api(ann, "DELETE", `/wakeups/${own.body.id}`);

  // Two rules that wake each other.
  const loop = await task("Loop");
  const ping = (await set(ann, loop, { agentId: ada, events: ["comment.created"], repeat: true, instruction: "PING" })).body;
  const pong = (await set(ann, loop, { agentId: ben, events: ["comment.created"], repeat: true, instruction: "PONG" })).body;
  await api(ann, "POST", `/tasks/${loop}/comments`, { text: "begin" });
  let turns = 0;
  for (; turns < 40; turns += 1) {
    const runs = await woken(600);
    if (runs.length === 0) break;
    for (const run of runs) {
      await start(run);
      await api(as(run), "POST", `/tasks/${loop}/comments`, { text: `turn ${turns}` });
      await finish(run);
    }
  }
  const [ends, ende] = [await rule(loop, ping.id), await rule(loop, pong.id)];
  check("two that wake each other are stopped", [turns < 12, [ends.pausedReason, ende.pausedReason].some((why) => ["loop", "chain_limit", "rate"].includes(why))], [true, true]);

  // Too often.
  const rush = await task("Rush");
  const busy = (await set(ann, rush, { events: ["task.changed"], repeat: true, maxFires: 100 })).body;
  let rushes = 0;
  for (let i = 0; i < 16; i += 1) {
    await api(ann, "PATCH", `/tasks/${rush}`, { title: `Rush ${i}` });
    const runs = await woken(600);
    if (runs.length === 0) break;
    rushes += 1;
    for (const run of runs) await through(run);
  }
  check("twelve in an hour and no more", [rushes, (await rule(rush, busy.id)).pausedReason], [12, "rate"]);

  // Closed, and rights that went.
  const shut = await task("Shut");
  const lies = (await set(ann, shut, { inSeconds: 60 })).body;
  await api(ann, "PATCH", `/tasks/${shut}`, { status: "done" });
  check("a closed task wakes nobody", [(await rule(shut, lies.id)).disabledReason, code(await set(ann, shut, { inSeconds: 60 }))], ["task_closed", [400, "task_closed"]]);
  await api(ann, "PATCH", `/tasks/${shut}`, { status: "todo" });
  go(2 * MINUTE);
  check("opened again it stays quiet", (await still()).length, 0);
  const his = await task("His", {}, bob);
  const bobs = (await set(bob, his, { inSeconds: 60 })).body;
  await api(ann, "DELETE", `/members/${bob.id}`);
  go(2 * MINUTE);
  check("the one who set it gone, it is over", [(await still()).length, (await rule(his, bobs.id)).enabled, (await rule(his, bobs.id)).disabledReason], [0, false, "no_access"]);
  const gone = await task("Gone");
  await set(ann, gone, { inSeconds: 60 });
  await api(ann, "DELETE", `/tasks/${gone}`);
  go(2 * MINUTE);
  check("a task deleted takes its rules along", (await still()).length, 0);

  // Over all tasks, and a restart.
  const all = (await api(ann, "GET", "/wakeups?state=active&limit=100")).body;
  check("the list over all tasks", [all.total === all.wakeups.length, all.wakeups.every((each: any) => each.enabled), JSON.stringify(all).includes("HIDDEN"), (await api(ann, "GET", "/wakeups?q=PING&state=all")).body.wakeups.map((each: any) => each.id)], [true, true, false, [ping.id]]);
  const asleep = await task("Asleep");
  await set(ann, asleep, { inSeconds: 60 });
  tape.close();
  await until(() => tape.closed);
  go(3 * HOUR);
  await w.restartTeam();
  await sleep(300);
  await w.restartTeam();
  const runs = (await api(ann, "GET", `/tasks/${asleep}`)).body.runs;
  check("due while the server was down, it wakes once", runs.map((each: any) => each.status), ["queued"]);
}
