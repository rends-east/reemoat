import { createHmac, randomBytes } from "node:crypto";
import pg from "pg";
import { parse } from "../src/cron.js";
import { startTeam } from "../src/index.js";
import { FILES, Tape, check, sleep, until, world, type Person, type World } from "./teamcheck.world.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The next `n` times of a schedule, as UTC. */
function times(cron: string, from: string, zone: string, n: number): (string | null)[] {
  const found: (string | null)[] = [];
  let at: number | null = Date.parse(from);
  for (let i = 0; i < n && at !== null; i += 1) {
    at = parse(cron).next(at, zone);
    found.push(at === null ? null : new Date(at).toISOString().slice(0, 16));
  }
  return found;
}

const refused = (cron: string): string => {
  try {
    parse(cron);
    return "read";
  } catch (error) {
    return (error as { code?: string }).code ?? "threw";
  }
};

function schedules(): void {
  const berlin = "Europe/Berlin";
  check("a named time that is skipped happens as the clocks change, one that repeats happens once", [times("30 2 * * *", "2026-03-28T12:00Z", berlin, 2), times("30 2 * * *", "2026-10-24T12:00Z", berlin, 2)], [["2026-03-29T01:00", "2026-03-30T00:30"], ["2026-10-25T00:30", "2026-10-26T01:30"]]);
  check("every hour follows real time", [times("30 * * * *", "2026-03-29T00:00Z", berlin, 2), times("30 * * * *", "2026-10-24T23:45Z", berlin, 3)], [["2026-03-29T00:30", "2026-03-29T01:30"], ["2026-10-25T00:30", "2026-10-25T01:30", "2026-10-25T02:30"]]);
  check("a step in a skipped hour is not made up, in a repeated one comes twice", [times("*/30 2 * * *", "2026-03-28T12:00Z", berlin, 1), times("*/30 2 * * *", "2026-10-24T12:00Z", berlin, 5)], [["2026-03-30T00:00"], ["2026-10-25T00:00", "2026-10-25T00:30", "2026-10-25T01:00", "2026-10-25T01:30", "2026-10-26T01:00"]]);
  check("clocks that change by half an hour", times("15 2 * * *", "2026-10-03T00:00Z", "Australia/Lord_Howe", 2), ["2026-10-03T15:30", "2026-10-04T15:15"]);
  check("a day of the month and a weekday: either", times("0 0 13 * 5", "2026-12-05T00:00Z", "UTC", 3), ["2026-12-11T00:00", "2026-12-13T00:00", "2026-12-18T00:00"]);
  check("names, ranges, lists, steps, both Sundays", [times("0 9 * jan mon-fri", "2026-12-26T00:00Z", "UTC", 2), times("0 0 * * 7", "2026-12-26T00:00Z", "UTC", 1), times("0 0 * * 0", "2026-12-26T00:00Z", "UTC", 1), times("5-15/5,40 3 1 */6 *", "2026-12-26T00:00Z", "UTC", 5)], [
    ["2027-01-01T09:00", "2027-01-04T09:00"],
    ["2026-12-27T00:00"],
    ["2026-12-27T00:00"],
    ["2027-01-01T03:05", "2027-01-01T03:10", "2027-01-01T03:15", "2027-01-01T03:40", "2027-07-01T03:05"],
  ]);
  check("the 29th of February waits for its year, the 30th never comes", [times("0 0 29 2 *", "2026-12-26T00:00Z", "UTC", 1), times("0 0 30 2 *", "2026-12-26T00:00Z", "UTC", 1)], [["2028-02-29T00:00"], [null]]);
  check("a zone written before the schedule wins", times("TZ=Asia/Tbilisi 0 9 * * *", "2026-12-26T00:00Z", berlin, 1), ["2026-12-26T05:00"]);
  check("after its own minute comes the next one", times("0 9 * * *", "2026-12-26T09:00Z", "UTC", 1), ["2026-12-27T09:00"]);
  check("what is no schedule is refused", ["@daily", "60 * * * *", "* 24 * * *", "* * 0 * *", "* * * 13 *", "* * * * 8", "* * * *", "* * * * * *", "0 0 L * *", "0 0 * * 1#2", "9-5 * * * *", "*/0 * * * *", "1,,2 * * * *", "", "-1 * * * *"].map(refused), Array(15).fill("invalid_cron"));
  check("nor what names no place", refused("TZ=Mars/Base 0 0 * * *"), "invalid_timezone");
  const began = performance.now();
  for (let i = 0; i < 20; i += 1) parse("59 23 30 2 *").next(Date.now() + i, berlin);
  for (let i = 0; i < 2_000; i += 1) parse("* * * * *").next(Date.now() + i * MINUTE, berlin);
  check("and it is quick", performance.now() - began < 1_500, true);
}

