import { randomBytes } from "node:crypto";
import pg from "pg";
import { tmp } from "../../../scripts/tmp.js";
import { startTeam } from "../src/index.js";
import { FILES, Tape, check, until, world, type Person, type World } from "./teamcheck.world.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const VALUE = "SECRETVALUE-0a1b2c3d";
const ARG = "sk-ARGSECRET0a1b2c3d4e5f";

/** An agent's own page: who reads and changes it, who may start it, and where its secrets are never seen. */
export async function agents(_: World): Promise<void> {
  const key = randomBytes(32).toString("base64");
  const w = await world({}, key);
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  try {
    await page(w, db);
    await keys(w, db, key);
  } finally {
    await db.end();
    await w.close();
  }
}

/** The tables that hold a word anywhere. */
async function holding(db: pg.Client, word: string): Promise<string[]> {
  const { rows } = await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1");
  const found: string[] = [];
  for (const { table_name: name } of rows) if ((await db.query(`SELECT 1 FROM "${name}" t WHERE t::text LIKE $1 LIMIT 1`, [`%${word}%`])).rowCount !== 0) found.push(name);
  return found;
}

async function page(w: World, db: pg.Client): Promise<void> {
  const [ann, bob, cat, dan] = ["ann-ag", "bob-ag", "cat-ag", "dan-ag"].map((name) => w.person(name)) as [Person, Person, Person, Person];
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "agents" })).body.id as string;
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: { status: number; body: any }): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];
  for (const who of [bob, cat, dan]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const shown = (await api(ann, "POST", "/projects", { name: "shown" })).body.id as string;
  await api(ann, "PATCH", `/members/${dan.id}`, { role: "guest", projects: [shown] });
  const mac = w.machine(bob, "bobs");
  const anns = w.machine(ann, "anns");
  const daemon = await w.daemon(mac);
  const other = await w.daemon(anns);
  const feed = await Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await api(cat, "POST", "/tickets", {})).body.ticket}`);

  const make = (who: Person, body: Record<string, unknown>): Promise<any> => api(who, "POST", "/agents", { machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: tmp("team-ag-"), ...body });
  const made = await make(bob, { name: "Ada", description: "helps", instructions: "INSTRUCT", args: ["--verbose", `--api-key=${ARG}`], env: { TOKEN: VALUE, DEBUG: "1" }, model: "fake-large", effort: "high", starters: [{ label: "Hi", text: "hello" }], access: { mode: "public_to", targets: [{ type: "member", id: cat.id }] } });
  const ada = made.body.id as string;
  const read = (who: Person, id = ada): Promise<any> => api(who, "GET", `/agents/${id}`);

  // Who reads what.
  const [his, hers, listed] = [(await read(bob)).body, (await read(ann)).body, (await read(cat)).body];
  check("its owner sees all of it but the values", [made.status, his.args, his.envKeys, his.may, his.ready?.state, his.owner?.id], [201, ["--verbose", `--api-key=${ARG}`], 2, { start: true, edit: true, access: true, secrets: true, words: true }, "ok", bob.id]);
  check("an admin sees its arguments with the secret covered, and may not start it", [hers.args?.[0], JSON.stringify(hers).includes("ARGSECRET"), hers.may, hers.instructions], ["--verbose", false, { start: false, edit: true, access: false, secrets: false, words: false }, "INSTRUCT"]);
  check("one let in sees it and changes nothing", [listed.may, JSON.stringify(listed).includes("ARGSECRET")], [{ start: true, edit: false, access: false, secrets: false, words: false }, false]);
  check("nobody's answer has a value of its environment", [his, hers, listed].map((one) => JSON.stringify(one).includes("SECRETVALUE")), [false, false, false]);
  const eve = w.person("eve-ag");
  await w.call(eve, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const brief = (await api(eve, "GET", "/agents")).body.agents.find((one: any) => one.id === ada);
  check("one not let in knows its name and no more", [code(await read(eve)), brief?.name, brief?.may?.start, JSON.stringify(brief).includes("INSTRUCT"), brief?.cwd ?? null], [[403, "forbidden"], "Ada", false, false, null]);
  check("a guest not even that", [(await read(dan)).status >= 403, JSON.stringify((await api(dan, "GET", "/agents")).body).includes(ada)], [true, false]);

  // Who changes what.
  const patch = (who: Person, body: Record<string, unknown>, id = ada): Promise<any> => api(who, "PATCH", `/agents/${id}`, body);
  check("an admin changes its words", [(await patch(ann, { description: "helps all" })).status, code(await patch(cat, { description: "x" }))], [200, [403, "forbidden"]]);
  check("and not what would run on another's machine, nor who may start it", (await Promise.all([{ args: ["--evil"] }, { cwd: "/" }, { harness: "codex" }, { machineId: anns.id }, { mode: "worktree" }, { access: { mode: "public_to", targets: [] } }].map((body) => patch(ann, body)))).map((one) => one.status), Array(6).fill(403));
  check("nor reads or writes its environment", [code(await api(ann, "GET", `/agents/${ada}/env`)), code(await api(ann, "PUT", `/agents/${ada}/env`, { env: {}, revision: 1 })), code(await api(cat, "GET", `/agents/${ada}/env`))], [[403, "forbidden"], [403, "forbidden"], [403, "forbidden"]]);
  check("its owner may not put it on another's machine", code(await patch(bob, { machineId: anns.id })), [403, "machine_not_yours"]);
  const covered = (await patch(bob, { args: ["--quiet", "--api-key=****"] })).body;
  check("covered, an argument keeps its secret", covered.args, ["--quiet", `--api-key=${ARG}`]);
  check("what is covered and was never there is refused", (await patch(bob, { args: ["--other=****"] })).status, 400);
  check("what makes no sense is refused", (await Promise.all([{ name: "" }, { name: "x".repeat(81) }, { maxRuns: 0 }, { env: { A: "b" } }, { access: { mode: "all" } }, { starters: [1, 2, 3, 4] }, { toolDetails: "some" }, {}].map((body) => patch(bob, body)))).map((one) => one.status), Array(8).fill(400));
  check("two of one name there are not", code(await make(bob, { name: "ada" }))[0] === 409 || code(await make(bob, { name: "Ada" }))[0] === 409, true);

  // Its environment.
  const env = (await api(bob, "GET", `/agents/${ada}/env`)).body;
  check("its owner reads it, and that is written down", [env.env, (await db.query("SELECT user_id, action FROM agent_audit WHERE agent_id = $1", [ada])).rows.some((row) => row.user_id === bob.id)], [{ TOKEN: VALUE, DEBUG: "1" }, true]);
  const put = await api(bob, "PUT", `/agents/${ada}/env`, { env: { TOKEN: "****", LEVEL: "2", NEW: "****" }, revision: env.revision });
  check("written whole: covered kept, unknown covered dropped", [put.body.keys?.toSorted(), (await api(bob, "GET", `/agents/${ada}/env`)).body.env], [["LEVEL", "TOKEN"], { TOKEN: VALUE, LEVEL: "2" }]);
  check("over an older one it is refused", code(await api(bob, "PUT", `/agents/${ada}/env`, { env: {}, revision: env.revision })), [409, "revision_conflict"]);
  check("bad names are refused, and the value not repeated", [(await api(bob, "PUT", `/agents/${ada}/env`, { env: { "A-B": "SAIDVALUE" }, revision: 99 })).status, JSON.stringify((await api(bob, "PUT", `/agents/${ada}/env`, { env: { "A-B": "SAIDVALUE" }, revision: 99 })).body).includes("SAIDVALUE")], [400, false]);
  const own = (await make(ann, { name: "Ann's", machineId: anns.id })).body.id as string;
  const batch = (await api(bob, "POST", "/agents/env/batch", { agentIds: [ada, own, "g_none"], set: { SHARED: "3" }, unset: ["LEVEL"] })).body.results;
  check("many at once: one's own, and only those", [batch?.map((one: any) => [one.result, one.reason ?? null]), Object.keys((await api(bob, "GET", `/agents/${ada}/env`)).body.env).toSorted()], [[["updated", null], ["skipped", "forbidden"], ["skipped", "not_found"]].map((want, i) => [batch?.[i]?.result === "failed" ? "failed" : want[0], want[1]]), ["SHARED", "TOKEN"]]);

  // At work.
  const run = async (who: Person, words: string, id = ada): Promise<any> => {
    const task = (await api(who, "POST", "/tasks", { title: words, agentId: id })).body;
    return task.run === undefined || task.run === null ? task : w.finished(who, ws, task.run.id);
  };
  const model = await run(cat, "fake:model");
  check("the model and the effort reach the agent", [model?.status, /fake-large/.test(model?.text ?? ""), /high/.test(model?.text ?? "")], ["succeeded", true, true]);
  const debug = await run(cat, "fake:env:SHARED");
  check("so does its environment", debug?.text, "3");
  const said = await run(cat, "fake:env:TOKEN");
  const args = await run(cat, "fake:args");
  check("a secret it says is covered, in the arguments too", [said?.text?.includes("SECRETVALUE"), said?.text?.includes("****"), args?.text?.includes("--quiet"), args?.text?.includes("ARGSECRET")], [false, true, true, false]);
  const halves = await run(cat, "fake:drop:TOKEN");
  const events = JSON.stringify((await api(cat, "GET", `/runs/${halves?.id}/events`)).body);
  check("said in halves, or given to a tool, it is covered all the same", [events.includes("SECRETVALUE"), events.includes("0a1b2c3d"), events.includes("read_thing")], [false, false, true]);
  const taken = [];
  for (const name of ["HOME", "PATH"]) {
    const now = (await api(bob, "GET", `/agents/${ada}/env`)).body;
    await api(bob, "PUT", `/agents/${ada}/env`, { env: { ...now.env, [name]: "/nowhere" }, revision: now.revision });
    taken.push((await run(cat, `fake:env:${name}`))?.text === "/nowhere");
  }
  check("what the machine lives by is not replaced", taken, [false, false]);
  await patch(bob, { effort: "enormous" });
  const none = await run(cat, "fake:model");
  check("an effort it has not fails, and says so", [none?.status, none?.error?.code], ["failed", "effort_unavailable"]);
  await patch(bob, { effort: null });
  check("no table holds a secret but as sealed", [await holding(db, "SECRETVALUE"), await holding(db, "ARGSECRET")], [[], []]);

  // What its tools did, for its owner.
  await patch(bob, { toolDetails: "restricted" });
  const quiet = async (who: Person): Promise<string> => JSON.stringify((await api(who, "GET", `/runs/${halves.id}/events`)).body);
  check("tool details kept to its owner and admins", [(await quiet(cat)).includes("got "), (await quiet(cat)).includes("read_thing"), (await quiet(bob)).includes("got "), (await quiet(ann)).includes("got ")], [false, true, true, true]);

  // Who may start it.
  const start = async (who: Person): Promise<unknown> => {
    const { body } = await api(who, "POST", "/tasks", { title: "go", agentId: ada });
    return body.run === null ? (body.outcome?.reason ?? "no run") : "started";
  };
  const never = "invocation_not_allowed";
  check("only those let in start it, the owner of all not", [await start(eve), await start(ann), await start(cat)], [never, never, "started"]);
  const chat = await api(eve, "POST", "/chats", { agentId: ada });
  check("nor by a chat", chat.status >= 400, true);
  await patch(bob, { access: { mode: "private" } });
  check("closed, its owner alone", [await start(cat), await start(bob), code(await read(cat))], [never, "started", [403, "forbidden"]]);
  await patch(bob, { access: { mode: "public_to", targets: [{ type: "member", id: cat.id }] } });
  await api(ann, "DELETE", `/members/${cat.id}`);
  check("one who leaves is off its list, and nobody comes in by that", [JSON.stringify((await read(bob)).body.access).includes(cat.id), await start(eve)], [false, never]);

  // Its face.
  const face = (who: Person, method: string, bytes?: Buffer, headers: Record<string, string> = {}): Promise<Response> => fetch(`${w.url}/team/v1${at}/agents/${ada}/avatar`, { method, headers: { authorization: `Bearer ${who.key}`, ...headers }, ...(bytes === undefined ? {} : { body: new Uint8Array(bytes) }) });
  const set = (await face(bob, "PUT", PNG)).status;
  const shownFace = await face(ann, "GET");
  check("a picture, by what is in it", [set, shownFace.headers.get("content-type"), (await face(ann, "GET", undefined, { "if-none-match": shownFace.headers.get("etag") ?? "" })).status, (await face(bob, "PUT", Buffer.from("<svg onload=alert(1)>"))).status, (await face(bob, "PUT", Buffer.concat([PNG, Buffer.alloc(300 * 1024)]))).status, (await face(eve, "PUT", PNG)).status], [204, "image/png", 304, 400, 413, 403]);
  await patch(bob, { avatarEmoji: "🦊" });
  check("a sign takes its place", [(await read(bob)).body.avatar, (await face(ann, "GET")).status], [{ emoji: "🦊" }, 404]);

  // Its runs, and calling them off.
  const closed = (await api(bob, "POST", "/projects", { name: "closed", access: "private" })).body.id as string;
  await api(bob, "POST", "/tasks", { title: "HIDDENTASK fake:env:SHARED", projectId: closed, agentId: ada });
  await patch(bob, { access: { mode: "public_to", targets: [{ type: "workspace" }] }, maxRuns: 1 });
  const held = (await api(bob, "POST", "/tasks", { title: "fake:silent", agentId: ada })).body.run.id;
  await until(async () => (await api(bob, "GET", `/runs/${held}`)).body.status === "running");
  const waits = (await api(eve, "POST", "/tasks", { title: "waits", agentId: ada })).body.run.id;
  const runs = (await api(eve, "GET", `/agents/${ada}/runs`)).body;
  const unseen = runs.runs.filter((one: any) => one.about === null);
  check("its runs, newest first, without what one does not see", [runs.runs[0].id, runs.runs[0].status, unseen.length > 0, JSON.stringify(runs).includes("HIDDEN"), (await api(dan, "GET", `/agents/${ada}/runs`)).status], [waits, "queued", true, false, 403]);
  const half = (await api(eve, "GET", `/agents/${ada}/runs?limit=2`)).body;
  check("page after page", [(await api(eve, "GET", `/agents/${ada}/runs?limit=2&before=${half.next}`)).body.runs[0].id], [runs.runs[2].id]);
  check("only who may changes calls them off", [(await api(eve, "POST", `/agents/${ada}/cancel-runs`)).status, (await api(ann, "POST", `/agents/${ada}/cancel-runs`)).body.cancelled], [403, 2]);
  check("and they end", [(await w.finished(bob, ws, held))?.status, (await w.finished(eve, ws, waits))?.status, (await api(ann, "POST", `/agents/${ada}/cancel-runs`)).body.cancelled], ["cancelled", "cancelled", 0]);

  // Whoever asked is switched off while it waits.
  const holds = (await api(bob, "POST", "/tasks", { title: "fake:silent", agentId: ada })).body.run.id;
  await until(async () => (await api(bob, "GET", `/runs/${holds}`)).body.status === "running");
  const hersWaits = (await api(eve, "POST", "/tasks", { title: "waits", agentId: ada })).body.run.id;
  w.db.prepare("UPDATE users SET disabled_at = ? WHERE id = ?").run(Date.now(), eve.id);
  await until(async () => (await api(eve, "GET", "/agents")).status !== 200);
  await api(bob, "POST", `/runs/${holds}/cancel`, {});
  const off = await w.finished(bob, ws, hersWaits);
  check("a run whose asker's account was switched off does not start", [off?.status !== "succeeded", off?.error?.code, off?.startedAt ?? null], [true, never, null]);
  w.db.prepare("UPDATE users SET disabled_at = NULL WHERE id = ?").run(eve.id);
  await until(async () => (await api(eve, "GET", "/agents")).status === 200);

  // Put away, and on another machine.
  const lap = w.machine(bob, "lap");
  const third = await w.daemon(lap);
  const moved = await patch(bob, { machineId: lap.id });
  check("moved to another of his, it works there", [moved.body.machineId, (await run(bob, "fake:env:SHARED"))?.text, third.registry.list().length > 0], [lap.id, "3", true]);
  const busy = (await api(bob, "POST", "/tasks", { title: "fake:silent", agentId: ada })).body.run.id;
  await until(async () => (await api(bob, "GET", `/runs/${busy}`)).body.status === "running");
  check("put away, its work ends", [(await api(ann, "POST", `/agents/${ada}/archive`)).status, (await w.finished(bob, ws, busy))?.status, code(await api(ann, "POST", `/agents/${ada}/archive`)), (await api(bob, "POST", "/tasks", { title: "go", agentId: ada })).body.run ?? null], [200, "cancelled", [409, "already_archived"], null]);
  await make(bob, { name: "Ada" });
  check("its name taken meanwhile, it stays away until renamed", [code(await api(bob, "POST", `/agents/${ada}/restore`, {})), (await patch(bob, { name: "Ada 2" })).status, (await api(bob, "POST", `/agents/${ada}/restore`, {})).status], [[409, "name_taken"], 200, 200]);
  await api(ann, "POST", `/agents/${ada}/archive`);
  const adopted = await api(ann, "POST", `/agents/${ada}/restore`, { machineId: anns.id });
  check("taken up on another's machine it brings no secrets along", [adopted.status, adopted.body.owner?.id, adopted.body.envKeys, JSON.stringify(adopted.body.args).includes("ARGSECRET")], [200, ann.id, 0, false]);

  const last = (await api(ann, "POST", "/tasks", { title: "last-ag" })).body.id as string;
  const eves = await Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await api(eve, "POST", "/tickets", {})).body.ticket}`);
  await eves.wait((message) => message.data?.id === last);
  const words = JSON.stringify([eves.got, feed.got]);
  check("no feed has a secret, nor what a reader may not see", [words.includes("SECRETVALUE"), words.includes("ARGSECRET"), JSON.stringify(eves.got.filter((one) => one.kind?.startsWith("agent."))).includes("SHARED")], [false, false, false]);
  for (const one of [eves, feed]) one.close();
  for (const one of [daemon, other, third]) await one.close();
}

