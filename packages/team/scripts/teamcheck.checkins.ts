import { Tape, check, sleep, until, world, type Person, type World } from "./teamcheck.world.js";

/** A project's lead looks in on a schedule: with whose rights, into whose chat, and what ends or pauses it. */
export async function checkins(_: World): Promise<void> {
  let ahead = 0;
  const now = (): number => Date.now() + ahead;
  const HOUR = 3_600_000, DAY = 24 * HOUR;
  const w = await world({ now, tickMs: 50 });
  try {
    const [ann, bob, cat] = ["ann-k", "bob-k", "cat-k"].map((n) => w.person(n)) as [Person, Person, Person];
    const mac = w.machine(ann, "mac");
    const hello = (processes: boolean) => ({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, extensions: true, processes });
    let tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
    tape.send(hello(true));
    await tape.wait((m) => m.type === "welcome");
    let asked = 0;
    const ask = (m: any): Promise<any> => { const id = `p${++asked}`; tape.send({ ...m, id }); return tape.wait((a) => a.id === id); };
    const claim = async (): Promise<any[]> => (await ask({ type: "claim", max: 20 })).runs;
    const start = async (r: any) => ask({ type: "run_started", run: r.run, attempt: r.attempt, session: `s-${r.run}` });
    const finish = (r: any, text: string, error: any = null) => ask({ type: "run_finished", run: r.run, attempt: r.attempt, outcome: error === null ? "succeeded" : "failed", text, error, handover: null });
    const done = async (r: any, text: string) => { await start(r); await finish(r, text); };

    const ws = (await w.call(ann, "POST", "/workspaces", { name: "check" })).body.id as string;
    const at = `/workspaces/${ws}`;
    const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
    const code = (a: any): unknown => [a.status, a.body?.error?.code ?? null];
    for (const who of [bob, cat]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: who === bob ? "admin" : "member" })).body.code}/join`, {});
    const lead = (await api(ann, "POST", "/agents", { name: "Lead", machineId: mac.id, harness: "claude", cwd: "/tmp/x", maxRuns: 9, access: { mode: "private" } })).body.id as string;

    // first message
    const made = await api(ann, "POST", "/projects", { name: "Shop", description: "Sell things.", leadType: "agent", leadId: lead, openLead: true });
    const p = made.body.id as string;
    const ck = `/projects/${p}/checkin`;
    const [intro] = await claim();
    check("intro", [made.status, intro.chat !== undefined, intro.checkin, intro.prompt.includes("first message"), intro.prompt.includes("Sell things.")], [201, true, undefined, true, true]);
    await start(intro);
    const it = { id: "", key: intro.token as string };
    check("intro only advises", code(await w.call(it, "POST", `${at}/tasks`, { title: "x" })), [403, "checkin_advisory_only"]);
    await finish(intro, "Hello, I lead this.");
    const chat = intro.chat.id as string;
    const texts = async () => (await api(ann, "GET", `/chats/${chat}/messages`)).body.messages.map((m: any) => m.text);
    check("only the answer shows", await texts(), ["Hello, I lead this."]);

    check("defaults", (await api(ann, "GET", ck)).body, { checkin: { enabled: false, seconds: 14400, daily: null, quiet: null, instructions: "", chatId: chat, state: "off", pauseReason: null, nextAt: null, lastAt: null, lastOutcome: null, lastNote: null }, status: "idle" });
    check("another's", [code(await api(bob, "GET", ck)), code(await api(bob, "PUT", ck, { enabled: true })), code(await api(cat, "GET", ck)), code(await api(bob, "POST", `${ck}/run`))], Array(4).fill([403, "checkin_forbidden"]));
    check("bad values", [(await api(ann, "PUT", ck, { seconds: 60 })).status, (await api(ann, "PUT", ck, { daily: { time: "25:00", timezone: "UTC" } })).status, (await api(ann, "PUT", ck, { instructions: "x".repeat(4001) })).status], [400, 400, 400]);
    const on = (await api(ann, "PUT", ck, { enabled: true, seconds: 1800, instructions: "Watch money." })).body.checkin;
    check("on", [on.state, on.chatId === chat, Math.round((on.nextAt - now()) / 60000)], ["on", true, 30]);

    const task = (await api(ann, "POST", "/tasks", { title: "Till", projectId: p, status: "backlog" })).body;
    const due = async (ms = 31 * 60_000) => { ahead += ms; await sleep(600); };
    await due();
    const [first] = await claim();
    check("scheduled check", [first.checkin, first.chat.id === chat, first.resume, first.prompt.includes("Till"), first.prompt.includes("Watch money.")], [{ project: p }, true, null, true, true]);
    await start(first);
    const key = { id: "", key: first.token as string };
    check("running", (await api(ann, "GET", ck)).body.status, "running");
    check("run now answers the running one", (await api(ann, "POST", `${ck}/run`)).body.status, "running");
    check("advisory", [code(await w.call(key, "POST", `${at}/tasks`, { title: "x" })), code(await w.call(key, "POST", `${at}/squads`, { name: "s", leaderId: lead })), code(await w.call(key, "POST", `${at}/skills`, { name: "s" })), code(await w.call(key, "POST", `${at}/autopilots`, {}))], Array(4).fill([403, "checkin_advisory_only"]));
    check("may comment and move", [(await w.call(key, "POST", `${at}/tasks/${task.id}/comments`, { text: "look" })).status, (await w.call(key, "PATCH", `${at}/tasks/${task.id}`, { status: "todo" })).status], [201, 200]);
    check("silent refusals", [(await w.call(key, "POST", `${at}${ck}/silent`, { note: "" })).status, (await w.call(key, "POST", `${at}/projects/p_no/checkin/silent`, { note: "n" })).status, (await api(ann, "POST", `${ck}/silent`, { note: "n" })).status], [400, 400, 400]);
    check("silent", (await w.call(key, "POST", `${at}${ck}/silent`, { note: "all fine" })).status, 204);
    await finish(first, "Nothing.");
    const quiet = (await api(ann, "GET", ck)).body;
    check("silent leaves no message", [await texts(), quiet.status, quiet.checkin.lastNote, (await api(ann, "GET", `/chats/${chat}`)).body.unread], [["Hello, I lead this."], "silent", "all fine", 1]);

    await due();
    const [second] = await claim();
    await done(second, "Till is stuck.");
    const told = (await api(ann, "GET", ck)).body;
    check("reported", [told.status, told.summary, (await texts())[0]], ["reported", "Till is stuck.", "Till is stuck."]);
    await due();
    check("nothing changed", [await claim(), (await api(ann, "GET", ck)).body.checkin.lastOutcome], [[], "skipped_no_change"]);
    await api(ann, "POST", `/chats/${chat}/messages`, { text: "Fix it then." });
    const [said] = await claim();
    check("a person goes on in the chat's own session, told of the check", [said.resume, said.prompt.includes("Till is stuck."), said.checkin], [`s-${intro.run}`, true, undefined]);
    await start(said);
    check("chat busy", code(await api(ann, "POST", `${ck}/run`)), [409, "chat_busy"]);
    await due();
    check("busy chat waits two minutes", Math.round(((await api(ann, "GET", ck)).body.checkin.nextAt - now()) / 60000), 2);
    await finish(said, "Ok.");

    // quiet
    const hm = (at: number) => new Date(at).toISOString().slice(11, 16);
    await api(ann, "PUT", ck, { quiet: { start: hm(now()), end: hm(now() + 2 * HOUR), timezone: "UTC" } });
    await due();
    const q = (await api(ann, "GET", ck)).body.checkin;
    check("quiet puts off to the window's end", [await claim(), hm(q.nextAt) === hm(q.quiet === null ? 0 : Date.parse(`2000-01-01T${q.quiet.end}Z`))], [[], true]);
    const manual = await api(ann, "POST", `${ck}/run`);
    const [byHand] = await claim();
    check("by hand in quiet hours, schedule unmoved", [manual.body.status, manual.body.checkin.nextAt === q.nextAt, byHand.checkin], ["running", true, { project: p }]);
    // retry says silence anew, then failure leaves nothing
    await start(byHand);
    await finish(byHand, "", { code: "provider_network", message: "net" });
    const [r2] = await claim();
    await start(r2);
    await finish(r2, "", { code: "provider_network", message: "net" });
    await sleep(5500);
    const [r3] = await claim();
    await start(r3);
    check("retry is advisory", code(await w.call({ id: "", key: r3.token }, "POST", `${at}/tasks`, { title: "x" })), [403, "checkin_advisory_only"]);
    const before = await texts();
    await finish(r3, "", { code: "provider_network", message: "net" });
    check("failed quietly", [(await api(ann, "GET", ck)).body.status, await texts()], ["failed", before]);
    await api(ann, "PUT", ck, { quiet: { off: true } });

    // offline
    ahead += 3 * HOUR;
    await sleep(600);
    for (const r of await claim()) await done(r, "Ok.");
    await api(ann, "POST", `/tasks/${task.id}/comments`, { text: "again" });
    tape.close();
    await sleep(300);
    check("run now offline", code(await api(ann, "POST", `${ck}/run`)), [409, "lead_offline"]);
    await due();
    check("skipped offline", [(await api(ann, "GET", ck)).body.status, (await api(ann, "GET", ck)).body.checkin.lastOutcome], ["offline", "skipped_offline"]);
    tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
    tape.send(hello(false));
    await tape.wait((m) => m.type === "welcome");
    await api(ann, "POST", `${ck}/run`);
    check("outdated machine", [await claim(), (await api(ann, "GET", ck)).body.status], [[], "failed"]);
    tape.send(hello(true));
    tape.close();
    await sleep(300);
    tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
    tape.send(hello(true));
    await tape.wait((m) => m.type === "welcome");

    // endings
    const state = async () => { const c = (await api(ann, "GET", ck)).body.checkin; return [c.state, c.pauseReason, c.nextAt === null]; };
    await due(6 * DAY);
    check("idle", await state(), ["paused", "idle_paused", true]);
    await api(ann, "POST", `/chats/${chat}/messages`, { text: "still here" });
    check("a message resumes it", await state(), ["on", null, false]);
    for (const r of await claim()) await done(r, "Ok.");
    await api(ann, "PATCH", `/projects/${p}`, { status: "completed" });
    check("closed", await state(), ["paused", "project_closed", true]);
    await api(ann, "PATCH", `/projects/${p}`, { status: "in_progress" });
    check("stays paused", await state(), ["paused", "project_closed", true]);
    await api(ann, "PUT", ck, { enabled: true });
    check("by hand", await state(), ["on", null, false]);
    await api(ann, "PATCH", `/chats/${chat}`, { status: "archived" });
    check("chat archived", await state(), ["paused", "session_archived", true]);
    check("run now then", code(await api(ann, "POST", `${ck}/run`)), [409, "checkin_unavailable"]);
    const renewed = (await api(ann, "PUT", ck, { enabled: true })).body.checkin;
    check("a new chat", [renewed.state, renewed.chatId !== chat], ["on", true]);
    await api(ann, "PATCH", `/chats/${renewed.chatId}`, { status: "archived" });
    await api(ann, "DELETE", `/chats/${renewed.chatId}`);
    check("chat deleted", await state(), ["paused", "session_archived", true]);
    await api(ann, "PUT", ck, { enabled: true });
    await api(ann, "PATCH", `/projects/${p}`, { leadType: null, leadId: null });
    check("lead gone", await state(), ["paused", "project_closed", true]);
    check("turning on without a lead", (await api(ann, "PUT", ck, { enabled: true })).status, 400);
    await api(ann, "PATCH", `/projects/${p}`, { leadType: "agent", leadId: lead });
    await api(ann, "PUT", ck, { enabled: true });
    // the owner of the chat loses the right; another takes it with a new chat
    await api(ann, "PATCH", `/agents/${lead}`, { access: { mode: "public_to", targets: [{ type: "workspace" }] } });
    await api(ann, "PUT", ck, { enabled: false });
    check("still his", code(await api(bob, "PUT", ck, { enabled: true })), [403, "checkin_forbidden"]);
    const q2 = `/projects/${(await api(ann, "POST", "/projects", { name: "Two", leadType: "agent", leadId: lead })).body.id}/checkin`;
    const bobs = await api(bob, "PUT", q2, { enabled: true });
    const his = bobs.body.checkin;
    check("admin turns one on", his.state, "on");
    await api(ann, "PATCH", `/agents/${lead}`, { access: { mode: "private" } });
    await due();
    check("right lost", [(await api(bob, "GET", q2)).status, (await api(ann, "GET", q2)).body.checkin.state], [200, "off"]);
    check("paused for it", [(await api(bob, "GET", q2)).body.checkin.state, (await api(bob, "GET", q2)).body.checkin.pauseReason], ["paused", "permission_revoked"]);
    const taken = (await api(ann, "PUT", q2, { enabled: true })).body.checkin;
    check("taken over", [taken.state, taken.chatId !== his.chatId, taken.instructions], ["on", true, ""]);
    check("and no longer his", code(await api(bob, "GET", q2)), [403, "checkin_forbidden"]);
    const daily = (await api(ann, "PUT", q2, { seconds: 86400, daily: { time: "09:00", timezone: "Europe/Berlin" } })).body.checkin;
    check("daily follows the local clock", new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }).format(daily.nextAt), "09:00");
    for (const r of await claim()) await done(r, "Ok.");
    // a lost machine, and a server that was down over many intervals
    await api(ann, "PUT", q2, { seconds: 1800, daily: null });
    await due(10 * HOUR);
    const lost = await claim();
    check("one check after many intervals", lost.length, 1);
    await start(lost[0]);
    const back = async () => {
      tape.close();
      await sleep(300);
      tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
      tape.send(hello(true));
      await tape.wait((m) => m.type === "welcome");
      await sleep(300);
    };
    await back();
    const [again] = await claim();
    check("lost once, tried again as the same check", [again?.checkin !== undefined, (await api(ann, "GET", q2)).body.status], [true, "running"]);
    await start(again);
    await back();
    check("lost twice, failed", [await claim(), (await api(ann, "GET", q2)).body.status], [[], "failed"]);

    // Due while the server was away: the machine is a moment later back than the server.
    await until(async () => (await api(ann, "GET", q2)).body.checkin.state === "on");
    ahead += 2 * HOUR;
    const restarted = w.restartTeam();
    tape.close();
    await restarted;
    await sleep(500);
    tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
    tape.send(hello(true));
    await tape.wait((m) => m.type === "welcome");
    ahead += 20_000;
    const once = (await until(async () => { const got = (await claim()).filter((one) => one.checkin !== undefined); return got.length > 0 ? got : null; })) ?? [];
    check("due while the server was away, it is asked once its machine is back", once.length, 1);
    tape.close();
    await until(() => tape.closed);
    tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
    tape.send({ ...hello(true), holding: [{ run: once[0].run, attempt: once[0].attempt }] });
    await tape.wait((m) => m.type === "welcome");
    const eyes = await Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await w.call(ann, "POST", `${at}/tickets`, {})).body.ticket}`);
    const others = await Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await w.call(cat, "POST", `${at}/tickets`, {})).body.ticket}`);
    await start(once[0]);
    await finish(once[0], "WHATTHECHECKSAID");
    const read = JSON.stringify((await api(ann, "GET", `/chats/${once[0].chat.id}/messages`)).body);
    check("its answer is in its owner's chat", read.includes("WHATTHECHECKSAID"), true);
    await sleep(400);
    check("and in nobody else's sight: chats, runs, feed, analytics", [(await api(cat, "GET", `/chats/${once[0].chat.id}`)).status, (await api(cat, "GET", `/runs/${once[0].run}`)).status, JSON.stringify(others.got).includes("WHATTHECHECKSAID"), JSON.stringify(others.got).includes(once[0].chat.id), JSON.stringify(eyes.got).includes("checkin")], [404, 404, false, false, true]);
    eyes.close();
    others.close();
    tape.close();
  } finally {
    await w.close();
  }
}