/** Work that starts by itself: schedules, autopilots, and the address others knock at. */
export async function auto(_: World): Promise<void> {
  schedules();
  let ahead = 0;
  const w = await world({ now: () => Date.now() + ahead, tickMs: 50 }, randomBytes(32).toString("base64"));
  try {
    await autopilots(w, { now: () => Date.now() + ahead, go: (ms) => (ahead += ms), to: (at) => (ahead = at - Date.now()) });
  } finally {
    await w.close();
  }
}

interface Hands {
  now(): number;
  go(ms: number): void;
  to(at: number): void;
}

async function autopilots(w: World, clock: Hands): Promise<void> {
  const [ann, bob, cat, dan, eve] = ["ann", "bob", "cat", "dan", "eve"].map((name) => w.person(`${name}-au`)) as [Person, Person, Person, Person, Person];
  const mac = w.machine(ann, "mac");
  const hello = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  hello.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [] });
  await hello.wait((message) => message.type === "welcome");
  hello.close();
  await until(() => hello.closed);
  const { w: ws, agent: ada } = await w.desk(ann, mac);
  const at = `/workspaces/${ws}`;
  const api = (who: Person | { id: string; key: string }, method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<any> => w.call(who, method, `${at}${path}`, body, headers);
  const code = (answer: { status: number; body: any }): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];
  for (const who of [bob, cat, dan, eve]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  await api(ann, "PATCH", `/agents/${ada}`, { maxRuns: 9 });
  const open = (await api(ann, "POST", "/projects", { name: "open" })).body.id as string;
  await api(ann, "PATCH", `/members/${cat.id}`, { role: "guest", projects: [open] });
  const closed = (await api(bob, "POST", "/projects", { name: "closed", access: "private" })).body.id as string;
  const bobsMac = w.machine(bob, "other");
  const bobsLink = await Tape.open(`${w.url}/team/v1/machine/link`, bobsMac.key);
  bobsLink.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [] });
  await bobsLink.wait((message) => message.type === "welcome");
  bobsLink.close();
  const bobs = (await api(bob, "POST", "/agents", { name: "Bobs", machineId: bobsMac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp/x" })).body.id as string;

  const dial = async (automations = true): Promise<Tape> => {
    const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
    tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, ...(automations && { automations: true }) });
    await tape.wait((message) => message.type === "welcome");
    return tape;
  };
  let tape = await dial();
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => {
    const id = `a${++asked}`;
    tape.send({ ...message, id });
    return tape.wait((answer) => answer.id === id);
  };
  const claim = async (): Promise<any[]> => (await ask({ type: "claim", max: 9 })).runs;
  const start = (run: any): Promise<any> => ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` });
  const finish = (run: any, outcome: string, text: string, failure: string | null = null): Promise<any> =>
    ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome, text, error: failure === null ? null : { code: failure, message: "no luck" }, handover: null });
  /** Whatever waits is called off, so that nothing holds the agent. */
  const clear = async (): Promise<void> => {
    for (let runs = await claim(); runs.length > 0; runs = await claim()) for (const run of runs) await finish(run, "cancelled", "");
  };
  const redial = async (automations = true): Promise<void> => {
    tape.close();
    await until(() => tape.closed);
    tape = await dial(automations);
  };

  const make = async (who: Person, body: Record<string, unknown> = {}): Promise<any> => {
    const made = await api(who, "POST", "/autopilots", { title: "Sweep", prompt: "sweep the yard", mode: "run_only", assignee: { type: "agent", id: ada }, ...body });
    return made.status === 201 ? (made.body.autopilot ?? made.body) : made;
  };
  const press = (who: any, id: string, key?: string): Promise<any> => api(who, "POST", `/autopilots/${id}/run`, {}, key === undefined ? {} : { "idempotency-key": key });
  const firings = async (id: string, who: Person = ann): Promise<any[]> => (await api(who, "GET", `/autopilots/${id}/firings?limit=100`)).body.firings;
  const read = async (id: string, who: Person = ann): Promise<any> => (await api(who, "GET", `/autopilots/${id}`)).body;

  // Who may.
  const daily = await make(bob);
  check("a member makes one, and it works at once", [daily.status, daily.createdBy, daily.may, daily.pauseReason], ["active", bob.id, { change: true, collaborate: true }, null]);
  const shut = await Promise.all([api(cat, "GET", "/autopilots"), api(cat, "GET", `/autopilots/${daily.id}`), api(cat, "GET", "/autopilots/ap_none"), press(cat, daily.id), api(cat, "GET", "/autopilots/cron-preview?cron=*"), api(cat, "GET", "/wakeups")]);
  check("a guest has none, and cannot tell which there are", shut.map(code), Array(6).fill([403, "forbidden"]));

  // Made with its trigger in one press, and several at once.
  {
    const [kept, before] = [await api(bob, "POST", "/autopilots", { title: "Both", prompt: "p", mode: "run_only", assignee: { type: "agent", id: ada }, trigger: { kind: "schedule", cron: "0 10 * * 1-5", timezone: "UTC" } }), (await api(ann, "GET", "/autopilots")).body.autopilots.length];
    check("one press makes it with its schedule", [kept.status, kept.body.trigger?.kind, kept.body.trigger?.cron, typeof kept.body.trigger?.nextRunAt, typeof kept.body.createdAt, (await read(kept.body.id)).triggers.length], [201, "schedule", "0 10 * * 1-5", "number", "number", 1]);
    check("a schedule nobody can read makes nothing", [code(await api(bob, "POST", "/autopilots", { title: "None", prompt: "p", mode: "run_only", assignee: { type: "agent", id: ada }, trigger: { kind: "schedule", cron: "61 * * * *" } })), (await api(ann, "GET", "/autopilots")).body.autopilots.length], [[400, "invalid_cron"], before]);
    const knocked = await api(bob, "POST", "/autopilots", { title: "Knock", prompt: "p", mode: "run_only", assignee: { type: "agent", id: ada }, trigger: { kind: "webhook" } });
    check("with a webhook its address is told", [knocked.status, typeof knocked.body.trigger?.path === "string" && knocked.body.trigger.path.length > 10], [201, true]);
    const mine = await make(ann, { title: "Mine" });
    const many = (who: Person, action: string, ids: string[]): Promise<any> => api(who, "POST", "/autopilots/batch", { ids, action });
    const paused = await many(bob, "pause", [kept.body.id, mine.id, "ap_none"]);
    check("each is judged by itself", [paused.status, paused.body.done, paused.body.refused.map((one: any) => [one.id, one.code]), (await read(kept.body.id)).autopilot.status, (await read(mine.id)).autopilot.status], [200, [kept.body.id], [[mine.id, "autopilot_forbidden"], ["ap_none", "not_found"]], "paused", "active"]);
    check("staff may all", [(await many(ann, "resume", [kept.body.id, mine.id])).body.done.length, (await many(ann, "archive", [kept.body.id, mine.id, knocked.body.id])).body.done.length, (await many(ann, "resume", [mine.id])).body.refused.map((one: any) => one.code)], [2, 3, ["autopilot_archived"]]);
    check("nothing, too many, an unknown act and a guest are refused", [(await many(ann, "pause", [])).status, (await many(ann, "pause", Array.from({ length: 101 }, (_, i) => `ap_${i}`))).status, (await many(ann, "burn", [mine.id])).status, (await many(cat, "pause", [mine.id])).status], [400, 400, 400, 403]);
  }
  check("another member reads it and changes nothing", [(await read(daily.id, dan)).autopilot?.may, code(await api(dan, "PATCH", `/autopilots/${daily.id}`, { title: "x" })), code(await press(dan, daily.id)), code(await api(dan, "DELETE", `/autopilots/${daily.id}`))], [{ change: false, collaborate: false }, [403, "autopilot_forbidden"], [403, "autopilot_trigger_forbidden"], [403, "autopilot_forbidden"]]);
  check("a helper is let in, not a guest, and lets nobody in", [(await api(bob, "POST", `/autopilots/${daily.id}/collaborators`, { userId: dan.id })).status, (await api(bob, "POST", `/autopilots/${daily.id}/collaborators`, { userId: dan.id })).status, (await api(bob, "POST", `/autopilots/${daily.id}/collaborators`, { userId: cat.id })).status, (await api(dan, "PATCH", `/autopilots/${daily.id}`, { title: "Swept" })).status, code(await api(dan, "POST", `/autopilots/${daily.id}/collaborators`, { userId: eve.id }))], [204, 204, 400, 200, [403, "autopilot_forbidden"]]);
  const refusedThere = await make(bob, { title: "x", projectId: closed });
  check("none is made where its agent may not work", code(refusedThere), [403, "invocation_not_allowed"]);
  const hidden = await make(bob, { title: "HIDDENPILOT", projectId: closed, assignee: { type: "agent", id: bobs } });
  check("one in a hidden project is not there", [hidden.id !== undefined, (await api(ann, "GET", `/autopilots/${hidden.id}`)).status, JSON.stringify((await api(ann, "GET", "/autopilots")).body).includes("HIDDEN")], [true, 404, false]);
  const wrong = [{ title: "" }, { mode: "sometimes" }, { prompt: "" }, { assignee: { type: "agent", id: "a_none" } }, { subscribers: ["u_none"] }, { mode: "create_task", taskTitle: "x {{name}}" }, { quiet: { start: "9:00", end: "10:00", timezone: "UTC" } }, { quiet: { start: "10:00", end: "10:00", timezone: "UTC" } }, { quiet: { start: "10:00", end: "11:00" } }];
  check("what makes no sense is refused", (await Promise.all(wrong.map((one) => make(ann, one)))).map((one) => one.status), Array(wrong.length).fill(400));
  check("a change over an older one is refused", code(await api(bob, "PATCH", `/autopilots/${daily.id}`, { title: "x", revision: 1 })), [409, "autopilot_update_conflict"]);

  // By hand, without a task.
  const pressed = await press(bob, daily.id, "k1");
  const again = await press(bob, daily.id, "k1");
  check("pressed twice under one key, it fires once", [pressed.status, pressed.body.source, again.body.id === pressed.body.id, (await firings(daily.id)).length], [200, "manual", true, 1]);
  const [work] = await claim();
  check("the machine gets it with no task", [work?.task ?? null, work?.fire?.id, work?.prompt.includes("sweep the yard"), work?.agent.id], [null, pressed.body.id, true, ada]);
  await start(work);
  check("and it is under way", (await firings(daily.id))[0].status, "running");
  const self = { id: "", key: work.token as string };
  check("who sees the autopilot sees the run", [(await api(dan, "GET", `/runs/${work.run}`)).status, (await api(cat, "GET", `/runs/${work.run}`)).status], [200, 404]);
  await finish(work, "succeeded", "swept ghp_a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6");
  const done = (await firings(daily.id))[0];
  check("its end is the firing's, the words kept and keys masked", [done.status, done.result.startsWith("swept"), done.result.includes("a1b2c3d4e5f6"), done.finishedAt !== null], ["completed", true, false, true]);
  check("no task was made", (await api(ann, "GET", "/tasks")).body.tasks.length, 0);
  await press(bob, daily.id);
  const [bad] = await claim();
  await start(bad);
  await finish(bad, "failed", "", "agent_error");
  check("a failure of the agent's own is not tried again", [(await firings(daily.id))[0].status, await claim()], ["failed", []]);
  check("nor by hand", (await api(bob, "POST", `/runs/${bad.run}/retry`, {})).status, 404);
  check("its token is worth nothing after", (await api(self, "GET", "/autopilots")).status, 401);
  check("a hand of its helper starts it as the helper", [(await press(dan, daily.id)).body.status !== "skipped", (await claim().then(async (runs) => { for (const run of runs) await finish(run, "cancelled", ""); return runs; })).length], [true, 1]);

  // With a task.
  const weekly = await make(bob, { title: "Weekly", mode: "create_task", taskTitle: "Report {{date}}", projectId: open, subscribers: [dan.id] });
  const first = (await press(bob, weekly.id)).body;
  const task = (await api(ann, "GET", `/tasks/${first.taskId}`)).body;
  const day = new Date(clock.now()).toISOString().slice(0, 10);
  check("a task is made, named, given and followed", [first.status, task.title, task.status, task.agentId, task.projectId, task.createdBy, task.description?.includes("sweep the yard")], ["task_created", `Report ${day}`, "todo", ada, open, bob.id, true]);
  const twin = (await press(bob, weekly.id)).body;
  check("the same again at once is passed over, and says of what", [twin.status, twin.code, (await api(ann, "GET", "/tasks")).body.tasks.length], ["skipped", "already_active", 1]);
  const [report] = (await claim()).filter((one) => one.task?.id === first.taskId);
  await start(report);
  await finish(report, "succeeded", "here it is");
  check("done with it is done", [(await firings(weekly.id)).find((one) => one.id === first.id)?.status, (await until(async () => (await api(bob, "GET", "/inbox")).body.rows.find((row: any) => row.taskId === first.taskId))) !== null], ["completed", true]);
  clock.go(2 * MINUTE);
  const second = (await press(bob, weekly.id)).body;
  await api(ann, "PATCH", `/tasks/${second.taskId}`, { status: "cancelled" });
  check("a task called off is a failure", (await firings(weekly.id)).find((one) => one.id === second.id)?.status, "failed");
  clock.go(2 * MINUTE);
  const third = (await press(bob, weekly.id)).body;
  await api(ann, "PATCH", `/tasks/${third.taskId}`, { status: "done" });
  check("one a person closed is done", (await firings(weekly.id)).find((one) => one.id === third.id)?.status, "completed");
  await clear();

  // Away and too old.
  await redial(false);
  check("a machine that cannot is not given it", [(await press(bob, daily.id)).body.code, await claim()], ["machine_outdated", []]);
  tape.close();
  await until(() => tape.closed);
  await sleep(100);
  check("nor one that is away", (await press(bob, daily.id)).body.code, "runtime_offline");
  clock.go(2 * MINUTE);
  const waits = (await press(bob, weekly.id)).body;
  check("a task waits for it", [waits.status, waits.taskId !== null], ["task_created", true]);
  tape = await dial();
  check("and is taken up when it is back", (await claim()).map((one) => one.task?.id), [waits.taskId]);
  await clear();

  // By the clock.
  const next = async (id: string): Promise<number | null> => (await read(id)).triggers[0].nextRunAt;
  const fired = (id: string, n: number): Promise<any[] | null> => until(async () => { const all = await firings(id); return all.length >= n ? all : null; }, 3_000);
  const clocked = await make(ann, { title: "Clocked" });
  const trigger = (await api(ann, "POST", `/autopilots/${clocked.id}/triggers`, { kind: "schedule", cron: "0 * * * *", timezone: "Asia/Tbilisi" })).body;
  const due = trigger.nextRunAt as number;
  check("it says when", [due % HOUR, due > clock.now(), due - clock.now() <= HOUR, trigger.path ?? null], [0, true, true, null]);
  clock.to(due - 5_000);
  await sleep(200);
  check("not before its time", (await firings(clocked.id)).length, 0);
  clock.to(due + 1_000);
  const one = await fired(clocked.id, 1);
  check("at its time, once", [one?.length, one?.[0].source, one?.[0].plannedAt, await next(clocked.id)], [1, "schedule", due, due + HOUR]);
  await sleep(250);
  check("and not again", (await firings(clocked.id)).length, 1);
  clock.to(due + HOUR - 1_000);
  await w.restartTeam();
  await redial();
  clock.to(due + HOUR + 500);
  await w.restartTeam();
  await redial();
  await fired(clocked.id, 2);
  await sleep(200);
  check("a restart over the hour does not double it", (await firings(clocked.id)).map((each) => each.plannedAt), [due + HOUR, due]);
  clock.to(due + 5 * HOUR + 10 * MINUTE);
  await until(async () => (await next(clocked.id)) === due + 6 * HOUR);
  await sleep(150);
  check("hours long gone are not made up", [(await firings(clocked.id)).length, await next(clocked.id)], [2, due + 6 * HOUR]);
  await api(ann, "PATCH", `/autopilots/${clocked.id}`, { status: "paused" });
  clock.to(due + 6 * HOUR + 1_000);
  await sleep(200);
  check("paused, it keeps still", (await firings(clocked.id)).length, 2);
  await api(ann, "PATCH", `/autopilots/${clocked.id}`, { status: "active" });
  check("resumed within five minutes, that one still comes", (await fired(clocked.id, 3))?.length, 3);
  await api(ann, "PATCH", `/autopilots/${clocked.id}/triggers/${trigger.id}`, { enabled: false });
  clock.to(due + 7 * HOUR + 1_000);
  await sleep(200);
  check("a trigger turned off is off", (await firings(clocked.id)).length, 3);
  await clear();
  const looks = [await api(ann, "GET", "/autopilots/cron-preview?cron=0%209%20*%20*%20*&timezone=Asia/Tbilisi"), await api(ann, "GET", "/autopilots/cron-preview?cron=nope&timezone=UTC"), await api(ann, "GET", "/autopilots/cron-preview?cron=0%209%20*%20*%20*&timezone=Mars/Base")];
  check("what is coming can be looked at first", [looks[0]!.body.times?.length, looks[0]!.body.times?.every((each: number) => new Date(each).getUTCHours() === 5), code(looks[1]!), code(looks[2]!)], [3, true, [400, "invalid_cron"], [400, "invalid_timezone"]]);

  // Quiet hours.
  const midnight = Math.floor(clock.now() / DAY + 1) * DAY;
  const quiet = await make(ann, { title: "Quiet", quiet: { start: "22:00", end: "07:00", timezone: "UTC" } });
  await api(ann, "POST", `/autopilots/${quiet.id}/triggers`, { kind: "schedule", cron: "30 23,2 * * *", timezone: "UTC" });
  clock.to(midnight - 30 * MINUTE + 1_000);
  await sleep(200);
  clock.to(midnight + 2.5 * HOUR + 1_000);
  await sleep(200);
  check("in the quiet hours nothing starts", (await firings(quiet.id)).length, 0);
  clock.to(midnight + 7 * HOUR + 1_000);
  await fired(quiet.id, 1);
  await sleep(200);
  check("at their end, one for all of them", (await firings(quiet.id)).length, 1);
  check("a hand is not kept waiting by them", (clock.to(midnight + 23 * HOUR), (await press(ann, quiet.id)).body.status !== "skipped"), true);
  await clear();

  // The address.
  const hooked = await make(ann, { title: "Hooked" });
  const hook = (await api(ann, "POST", `/autopilots/${hooked.id}/triggers`, { kind: "webhook", source: "github", filters: [{ event: "github.issues", action: "opened", conditions: [{ path: "issue.labels.*.name", op: "equals", values: ["bug"] }] }] })).body;
  const knock = (path: string, body: unknown, headers: Record<string, string> = {}): Promise<any> => w.call(null, "POST", path.replace("/team/v1", ""), body, headers);
  const opened = { action: "opened", issue: { title: "it <b>broke</b>", labels: [{ name: "ui" }, { name: "bug" }] } };
  const issue = { "x-github-event": "issues" };
  check("only who may change it reads its address", [/^\/team\/v1\/hooks\/whk_[\w-]{43}$/.test(hook.path), (await read(hooked.id, bob)).triggers[0].path ?? null], [true, null]);
  const took = await knock(hook.path, opened, { ...issue, "x-github-delivery": "d1" });
  const copy = await knock(hook.path, opened, { ...issue, "x-github-delivery": "d1" });
  check("a knock starts it, the same one twice only once", [took.status, took.body.status, copy.body.status, copy.body.fireId === took.body.fireId, (await firings(hooked.id)).length], [200, "accepted", "duplicate", true, 1]);
  const [called] = await claim();
  check("the agent is told what came, and that it is not to be trusted", [called?.fire?.id, called?.prompt.includes("it <b>broke</b>"), /untrusted/i.test(called?.prompt ?? "")], [took.body.fireId, true, true]);
  const passed = [await knock(hook.path, { ...opened, action: "closed" }, issue), await knock(hook.path, { ...opened, issue: { labels: [] } }, issue), await knock(hook.path, opened, { "x-github-event": "push" })];
  check("others are let go by, and it is noted why", passed.map((each) => [each.status, each.body.status, each.body.code]), [[200, "ignored", "event_filtered"], [200, "ignored", "payload_filtered"], [200, "ignored", "event_filtered"]]);
  const raw = (path: string, body: string, headers: Record<string, string> = {}): Promise<number> => fetch(`${w.url}${path}`, { method: "POST", body, headers }).then((answer) => answer.status);
  check("what is not a body is refused", [await raw(hook.path, "{"), await raw(hook.path, '"text"'), await raw(hook.path, JSON.stringify({ a: "x".repeat(257 * 1024) })), await raw("/team/v1/hooks/whk_nobody", "{}"), await raw(`${hook.path.slice(0, -1)}${hook.path.endsWith("A") ? "B" : "A"}`, "{}")], [400, 400, 413, 404, 404]);
  const secret = "0123456789abcdef-SECRETWORD";
  const kept = (await api(ann, "PUT", `/autopilots/${hooked.id}/triggers/${hook.id}/secret`, { secret })).body;
  const sign = (text: string, by = secret): string => `sha256=${createHmac("sha256", by).update(text).digest("hex")}`;
  const text = JSON.stringify(opened);
  check("with a secret set, only what is signed by it comes in", [
    [kept.signed, kept.secretLast4, JSON.stringify(kept).includes("SECRETWORD")],
    await raw(hook.path, text, { ...issue, "x-github-delivery": "d1" }),
    await raw(hook.path, text, issue),
    await raw(hook.path, text, { ...issue, "x-hub-signature-256": sign(text, "another-secret-000") }),
    await raw(hook.path, `${text} `, { ...issue, "x-hub-signature-256": sign(text) }),
    await raw(hook.path, text, { ...issue, "x-hub-signature-256": "sha256=zz" }),
    await raw(hook.path, text, { ...issue, "x-hub-signature-256": sign(text) }),
  ], [[true, "WORD", false], 401, 401, 401, 401, 401, 200]);
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  const row = (await db.query("SELECT secret, secret_last4 FROM triggers WHERE id = $1", [hook.id])).rows[0];
  await db.end();
  check("the secret is kept sealed", [row.secret.startsWith("s:"), row.secret.includes("SECRETWORD"), row.secret_last4], [true, false, "WORD"]);
  const list = (await api(bob, "GET", `/autopilots/${hooked.id}/deliveries`)).body;
  const rejected = list.deliveries.find((each: any) => each.status === "rejected");
  const accepted = list.deliveries.find((each: any) => each.id === took.body.deliveryId);
  check("each knock is on record, what was refused without its words", [list.total, rejected?.code, (await api(bob, "GET", `/autopilots/${hooked.id}/deliveries/${rejected.id}`)).body.body ?? null, accepted.body ?? null, (await api(bob, "GET", `/autopilots/${hooked.id}/deliveries/${accepted.id}`)).body.body?.issue?.title], [9, "invalid_signature", null, null, "it <b>broke</b>"]);
  const same = (await knock(hook.path, opened, { ...issue, "x-github-delivery": "d9", "x-hub-signature-256": sign(text) })).body;
  check("a signed body taken once is not taken again under another name", [same.deliveryId === took.body.deliveryId, same.fireId === took.body.fireId, (await api(bob, "GET", `/autopilots/${hooked.id}/deliveries`)).body.total], [true, true, 9]);
  const resend = await api(ann, "POST", `/autopilots/${hooked.id}/deliveries/${accepted.id}/replay`, {}, { "idempotency-key": "r1" });
  const twice = await api(ann, "POST", `/autopilots/${hooked.id}/deliveries/${accepted.id}/replay`, {}, { "idempotency-key": "r1" });
  check("one is sent again, once, and by who may", [resend.status, resend.body.replayOf, twice.body.id === resend.body.id, code(await api(bob, "POST", `/autopilots/${hooked.id}/deliveries/${accepted.id}/replay`, {})), (await api(ann, "POST", `/autopilots/${hooked.id}/deliveries/${rejected.id}/replay`, {})).status], [202, accepted.id, true, [403, "autopilot_forbidden"], 400]);
  const [agentRun] = (await claim()).filter((each) => each.fire !== undefined);
  await start(agentRun);
  const robot = { id: "", key: agentRun.token as string };
  const seen = JSON.stringify([(await api(robot, "GET", `/autopilots/${hooked.id}`)).body, (await api(robot, "GET", "/autopilots")).body]);
  check("an agent never learns the address, nor changes it", [seen.includes("whk_"), seen.includes(hooked.id), (await api(robot, "POST", `/autopilots/${hooked.id}/triggers/${hook.id}/rotate-key`)).status, (await api(robot, "PUT", `/autopilots/${hooked.id}/triggers/${hook.id}/secret`, { secret: "" })).status, (await api(robot, "POST", `/autopilots/${hooked.id}/collaborators`, { userId: eve.id })).status, JSON.stringify((await api(robot, "POST", `/autopilots/${hooked.id}/triggers`, { kind: "webhook" })).body).includes("whk_")], [false, true, 403, 403, 403, false]);
  const byRobot = await make(robot as Person, { title: "By a robot" });
  check("what it makes is its person's", byRobot.createdBy, ann.id);
  await finish(agentRun, "succeeded", "ok");
  const moved = (await api(ann, "POST", `/autopilots/${hooked.id}/triggers/${hook.id}/rotate-key`)).body;
  check("a new address, and the old is gone", [moved.path !== hook.path, await raw(hook.path, text), await raw(moved.path, text, { ...issue, "x-hub-signature-256": sign(text) })], [true, 404, 200]);
  await api(ann, "PATCH", `/autopilots/${hooked.id}`, { status: "paused" });
  const fresh = { ...opened, number: 2 };
  const late = (await knock(moved.path, fresh, { ...issue, "x-hub-signature-256": sign(JSON.stringify(fresh)) })).body;
  check("paused, a knock is only noted", [late.status, late.code, late.fireId ?? null], ["ignored", "autopilot_paused", null]);
  await api(ann, "PUT", `/autopilots/${hooked.id}/triggers/${hook.id}/secret`, { secret: "" });
  await api(ann, "PATCH", `/autopilots/${hooked.id}`, { status: "active" });
  clock.go(2 * MINUTE);
  const burst = await Promise.all(Array.from({ length: 70 }, () => knock(moved.path, opened, issue)));
  const statuses = burst.map((each) => each.status);
  check("a burst is held to sixty a minute", [statuses.filter((each) => each === 200).length, statuses.filter((each) => each === 429).length, Number(burst.find((each) => each.status === 429)?.headers.get("retry-after")) > 0], [60, 10, true]);
  await api(ann, "DELETE", `/autopilots/${hooked.id}/triggers/${hook.id}`);
  check("a trigger taken away takes its knocks, the firings stay", [await raw(moved.path, text, issue), (await api(ann, "GET", `/autopilots/${hooked.id}/deliveries`)).body.total, (await firings(hooked.id)).length > 0], [404, 0, true]);
  await clear();

  // Rights that went.
  const box = async (who: Person): Promise<any[]> => (await api(who, "GET", "/inbox")).body.rows;
  const eves = await make(eve, { title: "Eve's" });
  await api(eve, "POST", `/autopilots/${eves.id}/triggers`, { kind: "schedule", cron: "* * * * *", timezone: "UTC" });
  await api(ann, "DELETE", `/members/${eve.id}`);
  const left = (await read(eves.id)).autopilot;
  check("its maker gone, it stops and says why", [left.status, left.pauseReason], ["paused", "member_removed"]);
  const inOpen = await make(bob, { title: "In open", projectId: open });
  await api(ann, "POST", `/projects/${open}/archive`);
  const stopped = (await read(inOpen.id)).autopilot;
  check("so with its project put away", [stopped.status, stopped.pauseReason, code(await api(bob, "PATCH", `/autopilots/${inOpen.id}`, { status: "active" }))], ["paused", "project_archived", [409, "project_archived"]]);
  await api(ann, "POST", `/projects/${open}/restore`);

  // One that only fails.
  const sick = await make(bob, { title: "Sick" });
  for (let n = 0; n < 50; n += 9) {
    for (let i = 0; i < 9; i += 1) await press(bob, sick.id);
    for (;;) {
      const runs = await claim();
      if (runs.length === 0) break;
      for (const run of runs) {
        await start(run);
        await finish(run, "failed", "", "agent_error");
      }
    }
    clock.go(2 * MINUTE);
  }
  clock.go(DAY + MINUTE);
  check("one that fails nearly always is stopped", (await until(async () => { const now = (await read(sick.id)).autopilot; return now.status === "paused" ? now : null; }, 5_000))?.status, "paused");
  const told = (await box(bob)).filter((row) => row.autopilotId === sick.id);
  check("and its maker is told, once", [told.length, told[0]?.kind, told[0]?.level, (await box(dan)).some((row) => row.autopilotId === sick.id)], [1, "autopilot_paused", "action_required", false]);

  // Two servers over one database, one time.
  const pair = await make(ann, { title: "Pair" });
  const minute = (await api(ann, "POST", `/autopilots/${pair.id}/triggers`, { kind: "schedule", cron: "*/5 * * * *", timezone: "UTC" })).body;
  const other = await startTeam({ databaseUrl: w.databaseUrl, identityUrl: w.identityUrl, port: 0, filesDir: FILES, now: clock.now, tickMs: 50 });
  clock.to(minute.nextRunAt + 1_000);
  await fired(pair.id, 1);
  await sleep(400);
  check("two servers fire one time once", (await firings(pair.id)).length, 1);
  await other.close();

  // Put away.
  check("put away it is off the list, twice is no harm", [(await api(bob, "DELETE", `/autopilots/${daily.id}`)).status, (await api(bob, "DELETE", `/autopilots/${daily.id}`)).status, (await api(ann, "GET", "/autopilots")).body.autopilots.some((each: any) => each.id === daily.id), code(await press(bob, daily.id))[0]], [204, 204, false, 400]);
  const feedCat = await Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await api(cat, "POST", "/tickets", {})).body.ticket}`);
  const feedDan = await Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await api(dan, "POST", "/tickets", {})).body.ticket}`);
  const last = (await api(ann, "POST", "/tasks", { title: "last-au", projectId: open })).body.id as string;
  await feedDan.wait((message) => message.data?.id === last);
  await feedCat.wait((message) => message.data?.id === last);
  const words = (tapes: Tape): string => JSON.stringify(tapes.got);
  check("a guest's feed knows nothing of it, a member's nothing hidden", [feedCat.got.filter((message) => /"ap_|autopilot\./.test(JSON.stringify(message))), words(feedDan).includes("autopilot.changed"), words(feedDan).includes(hidden.id), /SECRETWORD|whk_/.test(words(feedDan))], [[], true, false, false]);
  for (const socket of [feedCat, feedDan, tape]) socket.close();
  await until(() => tape.closed);

  // The daemon itself.
  const daemon = await w.daemon(mac);
  const real = async (prompt: string): Promise<any> => {
    const pilot = await make(ann, { title: `Real ${prompt.slice(0, 12)}`, prompt });
    await press(ann, pilot.id);
    return until(async () => (await firings(pilot.id)).find((each) => ["completed", "failed", "skipped"].includes(each.status)));
  };
  const where = await real("fake:where");
  check("a daemon does it with no task", [where?.status, typeof where?.result === "string" && where.result.length > 0], ["completed", true]);
  const { id: over } = (await api(ann, "POST", "/tasks", { title: "fake:where", agentId: ada })).body;
  await until(async () => (await api(ann, "GET", `/tasks/${over}`)).body.runs[0]?.status === "succeeded");
  await api(ann, "POST", `/tasks/${over}/wakeups`, { instruction: "fake:where", agentId: ada, inSeconds: 60 });
  clock.go(61_000);
  const woke = await until(async () => (await api(ann, "GET", `/tasks/${over}`)).body.runs.find((each: any) => each.cause === "wakeup" && each.status === "succeeded"));
  check("and wakes on a task", woke !== null, true);
  await api(ann, "POST", `/tasks/${over}/wakeups`, { instruction: "later", agentId: ada, everySeconds: 3600, maxFires: 5 });
  const rows = (await api(ann, "GET", "/wakeups?state=active,ended,disabled&limit=100")).body.wakeups.filter((each: any) => each.taskId === over);
  check("the list says what each did in a week, when it ends, and whose it is", rows.map((each: any) => [each.instruction, each.runs7, each.ends, each.task.title]).sort(), [["fake:where", 1, { at: null, left: 0 }, "fake:where"], ["later", 0, { at: null, left: 5 }, "fake:where"]]);
  await daemon.close();
}
