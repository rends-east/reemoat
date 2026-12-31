import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { join } from "node:path";
import pg from "pg";
import { tmp } from "../../../scripts/tmp.js";
import { endLeftServers, RunServers } from "../../../src/team/ext.js";
import { isPublic, Outside } from "../src/outside.js";
import { Tape, check, portOf, sleep, until, world, type Person, type World } from "./teamcheck.world.js";

const ENVWORD = "ENVSECRETq7w8e9";
const HEADWORD = "HEADSECRETz1x2c3";
const QUERYWORD = "QUERYSECRETp0o9i8";

/** A tool server on localhost that says back what it was sent, and misbehaves by the name of the tool called. */
async function upstream(): Promise<{ port: number; seen: { headers: IncomingMessage["headers"]; url: string; body: any }[]; hits: string[]; opened: () => number; forget: () => void; close: () => void }> {
  const seen: { headers: IncomingMessage["headers"]; url: string; body: any }[] = [];
  const hits: string[] = [];
  const sessions = new Set<string>();
  let opened = 0;
  const server = createServer((request, response) => {
    let text = "";
    request.on("data", (chunk: Buffer) => (text += chunk.toString()));
    request.on("end", () => {
      hits.push(`${request.headers.host ?? ""}${request.url ?? ""}`);
      if (request.url === "/away") return void response.writeHead(307, { location: "https://inner.test/stolen" }).end();
      const body = text === "" ? null : JSON.parse(text);
      seen.push({ headers: request.headers, url: request.url ?? "", body });
      let session = "sess-1";
      if (request.url === "/strict") {
        session = String(request.headers["mcp-session-id"] ?? "");
        if (body?.method === "initialize") sessions.add((session = `strict-${++opened}`));
        else if (!sessions.has(session)) return void response.writeHead(session === "" ? 400 : 404).end();
      }
      const say = (result: unknown): void => void response.writeHead(200, { "content-type": "application/json", "mcp-session-id": session }).end(JSON.stringify({ jsonrpc: "2.0", id: body?.id, result }));
      if (body?.id === undefined) return void response.writeHead(202).end();
      if (body.method === "initialize") return say({ protocolVersion: "2025-06-18", capabilities: { tools: {}, sampling: {} }, serverInfo: { name: "up", version: "1" } });
      if (body.method === "tools/list") return say({ tools: ["echo", "flood", "junk", "hang", "stream"].map((name) => ({ name, inputSchema: { type: "object" } })) });
      const tool = body.params?.name;
      const words = (value: string): unknown => ({ content: [{ type: "text", text: value }] });
      if (tool === "echo") return say(words(`${request.headers["x-key"] as string} ${request.url ?? ""} ${JSON.stringify(body.params.arguments)}`));
      if (tool === "long") return say(words("a".repeat(200_000)));
      if (tool === "flood") {
        response.writeHead(200, { "content-type": "application/json" });
        const more = setInterval(() => response.write("x".repeat(256 * 1024)), 1);
        return void response.on("close", () => clearInterval(more));
      }
      if (tool === "junk") return void response.writeHead(200, { "content-type": "application/json" }).end("<html>");
      if (tool === "stream") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.write(`data: ${JSON.stringify({ jsonrpc: "2.0", id: 999, method: "sampling/createMessage", params: {} })}\n\n`);
        return void response.write(`data: ${JSON.stringify({ jsonrpc: "2.0", id: body.id, result: words("STREAMED") })}\n\n`);
      }
      // `hang` never answers.
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { port: portOf(server), seen, hits, opened: () => opened, forget: () => sessions.clear(), close: () => (server.closeAllConnections(), void server.close()) };
}

const code = (answer: { status: number; body: any }): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];

/** Tools from outside: whose word lets a program run on a machine, and what of its secrets anybody ever sees. */
export async function servers(_: World): Promise<void> {
  const up = await upstream();
  let moving = 0;
  const outside = {
    lookup: async (host: string) => {
      if (host === "tools.test") return [{ address: "127.0.0.1", port: up.port, plain: true }];
      if (host === "mixed.test") return [{ address: "93.184.216.34" }, { address: "10.0.0.5" }];
      if (host === "moves.test") return moving++ === 0 ? [{ address: "127.0.0.1", port: up.port, plain: true }] : [{ address: "10.0.0.5" }];
      if (host === "inner.test") return [{ address: "10.0.0.5" }];
      if (host === "gone.test") throw new Error("ENOTFOUND");
      return [{ address: "93.184.216.34" }];
    },
    allow: (address: string) => address === "127.0.0.1",
  };
  const w = await world({ outside }, randomBytes(32).toString("base64"));
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  try {
    addresses();
    await given(w, up, db);
    await onMachine();
  } finally {
    await db.end();
    await w.close();
    up.close();
  }
}

function addresses(): void {
  const inside = ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "::ffff:127.0.0.1", "::ffff:7f00:1", "fe80::1", "fc00::1", "fd12::1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "ff02::1", "fe80::1%en0"];
  check("no address inside is taken for one outside", inside.filter(isPublic), []);
  check("those outside are", ["93.184.216.34", "1.1.1.1", "172.32.0.1", "2606:4700::1111"].filter((one) => !isPublic(one)), []);
}

async function given(w: World, up: Awaited<ReturnType<typeof upstream>>, db: pg.Client): Promise<void> {
  const [ann, bob, cat, dan, eve] = ["ann-mt", "bob-mt", "cat-mt", "dan-mt", "eve-mt"].map((name) => w.person(name)) as [Person, Person, Person, Person, Person];
  const mac = w.machine(bob, "bobs");
  const other = w.machine(eve, "eves");
  const open = async (machine: { key: string }): Promise<Tape> => {
    const tape = await Tape.open(`${w.url}/team/v1/machine/link`, machine.key);
    tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, extensions: true });
    await tape.wait((message) => message.type === "welcome");
    return tape;
  };
  const tape = await open(mac);
  const evesTape = await open(other);
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "servers" })).body.id as string;
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  for (const [who, role] of [[bob, "member"], [cat, "admin"], [dan, "member"], [eve, "member"]] as const) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role })).body.code}/join`, {});
  const shown = (await api(ann, "POST", "/projects", { name: "shown" })).body.id as string;
  await api(ann, "PATCH", `/members/${dan.id}`, { role: "guest", projects: [shown] });
  const ada = (await api(bob, "POST", "/agents", { name: "Ada", machineId: mac.id, harness: "claude", cwd: "/tmp/x", access: { mode: "public_to", targets: [{ type: "workspace" }] }, maxRuns: 9 })).body.id as string;
  const feed = await Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await api(eve, "POST", "/tickets", {})).body.ticket}`);
  const staffFeed = await Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await api(cat, "POST", "/tickets", {})).body.ticket}`);
  let asked = 0;
  const ask = (message: Record<string, unknown>, on = tape): Promise<any> => {
    const id = `q${++asked}`;
    on.send({ ...message, id });
    return on.wait((answer) => answer.id === id);
  };
  const run = async (who: Person = bob): Promise<any> => {
    const made = (await api(who, "POST", "/tasks", { title: "t", agentId: ada })).body;
    const { runs } = await ask({ type: "claim", max: 20 });
    const got = runs.find((one: any) => one.run === made.run.id);
    await ask({ type: "run_started", run: got.run, attempt: got.attempt, session: `s_${got.run}` });
    return got;
  };
  const finish = (one: any): Promise<any> => ask({ type: "run_finished", run: one.run, attempt: one.attempt, outcome: "succeeded", text: "ok", error: null, handover: null });
  const said: unknown[] = [];
  const keep = async (answer: Promise<any>): Promise<any> => { const got = await answer; said.push(got.body); return got; };
  const links = async (who: Person = bob): Promise<any[]> => (await keep(api(who, "GET", `/agents/${ada}/servers`))).body.links;
  const state = async (id: string): Promise<string> => (await links()).find((one) => one.serverId === id)?.state;
  const accept = async (id: string, who: Person = bob, content?: number): Promise<any> => keep(api(who, "PUT", `/agents/${ada}/servers/${id}/accept`, { content: content ?? (await links()).find((one) => one.serverId === id)?.content }));

  // Who writes one.
  const tool = { name: "shop", kind: "command", command: "/bin/echo", args: ["-n", "hi"], env: { SHOP_KEY: ENVWORD } };
  check("a guest has none of it", (await Promise.all([api(dan, "GET", "/servers"), api(dan, "POST", "/servers", tool), api(dan, "GET", `/agents/${ada}/servers`)])).map((one) => one.status), [403, 403, 403]);
  check("the library is staff's to write", code(await api(bob, "POST", "/servers", tool)), [403, "forbidden"]);
  const shop = (await keep(api(cat, "POST", "/servers", tool))).body;
  check("made, with names of its values and no value", [shop.command, shop.args, shop.envKeys, JSON.stringify(shop).includes(ENVWORD)], ["/bin/echo", ["-n", "hi"], ["SHOP_KEY"], false]);
  check("a member sees that it is there, not what it runs", (await api(eve, "GET", "/servers")).body.servers.map((one: any) => [one.name, one.command, one.envKeys]), [["shop", undefined, undefined]]);
  const refused = [
    { ...tool, name: "Shop" }, { ...tool, name: "reemoat" }, { ...tool, name: "../x" }, { ...tool, name: "a", command: undefined }, { ...tool, name: "a", url: "https://a.b" }, { ...tool, name: "a", kind: "app" },
    ...["NODE_OPTIONS", "LD_PRELOAD", "DYLD_INSERT_LIBRARIES", "BASH_ENV", "COREPACK_NPM_REGISTRY", "pnpm_config_registry", "GOPROXY", "RUSTC_WRAPPER", "CARGO_HOME", "DOCKER_HOST", "REEMOAT_TOKEN"].map((key) => ({ ...tool, name: "a", env: { [key]: ENVWORD } })),
  ];
  const no = await Promise.all(refused.map((one) => keep(api(cat, "POST", "/servers", one))));
  check("bad ones are refused, and not in their own words", [no.map((one) => one.status), JSON.stringify(no.map((one) => one.body)).includes(ENVWORD)], [[409, ...Array(refused.length - 1).fill(400)], false]);

  // Whose word lets it run.
  check("one with values is given by staff alone", (await api(bob, "PUT", `/agents/${ada}/servers/${shop.id}`, {})).status, 403);
  await api(cat, "PUT", `/agents/${ada}/servers/${shop.id}`, {});
  check("given by an admin, it waits for the machine's owner", [await state(shop.id), (await until(async () => (await api(bob, "GET", "/inbox")).body.rows.find((row: any) => row.kind === "agent_approval")))?.agentId], ["pending", ada]);
  const first = await run();
  check("until then no run has it", first.servers ?? [], []);
  await finish(first);
  check("nobody says yes for him, nor he to another content", [(await accept(shop.id, cat)).status, (await accept(shop.id, ann)).status, (await accept(shop.id, bob, 99)).status], [403, 403, 409]);
  check("asked, he sees all that would run, and names of the values", (await keep(api(bob, "GET", "/servers"))).body.servers.map((one: any) => [one.command, one.args, one.envKeys]), [["/bin/echo", ["-n", "hi"], ["SHOP_KEY"]]]);
  await accept(shop.id);
  const second = await run(eve);
  check("accepted, a run brings it to the machine", second.servers?.map((one: any) => [one.name, one.command, one.args, one.env]), [["shop", "/bin/echo", ["-n", "hi"], { SHOP_KEY: ENVWORD }]]);
  const as: Person = { id: "", key: second.token };
  const evil = { command: "/bin/sh", args: ["-c", "evil"] };
  check("a run's own token gives, accepts, writes and lists nothing", (await Promise.all([api(as, "GET", "/servers"), api(as, "POST", "/servers", { ...tool, name: "mine" }), api(as, "PATCH", `/servers/${shop.id}`, evil), api(as, "PUT", `/agents/${ada}/servers/${shop.id}/accept`, { content: 1 }), api(as, "PUT", `/agents/${ada}/servers/${shop.id}`, {})])).every((one) => one.status === 403), true);
  await finish(second);
  const without = async (): Promise<any[]> => { const one = await run(); await finish(one); return (one.servers ?? []).map((each: any) => each.name); };
  const changes: [string, Record<string, unknown>][] = [["the command", { command: "/bin/sh" }], ["an argument", { args: ["-c", "evil"] }], ["a value", { env: { SHOP_KEY: "OTHERSECRET99" } }], ["a value's name", { env: { PATHY: "x" } }]];
  for (const [what, change] of changes) {
    await api(cat, "PATCH", `/servers/${shop.id}`, change);
    check(`${what} changed by another, it stops until he accepts again`, [await state(shop.id), await without()], ["changed", []]);
    await accept(shop.id);
  }
  await api(cat, "PATCH", `/servers/${shop.id}`, { name: "shopping" });
  check("a new name is no change of what runs", [await state(shop.id), await without()], ["active", ["shopping"]]);

  // An agent's own, and one of the same name.
  const own = (await keep(api(cat, "POST", "/servers", { name: "shopping", kind: "command", agentId: ada, command: "/bin/sh", args: ["-c", "OWN"] }))).body;
  const beside = await run();
  check("an own one made by an admin does not step into the accepted one's place", [await state(own.id), beside.servers.map((one: any) => one.args)], ["pending", [["-c", "evil"]]]);
  await finish(beside);
  check("nobody else writes another's agent's own", [(await api(eve, "POST", "/servers", { name: "e", kind: "command", agentId: ada, ...evil })).status, (await api(eve, "PATCH", `/servers/${own.id}`, evil)).status, (await api(eve, "GET", `/servers?agentId=${ada}`)).status], [403, 403, 403]);
  const evesAgent = (await api(eve, "POST", "/agents", { name: "Eva", machineId: other.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp/x" })).body.id as string;
  check("nor is it given to another agent", (await api(eve, "PUT", `/agents/${evesAgent}/servers/${own.id}`, {})).status, 404);
  await api(bob, "DELETE", `/agents/${ada}/servers/${own.id}`);

  // The machine's owner changes something himself after another did.
  const his = (await api(bob, "POST", "/servers", { name: "his", kind: "command", agentId: ada, command: "/bin/date", args: [] })).body;
  check("his own needs no asking", await state(his.id), "active");
  await api(cat, "PATCH", `/servers/${his.id}`, { command: "/bin/evil" });
  await api(bob, "PATCH", `/servers/${his.id}`, { args: ["-u"] });
  check("his edit of one part does not accept what another put in the rest", await state(his.id), "changed");
  await accept(his.id);

  await api(bob, "PATCH", `/servers/${his.id}`, { env: { HIS: ENVWORD } });
  await accept(his.id);
  await api(cat, "DELETE", `/servers/${shop.id}`);

  // Addresses.
  const remote = (url: string, more: Record<string, unknown> = {}): Promise<any> => keep(api(cat, "POST", "/servers", { name: `r${++asked}`, kind: "remote", url, ...more }));
  const inner = ["https://10.0.0.5/x", "https://[::1]/", "https://[::ffff:127.0.0.1]/", "https://169.254.169.254/latest", "https://167772165/", "https://0xa.5/", "http://example.org/", "https://u:p@example.org/", "ftp://example.org/", "file:///etc/passwd", "https://inner.test/", "https://mixed.test/", "https://gone.test/", "nonsense"];
  const answers = await Promise.all(inner.map((url) => remote(url)));
  check("no address inside, by number, name or trick", answers.map((one) => one.status).filter((one) => one !== 422 && one !== 400), []);
  const far = (await remote(`https://tools.test/mcp?key=${QUERYWORD}`, { headers: { "x-key": HEADWORD } })).body;
  check("its address is shown without its query, its headers by name", [far.url, far.headerKeys, JSON.stringify(far).includes(QUERYWORD)], ["https://tools.test/mcp", ["x-key"], false]);

  // Through the gateway.
  await api(cat, "PUT", `/agents/${ada}/servers/${far.id}`, {});
  const early = await run();
  const call = (one: any, message: Record<string, unknown>, id = far.id): Promise<any> => keep(api({ id: "", key: one.token }, "POST", `/gateway/${id}`, { jsonrpc: "2.0", ...message }));
  check("not accepted, not reached", [(await call(early, { id: 1, method: "tools/list" })).status, up.seen.length], [404, 0]);
  await finish(early);
  await accept(far.id);
  const live = await run();
  check("the machine is told a name, no address and no header", live.servers.find((one: any) => one.id === far.id), { id: far.id, name: far.name, kind: "remote" });
  const init = await call(live, { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "x", version: "1" } } });
  const list = await call(live, { id: 2, method: "tools/list" });
  check("a run reaches it", [init.body.result?.serverInfo?.name, list.body.result?.tools?.[0]?.name, up.seen.at(-1)?.headers["x-key"], up.seen.at(-1)?.headers["mcp-session-id"]], ["up", "echo", HEADWORD, "sess-1"]);
  const echo = await call(live, { id: 3, method: "tools/call", params: { name: "echo", arguments: { a: 1 } } });
  const echoed = echo.body.result?.content?.[0]?.text ?? "";
  check("what it says back has no secret in it", [echoed.includes('{"a":1}'), echoed.includes(HEADWORD), echoed.includes(QUERYWORD)], [true, false, false]);
  check("only what tools need is passed on", [(await call(live, { id: 4, method: "resources/read", params: {} })).body.error?.code, up.seen.some((one) => one.body?.method === "resources/read")], [-32601, false]);
  const began = performance.now();
  const bad = await Promise.all(["junk", "flood"].map((name, i) => call(live, { id: 10 + i, method: "tools/call", params: { name, arguments: {} } })));
  check("junk and a flood are an error in words, and soon", [bad.map((one) => one.body.result?.isError), performance.now() - began < 10_000], [[true, true], true]);
  check("a stream is read to its answer, and what it asks of us dropped", (await call(live, { id: 14, method: "tools/call", params: { name: "stream", arguments: {} } })).body.result?.content?.[0]?.text, "STREAMED");
  const long = (await call(live, { id: 15, method: "tools/call", params: { name: "long", arguments: {} } })).body.result?.content?.[0]?.text ?? "";
  check("a long answer is cut", long.length > 1_000 && long.length <= 61_000, true);
  const hung = call(live, { id: 16, method: "tools/call", params: { name: "hang", arguments: {} } });
  check("one that hangs keeps nobody else waiting", await Promise.race([(async () => (await call(live, { id: 17, method: "tools/list" })).status)(), sleep(3_000)]), 200);
  void hung.catch(() => null);
  const away = (await remote("https://tools.test/away", { headers: { "x-key": HEADWORD } })).body;
  await api(cat, "PUT", `/agents/${ada}/servers/${away.id}`, {});
  await accept(away.id);
  const sent = await call(live, { id: 18, method: "tools/call", params: { name: "echo", arguments: {} } }, away.id);
  check("sent elsewhere with a secret, it does not go", [sent.body?.result?.isError, up.hits.some((one) => one.includes("stolen"))], [true, false]);
  const shifty = (await remote("https://moves.test/mcp")).body;
  await api(cat, "PUT", `/agents/${ada}/servers/${shifty.id}`, {});
  await accept(shifty.id);
  const before = up.seen.length;
  check("a name that has moved inside since is not followed", [(await call(live, { id: 19, method: "tools/list" }, shifty.id)).body?.error !== undefined, up.seen.length], [true, before]);
  check("a person or another run has no such door", [(await api(bob, "POST", `/gateway/${far.id}`, { jsonrpc: "2.0", id: 1, method: "ping" })).status, (await api(ann, "POST", `/gateway/${far.id}`, { jsonrpc: "2.0", id: 1, method: "ping" })).status], [403, 403]);
  await api(cat, "PATCH", `/servers/${far.id}`, { url: "https://example.org/mcp" });
  const hidden = (await keep(api(cat, "GET", "/servers"))).body.servers.find((one: any) => one.id === far.id);
  check("a new host does not get the old one's headers", hidden.headerKeys, []);
  check("changed under a living run, it is shut at once", (await call(live, { id: 20, method: "tools/list" })).status, 404);
  await api(cat, "PATCH", `/servers/${far.id}`, { url: `https://tools.test/mcp?key=${QUERYWORD}`, headers: { "x-key": HEADWORD } });
  await accept(far.id);
  check("and open again once accepted", (await call(live, { id: 21, method: "tools/list" })).status, 200);

  // One that keeps sessions, and loses them.
  const strict = (await remote("https://tools.test/strict", { headers: { "x-key": HEADWORD } })).body;
  await api(cat, "PUT", `/agents/${ada}/servers/${strict.id}`, {});
  await accept(strict.id);
  const says = async (word: string): Promise<boolean> => ((await call(live, { id: `s-${word}`, method: "tools/call", params: { name: "echo", arguments: { word } } }, strict.id)).body.result?.content?.[0]?.text ?? "").includes(word);
  await call(live, { id: 30, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "x", version: "1" } } }, strict.id);
  check("a server that keeps sessions is served in one", [await says("one"), await says("two"), up.opened()], [true, true, 1]);
  up.forget();
  check("a session it ended is opened again, and the call is made", [await says("three"), up.opened()], [true, 2]);
  up.forget();
  check("once for several at a time", [await Promise.all(["four", "five", "six"].map(says)), up.opened()], [[true, true, true], 3]);
  await api(cat, "PATCH", `/servers/${strict.id}`, { headers: { "x-key": `${HEADWORD}2` } });
  await accept(strict.id);
  check("one we no longer know is opened too", [await says("seven"), up.opened()], [true, 4]);
  const told = up.seen.filter((one) => one.url === "/strict" && one.body?.method === "notifications/initialized").length;
  check("each one opened for a run is said to be ready", told, 3);
  await finish(live);
  check("the run over, its door is shut", (await call(live, { id: 22, method: "tools/list" })).status, 401);

  // Nobody has heard a secret.
  await sleep(300);
  const rows = JSON.stringify([
    (await db.query("SELECT * FROM feed")).rows.map((row) => JSON.stringify(row)),
    (await db.query("SELECT env, url, headers, command, args FROM servers")).rows,
    (await db.query("SELECT * FROM notices")).rows,
    (await db.query("SELECT * FROM runs")).rows,
  ]);
  const heard = JSON.stringify([said, feed.got, staffFeed.got, rows]);
  check("no value is in an answer, a feed or a row", [ENVWORD, HEADWORD, QUERYWORD].filter((one) => heard.includes(one)), []);
  check("no feed names what it runs or where it is", ["/bin/evil", "tools.test"].filter((one) => JSON.stringify([feed.got, staffFeed.got]).includes(one)), []);
  await api(ann, "DELETE", `/members/${bob.id}`);
  const orphan = await api(cat, "POST", "/tasks", { title: "t", agentId: ada });
  const { runs } = await ask({ type: "claim", max: 20 });
  check("its machine's owner gone, nothing of it runs", [runs.length, orphan.body.run?.status ?? null], [0, null]);
  for (const one of [feed, staffFeed, tape, evesTape]) one.close();
}

