import { createHash, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import pg from "pg";
import { Tape, check, portOf, sleep, until, world, type Person, type World } from "./teamcheck.world.js";

const CLIENTWORD = "CLIENTSECRETk2j3";
const TOOLS = ["search_issues", "create_issue", "send_message", "delete_issue", "share_document", "frobnicate"];

interface Grant {
  challenge: string;
  redirect: string;
  resource: string | null;
  client: string;
}

/** A tool server and the place people sign in to it, on localhost, under two names. */
export async function provider(): Promise<{
  port: number;
  hits: string[];
  calls: { tool: string; token: string }[];
  words: string[];
  refreshes: () => number;
  approve: (url: string) => URLSearchParams;
  stale: () => void;
  refuse: (on: boolean) => void;
  /** What the next refreshes are answered instead; null for as usual. */
  answer: (said: { status: number; error?: string } | null) => void;
  revoked: string[];
  close: () => void;
}> {
  const hits: string[] = [];
  const calls: { tool: string; token: string }[] = [];
  const words: string[] = [];
  const revoked: string[] = [];
  const codes = new Map<string, Grant>();
  const access = new Set<string>();
  const refresh = new Set<string>();
  let refreshes = 0;
  let refusing = false;
  let instead: { status: number; error?: string } | null = null;
  const secret = (kind: string): string => {
    const made = `${kind}${randomBytes(12).toString("hex")}`;
    words.push(made);
    return made;
  };
  const server = createServer((request: IncomingMessage, response) => {
    let text = "";
    request.on("data", (chunk: Buffer) => (text += chunk.toString()));
    request.on("end", () => {
      const host = (request.headers.host ?? "").split(":")[0];
      const path = (request.url ?? "").split("?")[0]!;
      hits.push(`${request.method} ${host}${path}`);
      const say = (status: number, body: unknown, headers: Record<string, string> = {}): void => void response.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(body));
      if (host === "apps.test") {
        if (path.startsWith("/.well-known/oauth-protected-resource")) return say(200, { resource: "https://apps.test/mcp", authorization_servers: ["https://login.test"], scopes_supported: ["all"] });
        if (path !== "/mcp") return say(404, {});
        const token = (request.headers.authorization ?? "").replace(/^Bearer /, "");
        if (!access.has(token)) return say(401, { error: "invalid_token" }, { "www-authenticate": 'Bearer resource_metadata="https://apps.test/.well-known/oauth-protected-resource/mcp"' });
        const body = JSON.parse(text === "" ? "null" : text);
        if (body?.id === undefined) return void response.writeHead(202).end();
        const answer = (result: unknown): void => say(200, { jsonrpc: "2.0", id: body.id, result });
        if (body.method === "initialize") return answer({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "apps", version: "1" } });
        if (body.method === "tools/list") return answer({ tools: TOOLS.map((name) => ({ name, inputSchema: { type: "object" } })) });
        calls.push({ tool: body.params?.name, token });
        return answer({ content: [{ type: "text", text: `did ${body.params?.name as string} RESULTWORD` }] });
      }
      const issuer = "https://login.test";
      if (path === "/.well-known/oauth-authorization-server" || path === "/.well-known/openid-configuration")
        return say(200, { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, registration_endpoint: `${issuer}/register`, revocation_endpoint: `${issuer}/revoke`, response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"] });
      if (path === "/register") return say(201, { ...JSON.parse(text), client_id: "client-1" });
      const form = new URLSearchParams(text);
      if (path === "/revoke") {
        revoked.push(form.get("token") ?? "");
        return say(200, {});
      }
      if (path !== "/token") return say(404, {});
      const hand = (): void => {
        const pair = { a: secret("ACCESS"), r: secret("REFRESH") };
        access.add(pair.a);
        refresh.add(pair.r);
        say(200, { access_token: pair.a, refresh_token: pair.r, token_type: "Bearer", expires_in: 3600, scope: "all" });
      };
      if (form.get("grant_type") === "refresh_token") {
        refreshes += 1;
        const old = form.get("refresh_token") ?? "";
        if (instead !== null) return say(instead.status, instead.error === undefined ? {} : { error: instead.error });
        if (refusing || !refresh.delete(old)) return say(400, { error: "invalid_grant", error_description: `no ${old}` });
        return void setTimeout(hand, 100);
      }
      const grant = codes.get(form.get("code") ?? "");
      codes.delete(form.get("code") ?? "");
      const proof = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
      if (grant === undefined || grant.challenge !== proof || grant.redirect !== form.get("redirect_uri")) return say(400, { error: "invalid_grant" });
      return hand();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: portOf(server),
    hits,
    calls,
    words,
    revoked,
    refreshes: () => refreshes,
    approve: (url) => {
      const asked = new URL(url).searchParams;
      const code = secret("CODE");
      codes.set(code, { challenge: asked.get("code_challenge") ?? "", redirect: asked.get("redirect_uri") ?? "", resource: asked.get("resource"), client: asked.get("client_id") ?? "" });
      return new URLSearchParams({ code, state: asked.get("state") ?? "" });
    },
    stale: () => access.clear(),
    refuse: (on) => void (refusing = on),
    answer: (said) => void (instead = said),
    close: () => (server.closeAllConnections(), void server.close()),
  };
}

const code = (answer: { status: number; body: any }): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];

/** Apps people sign in to: whose account a run acts by, what it may do there, and that no key of it is ever seen. */
export async function apps(_: World): Promise<void> {
  const up = await provider();
  const outside = {
    lookup: async (host: string) => {
      if (host === "apps.test" || host === "login.test") return [{ address: "127.0.0.1", port: up.port, plain: true }];
      if (host === "inner.test") return [{ address: "10.0.0.5" }];
      return [{ address: "93.184.216.34" }];
    },
    allow: (address: string) => address === "127.0.0.1",
  };
  const w = await world({ outside, publicUrl: "https://team.example" }, randomBytes(32).toString("base64"));
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  try {
    await signedIn(w, up, db);
  } finally {
    await db.end();
    await w.close();
    up.close();
  }
}

async function signedIn(w: World, up: Awaited<ReturnType<typeof provider>>, db: pg.Client): Promise<void> {
  const [ann, bob, dan, eve, fay] = ["ann-ap", "bob-ap", "dan-ap", "eve-ap", "fay-ap"].map((name) => w.person(name)) as [Person, Person, Person, Person, Person];
  const mac = w.machine(bob, "bobs");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, extensions: true });
  await tape.wait((message) => message.type === "welcome");
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "apps" })).body.id as string;
  const at = `/workspaces/${ws}`;
  const said: unknown[] = [];
  const api = async (who: Person, method: string, path: string, body?: unknown): Promise<any> => {
    const got = await w.call(who, method, `${at}${path}`, body);
    if (!path.startsWith("/signins") && !path.endsWith("/signins")) said.push(got.body);
    return got;
  };
  for (const who of [bob, dan, eve, fay]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const shown = (await api(ann, "POST", "/projects", { name: "shown" })).body.id as string;
  await api(ann, "PATCH", `/members/${dan.id}`, { role: "guest", projects: [shown] });
  const ada = (await api(bob, "POST", "/agents", { name: "Ada", machineId: mac.id, harness: "claude", cwd: "/tmp/x", access: { mode: "public_to", targets: [{ type: "workspace" }] }, maxRuns: 40 })).body.id as string;
  const feeds = await Promise.all([bob, eve, dan].map(async (who) => Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await w.call(who, "POST", `${at}/tickets`, {})).body.ticket}`)));
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => {
    const id = `q${++asked}`;
    tape.send({ ...message, id });
    return tape.wait((answer) => answer.id === id);
  };
  const claim = async (id: string): Promise<any> => {
    const { runs } = await ask({ type: "claim", max: 20 });
    const got = runs.find((one: any) => one.run === id);
    if (got !== undefined) await ask({ type: "run_started", run: got.run, attempt: got.attempt, session: `s_${got.run}` });
    return got;
  };
  const run = async (who: Person): Promise<any> => {
    const made = (await api(who, "POST", "/tasks", { title: "t", agentId: ada })).body;
    return { ...(await claim(made.run.id)), task: made.task?.id ?? made.id };
  };
  const finish = (one: any): Promise<any> => ask({ type: "run_finished", run: one.run, attempt: one.attempt, outcome: "succeeded", text: "ok", error: null, handover: null });

  // The app.
  const app = { name: "issues", kind: "app", url: "https://apps.test/mcp" };
  check("only staff brings an app", code(await api(bob, "POST", "/servers", app)), [403, "forbidden"]);
  check("not one of an address inside", (await api(ann, "POST", "/servers", { ...app, url: "https://inner.test/mcp" })).status, 422);
  const made = await api(ann, "POST", "/servers", app);
  const id = made.body.id as string;
  const own = await api(ann, "POST", "/servers", { ...app, name: "other", clientId: "ours", clientSecret: CLIENTWORD });
  check("made, its secret not said again", [made.status, made.body.kind, own.status, JSON.stringify(own.body).includes(CLIENTWORD)], [201, "app", 201, false]);

  // Signing in.
  check("a guest signs in to nothing, a member not for the team", [code(await api(dan, "POST", `/servers/${id}/signins`, { scope: "personal" })), code(await api(bob, "POST", `/servers/${id}/signins`, { scope: "team" }))], [[403, "forbidden"], [403, "forbidden"]]);
  const begin = async (who: Person, scope = "personal", server = id, requestId?: string): Promise<{ id: string; url: string }> => {
    const got = await api(who, "POST", `/servers/${server}/signins`, { scope, requestId });
    return { id: got.body.signinId, url: got.body.url };
  };
  const back = async (query: URLSearchParams): Promise<{ status: number; state: string | null; code: string | null; to: string }> => {
    const answer = await fetch(`${w.url}/team/v1/oauth/callback?${query.toString()}`, { redirect: "manual" });
    const to = answer.headers.get("location") ?? "";
    const inside = new URLSearchParams((to.split("#")[1] ?? "").replace(/^[^?]*\?/, ""));
    return { status: answer.status, state: inside.get("state"), code: inside.get("code"), to };
  };
  const bobs = await begin(bob);
  const wanted = new URL(bobs.url);
  check("sent to sign in with a proof, a state and the app's own name", [wanted.origin, wanted.searchParams.get("code_challenge_method"), (wanted.searchParams.get("state") ?? "").length >= 22, wanted.searchParams.get("client_id"), wanted.searchParams.get("redirect_uri"), wanted.searchParams.get("resource")], ["https://login.test", "S256", true, "client-1", "https://team.example/team/v1/oauth/callback", "https://apps.test/mcp"]);
  const came = up.approve(bobs.url);
  const landed = await back(came);
  check("coming back keeps nothing, and hands the code to the page after the #", [landed.status, landed.state, landed.code, landed.to.split("#")[0]!.includes(came.get("code")!), (await api(bob, "GET", "/accounts")).body.accounts], [302, came.get("state"), came.get("code"), false, []]);
  const finishBy = (who: Person, signin: string, query: URLSearchParams): Promise<any> => api(who, "POST", `/signins/${signin}/finish`, { state: query.get("state"), code: query.get("code") });
  check("nobody else finishes it", (await finishBy(eve, bobs.id, came)).status, 403);
  const eves = await begin(eve);
  check("nor in another's sign-in, nor by another state", [(await finishBy(eve, eves.id, came)).status, (await finishBy(bob, bobs.id, new URLSearchParams({ state: "x".repeat(30), code: came.get("code")! }))).status], [400, 400]);
  const again = await begin(bob);
  const query = up.approve(again.url);
  const account = await finishBy(bob, again.id, query);
  check("the one who began it is signed in, once", [account.status < 300, account.body.scope, account.body.state, (await finishBy(bob, again.id, query)).status], [true, "personal", "active", 400]);
  const acct = account.body.id as string;
  check("it is his alone to see", [(await api(bob, "GET", "/accounts")).body.accounts.map((one: any) => one.id), (await api(eve, "GET", "/accounts")).body.accounts, (await api(ann, "GET", "/accounts")).body.accounts, (await api(dan, "GET", "/accounts")).status], [[acct], [], [], 403]);
  check("nor another's to change or end", [(await api(eve, "PATCH", `/accounts/${acct}`, { rules: {} })).status, (await api(ann, "DELETE", `/accounts/${acct}`)).status].every((status) => status === 403 || status === 404), true);

  // Given to an agent.
  const give = async (body: Record<string, unknown>): Promise<any> => api(bob, "PUT", `/agents/${ada}/servers/${id}`, body);
  check("its owner gives it to read", (await give({ scope: "personal", level: "read" })).status < 300, true);
  const first = await run(bob);
  const gate = (one: any, method: string, params: Record<string, unknown> = {}): Promise<any> => w.call({ key: one.token } as Person, "POST", `${at}/gateway/${id}`, { jsonrpc: "2.0", id: ++asked, method, params });
  const use = async (one: any, tool: string, args: Record<string, unknown> = {}): Promise<{ ok: boolean; text: string }> => {
    const got = await gate(one, "tools/call", { name: tool, arguments: args });
    said.push(got.body);
    const text = JSON.stringify(got.body?.result?.content ?? got.body?.error ?? got.body ?? null);
    return { ok: got.body?.result !== undefined && got.body.result.isError !== true, text };
  };
  const names = async (one: any): Promise<string[]> => ((await gate(one, "tools/list")).body?.result?.tools ?? []).map((tool: any) => tool.name);
  check("to read, only reading is shown and done", [await names(first), (await use(first, "search_issues", { q: "ARGWORD" })).ok, (await use(first, "create_issue")).ok, up.calls.map((one) => one.tool)], [["search_issues"], true, false, ["search_issues"]]);
  await give({ scope: "personal", level: "write" });
  check("allowed to write, all of it is there", (await names(first)).sort(), [...TOOLS].sort());
  await api(bob, "PATCH", `/accounts/${acct}`, { rules: { delete: "block", send: "block" } });
  check("what its person blocks is not done, what is not known counts as sending", [(await use(first, "create_issue")).ok, (await use(first, "delete_issue")).ok, (await use(first, "send_message")).ok, (await use(first, "frobnicate")).ok, (await names(first)).sort()], [true, false, false, false, ["create_issue", "search_issues", "share_document"]]);
  check("an archive is a deletion and a letter with addresses is sent", [(await use(first, "create_issue", { recipients: ["a@b.c"] })).ok, up.calls.filter((one) => one.tool === "create_issue").length], [false, 1]);

  // Whose account.
  const hers = await run(eve);
  const none = await use(hers, "search_issues");
  check("another's run does not act as him, and is told how to ask", [none.ok, none.text.includes("team_connect_request")], [false, true]);
  const request = (one: any, note?: string): Promise<any> => w.call({ key: one.token } as Person, "POST", `${at}/connect-requests`, { serverId: id, ...(note === undefined ? {} : { note }) });
  const wish = await request(hers, "to read the issues");
  check("it asks once however often it asks", [wish.status, (await request(hers)).body.id === wish.body.id], [201, true]);
  const rows = async (who: Person): Promise<any[]> => (await api(who, "GET", "/inbox")).body.rows.filter((row: any) => row.kind === "app_request" || row.type === "app_request" || JSON.stringify(row).includes("app_request"));
  check("only she is asked", [(await until(async () => ((await rows(eve)).length > 0 ? rows(eve) : null)))?.length, (await rows(bob)).length], [1, 0]);
  await finish(hers);
  const woke = async (): Promise<string | undefined> => (await db.query("SELECT id FROM runs WHERE agent_id = $1 AND status = 'queued'", [ada])).rows[0]?.id as string | undefined;
  const wished = async (): Promise<string> => (await db.query("SELECT state FROM app_requests WHERE id = $1", [wish.body.id])).rows[0]!.state as string;
  const second = await begin(eve);
  const evesAccount = (await finishBy(eve, second.id, up.approve(second.url))).body.id as string;
  check("signed in from the app's page, an agent on another's machine still waits for her leave", [await wished(), await woke()], ["pending", undefined]);
  check("nobody says so for her", [403, 404].includes((await api(bob, "PUT", `/accounts/${evesAccount}/agents/${ada}`, {})).status), true);
  check("another's wish is not one's own to answer, nor is it one for the team's account", [(await api(bob, "POST", `/servers/${id}/signins`, { scope: "personal", requestId: wish.body.id })).status, (await api(ann, "POST", `/servers/${id}/signins`, { scope: "team", requestId: wish.body.id })).status], [404, 400]);
  const answers = await begin(eve, "personal", id, wish.body.id);
  await finishBy(eve, answers.id, up.approve(answers.url));
  const woken = await until(woke);
  check("signed in from the wish, the agent goes on by itself, for her", [woken !== null && woken !== undefined, await wished()], [true, "approved"]);
  check("a wish answered is not answered twice", (await api(eve, "POST", `/servers/${id}/signins`, { scope: "personal", requestId: wish.body.id })).status, 409);
  const goes = await claim(woken!);
  check("and may use her account at once", [(await use(goes, "search_issues")).ok, new Set(up.calls.map((one) => one.token)).size], [true, 2]);
  await api(eve, "DELETE", `/accounts/${evesAccount}/agents/${ada}`);
  check("her leave taken back, it is shut", (await use(goes, "search_issues")).ok, false);
  await api(eve, "PUT", `/accounts/${evesAccount}/agents/${ada}`, {});
  check("and given again, open", (await use(goes, "search_issues")).ok, true);
  await finish(goes);

  // An answer a whole group reads.
  const chat = (await api(bob, "POST", "/chats", { agentId: ada })).body;
  await w.call(bob, "POST", `${at}/chats/${chat.id as string}/messages`, { text: "what is new?" }, { "idempotency-key": "c1" });
  const chatRun = await until(async () => (await db.query("SELECT id, message_id FROM runs WHERE agent_id = $1 AND chat_id IS NOT NULL AND status = 'queued'", [ada])).rows[0] as { id: string; message_id: string } | undefined);
  const talks = await claim(chatRun!.id);
  check("in a chat of his own he is served", [chat.id !== undefined, (await use(talks, "search_issues")).ok], [true, true]);
  await db.query("SET session_replication_role = replica");
  await db.query("INSERT INTO bot_turns (message_id, bot_id, chat_id, conversation, thread, grp, account, user_id, ext_id, at) VALUES ($1, 'b', 'c', 'g', '', true, 'a', $2, 'e', 0)", [chatRun!.message_id, bob.id]);
  const loud = await use(talks, "search_issues");
  check("in a group his own account stays shut, and it says why", [loud.ok, /private chat/.test(loud.text), await names(talks)], [false, true, []]);
  await db.query("DELETE FROM bot_turns");
  await db.query("SET session_replication_role = DEFAULT");
  await finish(talks);

  // What is known of the calls.
  const log = (await api(bob, "GET", `/accounts/${acct}/calls`)).body.calls;
  check("each call is on record with its kind and end, without its words", [log.some((one: any) => one.tool === "search_issues" && one.class === "read" && one.outcome === "ok"), log.some((one: any) => one.tool === "delete_issue" && one.class === "delete" && one.outcome === "blocked"), /ARGWORD|RESULTWORD/.test(JSON.stringify(log)), (await api(eve, "GET", `/accounts/${acct}/calls`)).status >= 403], [true, true, false, true]);
  check("the task tells of its own", (await api(eve, "GET", `/tasks/${first.task}/app-calls`)).body.calls.length > 0, true);

  // Keys running out.
  up.stale();
  const both = await Promise.all([use(first, "search_issues"), use(first, "search_issues")]);
  check("a key run out is renewed once for two at a time", [both.map((one) => one.ok), up.refreshes()], [[true, true], 1]);
  const flood = await Promise.all(Array.from({ length: 34 }, () => use(first, "search_issues")));
  check("thirty a minute and no more", [flood.some((one) => !one.ok), (await api(bob, "GET", `/accounts/${acct}/calls`)).body.calls.some((one: any) => one.outcome === "rate_limited")], [true, true]);
  up.stale();
  up.refuse(true);
  const third = await run(eve);
  check("one that cannot be renewed is over, and its person is told by its state", [(await use(third, "search_issues")).ok, (await api(eve, "GET", "/accounts")).body.accounts[0]?.state], [false, "expired"]);
  up.refuse(false);
  await finish(third);

  // A refresh refused for what is not the person's sign-in.
  const ours = own.body.id as string;
  await api(bob, "PUT", `/agents/${ada}/servers/${ours}`, { scope: "personal", level: "write" });
  const signs = await begin(bob, "personal", ours);
  const kept = (await finishBy(bob, signs.id, up.approve(signs.url))).body.id as string;
  const fourth = await run(bob);
  const reads = async (server: string): Promise<boolean> => {
    const got = await w.call({ key: fourth.token } as Person, "POST", `${at}/gateway/${server}`, { jsonrpc: "2.0", id: ++asked, method: "tools/list" });
    return got.body?.result !== undefined;
  };
  const stands = async (account: string): Promise<string> => (await api(bob, "GET", "/accounts")).body.accounts.find((one: any) => one.id === account)?.state;
  check("the workspace's own client signs in too", [await reads(ours), await stands(kept)], [true, "active"]);
  up.stale();
  for (const [what, answer] of [["its client's secret is wrong", { status: 401, error: "invalid_client" }], ["it is busy", { status: 400, error: "temporarily_unavailable" }], ["something before it says no", { status: 403 }]] as const) {
    up.answer(answer);
    check(`a renewal refused because ${what} costs nobody their sign-in`, [await reads(ours), await stands(kept)], [false, "active"]);
  }
  up.answer(null);
  check("put right, it goes on without signing in again", [await reads(ours), await stands(kept)], [true, "active"]);
  up.stale();
  up.answer({ status: 401, error: "invalid_client" });
  check("a client we registered and it forgot is over: signing in makes another", [await reads(id), await stands(acct)], [false, "expired"]);
  up.answer(null);
  await finish(fourth);

  // A team's account, and ends.
  const teams = await begin(ann, "team");
  const shared = (await finishBy(ann, teams.id, up.approve(teams.url))).body;
  check("the team's is seen by all, its rules by staff", [shared.scope, (await api(bob, "GET", "/accounts")).body.accounts.find((one: any) => one.id === shared.id)?.rules ?? null, (await api(bob, "DELETE", `/accounts/${shared.id}`)).status], ["team", null, 403]);
  check("a member does not put it into an agent", (await give({ scope: "team", level: "write" })).status, 403);
  const gone = await api(ann, "DELETE", `/accounts/${shared.id}`);
  check("ended, its key is given back", [gone.status, (await until(() => up.revoked.length > 0)) !== null], [204, true]);
  await finish(first);
  check("a run over has no door", (await gate(first, "tools/list")).status, 401);
  await api(ann, "DELETE", `/members/${eve.id}`);
  check("who leaves takes their accounts along", (await db.query("SELECT count(*)::int AS n FROM app_accounts WHERE user_id = $1 AND state = 'active'", [eve.id]).catch(() => ({ rows: [{ n: "no table" }] }))).rows[0].n, 0);

  // Wishes nobody answered.
  const lines = async (task: string): Promise<any[]> => (await db.query("SELECT * FROM comments WHERE task_id = $1 ORDER BY created_at", [task])).rows;
  const lapsing = await run(fay);
  const lapsed = await request(lapsing);
  const asks = async (who: Person, task: string): Promise<any> => api(who, "GET", `/tasks/${task}/app-requests`);
  check("the task tells of its wishes", (await asks(fay, lapsing.task)).body.requests.map((one: any) => [one.id, one.state, one.agentId]), [[lapsed.body.id, "pending", ada]]);
  await db.query("UPDATE app_requests SET expires_at = 1 WHERE id = $1", [lapsed.body.id]);
  const closed = await until(async () => ((await asks(fay, lapsing.task)).body.requests[0].state !== "pending" ? true : null), 15_000);
  check("one that ran out is closed, and the task says so", [closed, (await asks(fay, lapsing.task)).body.requests[0].state, JSON.stringify(await lines(lapsing.task)).includes("connect_expired")], [true, "expired", true]);

  // An agent put away and a workspace deleted.
  const later = await run(fay);
  const waits = await request(later);
  await api(bob, "POST", `/agents/${ada}/archive`, {});
  check("its agent put away, a wish is over", [waits.status, (await db.query("SELECT state FROM app_requests WHERE id = $1", [waits.body.id])).rows[0]?.state], [201, "cancelled"]);

  // Nothing leaks.
  await sleep(200);
  const tables = (await db.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).rows.map((row) => row.tablename as string);
  let dump = "";
  for (const table of tables) dump += JSON.stringify((await db.query(`SELECT * FROM "${table}"`)).rows);
  const secrets = [CLIENTWORD, ...up.words.filter((word) => !word.startsWith("CODE"))];
  const everywhere = { rows: dump, answers: JSON.stringify(said), feeds: JSON.stringify(feeds.map((one) => one.got)), warnings: JSON.stringify(w.warnings) };
  check("no key is in a row, an answer, a feed or a warning", Object.entries(everywhere).filter(([, text]) => secrets.some((word) => text.includes(word))).map(([where]) => where), []);
  check("a guest's feed has not a word of it", JSON.stringify(feeds[2]!.got).includes("account"), false);
  check("nobody outside was asked but the two", [...new Set(up.hits.map((one) => one.split(" ")[1]!.split("/")[0]))].sort(), ["apps.test", "login.test"]);
  await w.call(ann, "DELETE", at, { name: "apps" });
  check("the workspace gone, no account, wish or call of it is left", (await db.query("SELECT (SELECT count(*) FROM app_accounts)::int + (SELECT count(*) FROM app_requests)::int + (SELECT count(*) FROM app_signins)::int AS n")).rows[0].n, 0);
  for (const one of feeds) one.close();
  tape.close();
}
