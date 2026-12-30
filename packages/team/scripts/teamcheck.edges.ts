import pg from "pg";
import { burnMachineCodes } from "../../control-plane/src/keys.js";
import { Tape, check, sleep, until, type World } from "./teamcheck.world.js";

let asked = 0;
async function ask(tape: Tape, message: Record<string, unknown>): Promise<any> {
  asked += 1;
  const id = `e${asked}`;
  tape.send({ ...message, id });
  return tape.wait((answer) => answer.id === id);
}

export async function edges(w: World): Promise<void> {
  const ann = w.person("ann-e");
  const mac = w.machine(ann, "mac");
  const machine = (key: string): Promise<Response> => fetch(`${w.identityUrl}/v1/machine`, { headers: { authorization: `Bearer ${key}` } });
  const known = await machine(mac.key);
  const body = (await known.json()) as any;
  check("identity knows a machine by its key", [known.status, body.id, body.owner?.id], [200, mac.id, ann.id]);
  check("and says nothing of a person's key or a made-up one", [(await machine(ann.key)).status, (await machine("tk_nonsense")).status], [401, 401]);

  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [] });
  await tape.wait((one) => one.type === "welcome");
  const { w: ws, agent } = await w.desk(ann, mac);
  const give = async (body: Record<string, unknown>): Promise<any> => (await w.call(ann, "POST", `/workspaces/${ws}/tasks`, body)).body;
  const patch = (id: string, body: unknown): Promise<any> => w.call(ann, "PATCH", `/workspaces/${ws}/tasks/${id}`, body);
  const claim = async (): Promise<any[]> => (await ask(tape, { type: "claim", max: 20 })).runs;

  // What PostgreSQL cannot store as text must not cost anybody their run.
  const nul = await give({ title: "a\u0000b", description: "half \ud800 pair", agentId: agent });
  check("a title with a NUL is taken or refused, never a crash", nul.run?.status === "queued" || nul.error?.code === "bad_request", true);
  const odd = nul.run !== undefined ? nul : await give({ title: "ab", agentId: agent });
  check("and its run can be claimed", (await claim()).map((one) => one.run), [odd.run.id]);
  const mine = { run: odd.run.id, attempt: 1 };
  await ask(tape, { type: "run_started", ...mine, session: "s" });
  const events = [{ seq: 1, at: 1, kind: "text", data: { text: "nul \u0000 half \ud800 end" } }];
  check("events with them are taken", (await ask(tape, { type: "run_events", ...mine, events })).refused ?? null, null);
  const read = (await w.call(ann, "GET", `/workspaces/${ws}/runs/${odd.run.id}/events`)).body;
  check("and read back", [read.events?.length, String(read.events?.[0]?.data.text).endsWith("end")], [1, true]);
  const finish = { type: "run_finished", ...mine, outcome: "succeeded", text: "nul \u0000 half \ud800 end", error: null };
  check("so is a finish, and the same one again", [(await ask(tape, finish)).refused ?? null, (await ask(tape, finish)).refused ?? null], [null, null]);
  check("the link stands after all that", tape.closed, null);

  // The same agent twice on one task waits its turn; another agent does not.
  const twice = await give({ title: "twice", agentId: agent });
  const [now] = await claim();
  await ask(tape, { type: "run_started", run: now.run, attempt: 1, session: "s2" });
  await patch(twice.id, { agentId: null });
  await patch(twice.id, { agentId: agent });
  check("a second run of the agent on the task waits for the first", await claim(), []);
  const helper = (await w.call(ann, "POST", `/workspaces/${ws}/agents`, { name: "second", machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp" })).body.id;
  await patch(twice.id, { agentId: helper });
  check("another agent's does not", (await claim()).map((one) => one.agent.name), ["second"]);
  check("and its waiting run went with the agent", (await w.call(ann, "GET", `/workspaces/${ws}/tasks/${twice.id}`)).body.runs.map((one: any) => one.status), ["claimed", "cancelled", "running"]);
  await patch(twice.id, { agentId: agent });
  check("given back, it waits again", await claim(), []);
  await ask(tape, { type: "run_finished", run: now.run, attempt: 1, outcome: "failed", text: "", error: { code: "x", message: "x" } });
  const after = await claim();
  check("and once the first ends the second goes", after.map((one) => [one.task.id, one.agent.name]), [[twice.id, "helper"]]);
  check("on with the conversation, though that run failed", after[0]?.resume, "s2");
  const seen = (await w.call(ann, "GET", `/workspaces/${ws}/agents`)).body.agents.map((one: any) => [one.name, one.busy]);
  check("both agents show as busy", seen.sort(), [["helper", true], ["second", true]]);
  await ask(tape, { type: "run_started", run: after[0].run, attempt: 1, session: "s3" });
  await ask(tape, { type: "run_finished", run: after[0].run, attempt: 1, outcome: "failed", text: "", error: { code: "context_overflow", message: "full" } });
  await patch(twice.id, { agentId: null });
  await patch(twice.id, { agentId: agent });
  check("but never one that grew too long", (await claim())[0]?.resume, "s2");

  // Paths are not a way around the checks.
  for (const path of [`/machines/${mac.id}/live/../../../workspaces`, `/machines/${mac.id}/live/%2e%2e/%2e%2e/workspaces`]) {
    const answer = await w.call(null, "GET", path);
    check(`no credential, nothing through ${path.slice(path.indexOf("live"))}`, answer.status, 401);
  }
  check("a page number that is not one is refused or ignored, never a crash", (await w.call(ann, "GET", `/workspaces/${ws}/runs/${odd.run.id}/events?after=1;drop`)).status < 500, true);
  check("a body that is not JSON is refused", (await fetch(`${w.url}/team/v1/workspaces`, { method: "POST", headers: { authorization: `Bearer ${ann.key}`, "content-type": "application/json" }, body: "{" })).status, 400);

  // The answer to a claim lost on the way: the run is handed out again, once, as another attempt.
  const again = w.machine(ann, "again");
  const dial = async (holding: unknown[]): Promise<Tape> => {
    const one = await Tape.open(`${w.url}/team/v1/machine/link`, again.key);
    one.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding });
    await one.wait((message) => message.type === "welcome");
    return one;
  };
  const first = await dial([]);
  const other = await w.desk(ann, again);
  const lost = (await w.call(ann, "POST", `/workspaces/${other.w}/tasks`, { title: "lost on the way", agentId: other.agent })).body.run.id as string;
  const state = async (run: string): Promise<any> => (await w.call(ann, "GET", `/workspaces/${other.w}/runs/${run}`)).body;
  check("a run is handed out", (await ask(first, { type: "claim", max: 1 })).runs.map((one: any) => [one.run, one.attempt]), [[lost, 1]]);
  first.close();
  await until(() => first.closed);
  const second = await dial([]);
  check("one that never reached its machine waits again", [(await state(lost)).status, (await state(lost)).attempt], ["queued", 2]);
  check("and is handed out as the next attempt", (await ask(second, { type: "claim", max: 1 })).runs.map((one: any) => [one.run, one.attempt]), [[lost, 2]]);
  check("the first attempt has no say any more", (await ask(second, { type: "run_started", run: lost, attempt: 1, session: "s" })).refused, "stale");
  await w.call(ann, "POST", `/workspaces/${other.w}/runs/${lost}/cancel`, {});
  second.close();
  await until(() => second.closed);
  const third = await dial([]);
  check("one cancelled on the way is cancelled", (await state(lost)).status, "cancelled");
  check("and not handed out", (await ask(third, { type: "claim", max: 1 })).runs, []);
  third.close();

  // A link that breaks while its hello is still being read.
  const flaky = w.machine(ann, "flaky");
  const greet = async (holding: unknown[]): Promise<Tape> => {
    const one = await Tape.open(`${w.url}/team/v1/machine/link`, flaky.key);
    one.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding });
    return one;
  };
  const steady = await greet([]);
  await steady.wait((message) => message.type === "welcome");
  const place = await w.desk(ann, flaky);
  const work = (await w.call(ann, "POST", `/workspaces/${place.w}/tasks`, { title: "cut off", agentId: place.agent })).body.run.id as string;
  await ask(steady, { type: "claim", max: 1 });
  await ask(steady, { type: "run_started", run: work, attempt: 1, session: "s" });
  const online = async (): Promise<boolean> => (await w.call(ann, "GET", `/workspaces/${place.w}/machines`)).body.machines.find((one: any) => one.id === flaky.id)?.online;
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  const breakHello = async (): Promise<boolean> => {
    await db.query("BEGIN");
    await db.query("SELECT 1 FROM machines WHERE id = $1 FOR UPDATE", [flaky.id]);
    const broken = await greet([{ run: work, attempt: 1 }]);
    const waiting = await until(async () => (await db.query("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")).rowCount !== 0);
    broken.close();
    await until(() => broken.closed);
    // The server's own close event follows the one seen here.
    await sleep(100);
    await db.query("COMMIT");
    return waiting === true;
  };
  try {
    check("a newer link closes while its hello is read", await breakHello(), true);
    check("it does not take the place of the one that stands", [(await ask(steady, { type: "claim", max: 1 }))?.runs ?? null, steady.closed, await online()], [[], null, true]);
    steady.close();
    await until(async () => !(await online()));
    check("and again with no other link", await breakHello(), true);
    const ended = await w.finished(ann, place.w, work);
    check("the machine is away, and its run is given up as any lost one", [await online(), ended?.status ?? null, ended?.error?.code ?? null], [false, "failed", "machine_lost"]);
  } finally {
    await db.end();
  }

  burnMachineCodes(w.db, mac.id);
  w.db.prepare("UPDATE machines SET revoked_at = ? WHERE id = ?").run(Date.now(), mac.id);
  check("a revoked machine is refused by identity", (await machine(mac.key)).status >= 401, true);
  tape.close();
  await until(() => tape.closed);
  check("and cannot link again", [401, 403].includes((await Tape.open(`${w.url}/team/v1/machine/link`, mac.key)).status ?? 0), true);
}