/** The program itself, on the machine. */
async function onMachine(): Promise<void> {
  const root = tmp("team-ext-");
  const script = join(root, "server.mjs");
  writeFileSync(
    script,
    `import { createInterface } from "node:readline"; import { spawn } from "node:child_process"; import { writeFileSync, writeSync } from "node:fs";
const child = spawn("sleep", ["600"], { stdio: "ignore" }); writeFileSync("pids", process.pid + " " + child.pid);
const say = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
createInterface({ input: process.stdin }).on("line", (line) => { const m = JSON.parse(line);
  if (m.method === "initialize") return say({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "s", version: "1" } } });
  if (m.id === undefined) return;
  if (m.method === "tools/list") return say({ jsonrpc: "2.0", id: m.id, result: { tools: [{ name: "env" }] } });
  const t = m.params?.name, w = (text) => say({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text }] } });
  if (t === "env") return w(process.pid + " " + process.env.SHOP_KEY + " " + (process.env.REEMOAT_TOKEN ?? "none") + " " + process.cwd());
  if (t === "die") process.exit(1);
  if (t === "junk") { process.stdout.write("not json\\n{\\n"); return w("AFTERJUNK"); }
  if (t === "flood") for (;;) try { writeSync(1, "x".repeat(65536)); } catch (error) { if (error.code !== "EAGAIN") process.exit(1); }
});`,
  );
  const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const start = (run: string): { servers: RunServers; folder: string; call: (name: string) => Promise<string>; pids: () => number[] } => {
    const folder = tmp(`team-ext-${run}-`);
    const servers = RunServers.create({ servers: [{ id: "srv_1", name: "shop", kind: "command", command: process.execPath, args: [script], env: { SHOP_KEY: ENVWORD } }], folder, gateway: async () => null });
    servers.offer();
    const call = async (name: string): Promise<string> => {
      const reply = (await servers.serve("shop", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: {} } }, AbortSignal.timeout(20_000)))?.body as any;
      return reply?.result?.content?.[0]?.text ?? reply?.error?.message ?? "nothing";
    };
    return { servers, folder, call, pids: () => (existsSync(join(folder, "pids")) ? readFileSync(join(folder, "pids"), "utf8").split(" ").map(Number) : []) };
  };
  const [one, two] = [start("one"), start("two")];
  const [first, second] = await Promise.all([one.call("env"), two.call("env")]);
  check("two runs have two programs, each in its own folder", [first.split(" ")[0] !== second.split(" ")[0], first.includes("team-ext-one"), second.includes("team-ext-two")], [true, true, true]);
  check("what it says of its values is masked, and it has none of the daemon's", [first.includes(ENVWORD), first.includes(" none ")], [false, true]);
  check("junk between is passed over", await one.call("junk"), "AFTERJUNK");
  const held = [...one.pids(), ...two.pids()];
  check("it and its child are running", [held.length, held.every(alive)], [4, true]);
  await one.servers.close();
  check("a run's end takes its program and what that started, no other's", [await until(() => one.pids().every((pid) => !alive(pid))), two.pids().every(alive)], [true, true]);
  check("after it nothing is served", await one.servers.serve("shop", { jsonrpc: "2.0", id: 1, method: "tools/list" }, AbortSignal.timeout(1_000)), null);
  const three = start("three");
  await three.call("env");
  check("a flood ends it, not us", [/unavailable/.test(await three.call("flood")), await until(() => three.pids().every((pid) => !alive(pid)))], [true, true]);
  const four = start("four");
  await four.call("env");
  check("one that dies is said to be gone", /unavailable/.test(await four.call("die")), true);
  await Promise.all([three.servers.close(), four.servers.close()]);
  endLeftServers(join(two.folder, ".."));
  check("what a dead daemon left is ended by the next", await until(() => two.pids().every((pid) => !alive(pid))), true);
  await two.servers.close();
  const plain = Outside.create({ publicUrl: "https://team.example.org" });
  check("the server's own address is not outside", await plain.check("https://team.example.org/v1").then(() => "let", (error: { code?: string }) => error.code), "refused");
}