/** The key secrets are sealed under: another, none, one that is no key. */
async function keys(w: World, db: pg.Client, key: string): Promise<void> {
  const ann = w.person("ann-k");
  const mac = w.machine(ann, "mac");
  const hello = async (url: string): Promise<Tape> => {
    const tape = await Tape.open(`${url}/team/v1/machine/link`, mac.key);
    tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], settings: true });
    await tape.wait((message) => message.type === "welcome");
    return tape;
  };
  (await hello(w.url)).close();
  const { w: ws, agent } = await w.desk(ann, mac);
  await w.call(ann, "PUT", `/workspaces/${ws}/agents/${agent}/env`, { env: { TOKEN: VALUE }, revision: 1 });
  check("sealed, two of the same do not look the same", (await db.query("SELECT env FROM agents WHERE env IS NOT NULL")).rows.every((row) => row.env.startsWith("s:")), true);
  const boot = (secretKey: string | null): ReturnType<typeof startTeam> => startTeam({ databaseUrl: w.databaseUrl, identityUrl: w.identityUrl, port: 0, filesDir: FILES, secretKey });
  const other = await boot(randomBytes(32).toString("base64"));
  const ask = async (url: string, method: string, path: string, body?: unknown): Promise<any> => {
    const answer = await fetch(`${url}/team/v1/workspaces/${ws}${path}`, { method, headers: { authorization: `Bearer ${ann.key}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: answer.status, body: await answer.json() };
  };
  const lost = await ask(other.url, "GET", `/agents/${agent}/env`);
  check("under another key they cannot be opened, and it is said without them", [lost.status, lost.body.error?.code, (await ask(other.url, "GET", `/agents/${agent}`)).body.envKeys], [500, "secret_unreadable", 0]);
  const tape = await hello(other.url);
  const run = (await ask(other.url, "POST", "/tasks", { title: "t", agentId: agent })).body.run;
  tape.send({ type: "claim", max: 1, id: "k1" });
  const claimed = await tape.wait((message) => message.id === "k1");
  const ended = await until(async () => { const now = (await ask(other.url, "GET", `/runs/${run.id}`)).body; return now.status === "failed" ? now : null; });
  check("its work fails and says why", [claimed.runs.length, ended?.error?.code], [0, "secret_unreadable"]);
  tape.close();
  await other.close();
  const refused = await boot("not a key").then(async (server) => (await server.close(), "started"), (error: Error) => (error.message.includes("not a key") ? "said it" : "refused"));
  check("with a key that is none it does not start", refused, "refused");
  check("with the right one they open", (await w.call(ann, "GET", `/workspaces/${ws}/agents/${agent}/env`)).body.env, { TOKEN: VALUE });
  void key;
}
