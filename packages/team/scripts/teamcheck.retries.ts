import { readFile } from "node:fs/promises";
import pg from "pg";
import { openDatabase } from "../src/db.js";
import { testDatabase } from "./teamcheck.db.js";
import { Tape, check, sleep, until, type World } from "./teamcheck.world.js";

/** What follows a failure, what an answer never repeats, and a database from before. */
export async function retries(w: World): Promise<void> {
  const ann = w.person("ann-r");
  const mac = w.machine(ann, "mac");
  const dial = async (): Promise<Tape> => {
    const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
    tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [] });
    await tape.wait((message) => message.type === "welcome");
    return tape;
  };
  let tape = await dial();
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => {
    const id = `y${++asked}`;
    tape.send({ ...message, id });
    return tape.wait((answer) => answer.id === id);
  };
  const { w: ws, agent: ada } = await w.desk(ann, mac);
  const at = `/workspaces/${ws}`;
  const ben = (await w.call(ann, "POST", `${at}/agents`, { name: "Ben", machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp/x" })).body.id as string;
  const take = async (): Promise<any> => {
    const [run] = (await ask({ type: "claim", max: 1 })).runs;
    if (run !== undefined) await ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` });
    return run;
  };
  const end = (run: any, outcome: string, text: string, code: string | null = null): Promise<any> =>
    ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome, text, error: code === null ? null : { code, message: "no luck" }, handover: null });
  const task = async (body: Record<string, unknown>): Promise<any> => (await w.call(ann, "POST", `${at}/tasks`, { title: "t", ...body })).body;
  const read = async (id: string): Promise<any> => (await w.call(ann, "GET", `${at}/tasks/${id}`)).body;
  const lines = async (id: string, code: string): Promise<number> => (await w.call(ann, "GET", `${at}/tasks/${id}/comments`)).body.comments.filter((one: any) => one.system?.code === code).length;
  const lose = async (): Promise<void> => {
    tape.close();
    await until(() => tape.closed);
    tape = await dial();
  };

  // A machine that forgets its run.
  const lost = await task({ agentId: ada, status: "in_progress" });
  const first = await take();
  await lose();
  const once = await read(lost.id);
  check("a run its machine lost is tried again by itself", [once.runs.map((one: any) => [one.status, one.try]), once.status], [[["queued", 2], ["failed", 1]], "in_progress"]);
  const second = await take();
  check("in the same conversation", second.resume, `s_${first.run}`);
  await lose();
  const twice = await read(lost.id);
  check("and only once", [twice.runs.length, twice.runs[0].error?.code], [2, "machine_lost"]);
  check("then the task waits for somebody again, and says why", [twice.status, await lines(lost.id, "run_failed")], ["todo", 1]);

  // The network.
  const net = await task({ agentId: ada });
  await end(await take(), "failed", "", "provider_network");
  await end(await take(), "failed", "", "provider_network");
  check("the third try waits a little", [(await read(net.id)).runs.length, (await take()) ?? null], [3, null]);
  await sleep(5_200);
  const third = await take();
  check("then comes", (await read(net.id)).runs[0].try, 3);
  await end(third, "failed", "", "provider_network");
  check("and is the last", [(await read(net.id)).runs.length, await lines(net.id, "run_failed")], [3, 1]);
  check("a task with no agent has nothing to try", (await w.call(ann, "POST", `${at}/tasks/${(await task({})).id}/retry`, {})).body.error?.code, "no_agent");

  // Work handed on, and failing.
  const lead = await task({ agentId: ada });
  let woken = 0;
  for (let leader = await take(); leader !== undefined && woken < 8; leader = await take()) {
    woken += 1;
    const made = await w.call({ id: "", key: leader.token }, "POST", `${at}/tasks`, { title: "part", agentId: ben });
    check(`an agent hands work on (${woken})`, [made.status, made.body.outcome?.status, made.body.createdBy !== undefined], [201, "queued", true]);
    await end(leader, "succeeded", "handed on");
    await end(await take(), "failed", "", "agent_error");
  }
  check("it is told of each failure, three times, and then a person is asked", [woken, await lines(lead.id, "delegated_failed"), await lines(lead.id, "delegated_gave_up")], [4, 3, 1]);

  // What must not be repeated on a task.
  const secrets = ["AKIAABCDEFGHIJKLMNOP", `ghp_${"a1".repeat(18)}`, "-----BEGIN PRIVATE KEY-----\nMIIabc\n-----END PRIVATE KEY-----", `rt_${"b2".repeat(20)}`];
  const leaky = await task({ agentId: ada });
  await end(await take(), "succeeded", `here: ${secrets.join(" and ")} end`);
  const said = (await w.call(ann, "GET", `${at}/tasks/${leaky.id}/comments`)).body.comments[0]?.text as string;
  check("an answer's keys are not written on the task", [secrets.map((one) => said.includes(one.slice(0, 40))), said.startsWith("here: "), said.endsWith("end")], [[false, false, false, false], true, true]);
  await w.call(ann, "PATCH", `${at}/tasks/${leaky.id}`, { agentId: null });
  await w.call(ann, "PATCH", `${at}/tasks/${leaky.id}`, { agentId: ada });
  await end(await take(), "succeeded", "x".repeat(8_001));
  const long = (await w.call(ann, "GET", `${at}/tasks/${leaky.id}/comments`)).body.comments.at(-1)?.text as string;
  check("one too long is pointed to instead", [long.length < 400, long.includes("xxx")], [true, false]);

  // A project somebody may not see is not named in what they may.
  const bob = w.person("bob-r");
  const code = (await w.call(ann, "POST", `${at}/links`, { role: "member" })).body.code;
  await w.call(bob, "POST", `/links/${code}/join`, {});
  const closed = (await w.call(ann, "POST", `${at}/projects`, { name: "closed", access: "private" })).body.id as string;
  const moved = await task({ projectId: closed });
  await w.call(ann, "PATCH", `${at}/tasks/${moved.id}`, { projectId: null });
  const page = await w.call(bob, "GET", `${at}/tasks/${moved.id}/timeline`);
  check("a hidden project a task came from is not named", [page.status, page.body.entries.some((one: any) => one.kind === "project"), JSON.stringify(page.body).includes(closed)], [200, true, false]);
  tape.close();

  // A database filled by the first version.
  const old = await testDatabase();
  try {
    const client = new pg.Client({ connectionString: old.url });
    await client.connect();
    await client.query(await readFile(new URL("../src/schema.sql", import.meta.url), "utf8"));
    await client.query("CREATE TABLE schema_version (version integer PRIMARY KEY, applied_at bigint NOT NULL); INSERT INTO schema_version VALUES (1, 1)");
    await client.query(`INSERT INTO workspaces (id, name, created_at, feed_seq, task_seq) VALUES ('w_1', 'Old Desk', 1, 1, 1);
      INSERT INTO members VALUES ('w_1', 'u_1', 'owner', 1);
      INSERT INTO machines VALUES ('m_1', 'mac', 'u_1', '[]', 1);
      INSERT INTO agents VALUES ('g_1', 'w_1', 'helper', 'm_1', 'claude', '/x', '', 'u_1', 1);
      INSERT INTO tasks VALUES ('t_1', 'w_1', 1, 'old', '', 'todo', 'g_1', 'u_1', 1, 1);
      INSERT INTO runs (id, workspace_id, task_id, agent_id, machine_id, status, queued_at, session_id) VALUES ('r_1', 'w_1', 't_1', 'g_1', 'm_1', 'succeeded', 1, 's_1');
      INSERT INTO feed VALUES ('w_1', 1, 'task.created', '{}')`);
    await client.end();
    const pool = await openDatabase(old.url, () => {});
    const row = (await pool.query("SELECT w.slug, w.chain_limit, a.mode, a.max_runs, r.started_by, r.chain, r.try, r.plan, t.title FROM workspaces w, agents a, runs r, tasks t")).rows[0];
    check("a filled database of the first version opens, with all it held", row, { slug: "old-desk", chain_limit: 10, mode: "in_place", max_runs: 6, started_by: "u_1", chain: 1, try: 1, plan: [], title: "old" });
    await pool.end();
    const again = await openDatabase(old.url, () => {});
    check("and opens again", (await again.query("SELECT count(*)::int AS n FROM runs")).rows[0].n, 1);
    await again.end();
  } finally {
    await old.close();
  }
}
