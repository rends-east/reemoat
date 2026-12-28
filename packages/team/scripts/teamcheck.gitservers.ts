import { createHmac, createPublicKey, generateKeyPairSync, randomBytes, verify } from "node:crypto";
import { createServer, type Server } from "node:http";
import pg from "pg";
import { check, portOf, sleep, until, world, type Person, type World } from "./teamcheck.world.js";

const MINUTE = 60_000;
const [GL, GT, OAUTH, APPHOOK, CLIENT] = ["glpat-LABSECRET1q2w3e", "TEASECRET9o8i7u6y", "OAUTHSECRETa1s2d3", "APPHOOKSECRETz9x8", "CLIENTSECRETm1n2b3"];

type Reply = [number, unknown, Record<string, string>?];

interface Fake {
  url: string;
  asked: { method: string; path: string; key: string; body: any }[];
  answer: (method: string, url: URL, key: string, body: any) => Reply;
  close: () => void;
}

async function fake(): Promise<Fake> {
  const asked: Fake["asked"] = [];
  const server: Server = createServer((request, response) => {
    let text = "";
    request.on("data", (chunk: Buffer) => (text += chunk.toString()));
    request.on("end", () => {
      const url = new URL(request.url ?? "/", made.url);
      const key = request.headers.authorization ?? String(request.headers["private-token"] ?? "");
      const body = text === "" ? null : JSON.parse(text);
      asked.push({ method: request.method ?? "", path: url.pathname, key, body });
      const [status, said, headers] = made.answer(request.method ?? "GET", url, key, body);
      response.writeHead(status, { "content-type": "application/json", ...headers }).end(said === null ? "" : JSON.stringify(said));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const made: Fake = { url: `http://127.0.0.1:${portOf(server)}`, asked, answer: () => [404, {}], close: () => (server.closeAllConnections(), void server.close()) };
  return made;
}

const code = (answer: { status: number; body: any }): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];

/** Git servers beside GitHub's own, and a GitHub App: who may bring one, what its words move, and what of its keys anybody sees. */
export async function gitservers(_: World): Promise<void> {
  const [lab, tea, hub] = [await fake(), await fake(), await fake()];
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  let ahead = 0;
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const w = await world(
    {
      now: () => Date.now() + ahead,
      tickMs: 50,
      githubApiUrl: hub.url,
      githubWebUrl: hub.url,
      gitAllow: `127.0.0.1:${new URL(lab.url).port}, 127.0.0.1:${new URL(tea.url).port}`,
      githubApp: { appId: "4242", slug: "acme-app", clientId: "Iv1.x", clientSecret: CLIENT, privateKey: pem, webhookSecret: APPHOOK },
    },
    randomBytes(32).toString("base64"),
  );
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  const said: unknown[] = [];
  try {
    await others(w, lab, tea, said);
    await appOf(w, hub, db, said, createPublicKey(publicKey.export({ type: "spki", format: "pem" })), (ms) => (ahead += ms), () => Date.now() + ahead);
    const rows: unknown[] = [];
    for (const table of ["git_connections", "git_installations", "feed", "timeline", "notices", "pulls"]) rows.push(await db.query(`SELECT * FROM ${table}`).then((read) => read.rows, () => []));
    check("no key is in an answer, a feed or a row", [GL, GT, OAUTH, APPHOOK, CLIENT, "INSTSECRET", "PRIVATE KEY"].filter((one) => JSON.stringify([said, rows]).includes(one)), []);
  } finally {
    await db.end();
    await w.close();
    for (const one of [lab, tea, hub]) one.close();
  }
}

async function others(w: World, lab: Fake, tea: Fake, said: unknown[]): Promise<void> {
  const [ann, bob] = ["ann-gs", "bob-gs"].map((name) => w.person(name)) as [Person, Person];
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "gitservers" })).body.id as string;
  const at = `/workspaces/${ws}`;
  const api = async (who: Person, method: string, path: string, body?: unknown): Promise<any> => { const got = await w.call(who, method, `${at}${path}`, body); if (!path.includes("git/connections") || method !== "POST") said.push(got.body); return got; };
  await w.call(bob, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const prefix = (await w.call(ann, "GET", at)).body.prefix as string;
  const reads = new Set(["grp/sub/shop"]);
  lab.answer = (_method, url, key) => {
    if (key !== GL) return [401, {}];
    if (url.pathname === "/api/v4/user") return [200, { username: "lab-bot", id: 3 }];
    if (url.pathname === "/moved") return [302, null, { location: `${tea.url}/stolen` }];
    const project = /^\/api\/v4\/projects\/([^/]+)(\/.*)?$/.exec(url.pathname);
    if (project !== null) return !reads.has(decodeURIComponent(project[1] as string)) ? [404, {}] : project[2] === undefined ? [200, { id: 1 }] : [200, [{ diff: "+a\n+b\n-c\n" }]];
    return [404, {}];
  };
  tea.answer = (_method, url, key) => (key !== `token ${GT}` ? [401, {}] : url.pathname === "/api/v1/user" ? [200, { login: "tea-bot", id: 4 }] : [404, {}]);
  const connect = (provider: string, instanceUrl: string, token: string, who = ann): Promise<any> => api(who, "POST", "/git/connections", { provider, instanceUrl, token });
  check("an address inside that the server's owner did not allow is refused", (await Promise.all(["http://127.0.0.1:1", "http://10.0.0.5", "https://169.254.169.254", "https://[::ffff:127.0.0.1]", "http://localhost:80", "https://192.168.1.1"].map((url) => connect("gitea", url, GT)))).map(code).filter((one) => one[0] !== 400), []);
  check("only staff brings one, with a token that is one", [code(await connect("gitlab", lab.url, GL, bob)), code(await connect("gitlab", lab.url, "glpat-wrong"))], [[403, "forbidden"], [400, "token_refused"]]);
  const gl = (await connect("gitlab", lab.url, GL)).body;
  const gt = (await connect("gitea", tea.url, GT)).body;
  check("both come, each with a secret told once", [gl.connection?.account, gt.connection?.account, typeof gl.webhookSecret, JSON.stringify((await api(ann, "GET", "/git/connections")).body).includes(gl.webhookSecret)], ["lab-bot", "tea-bot", "string", false]);

  const task = async (): Promise<{ id: string; code: string }> => { const made = (await api(ann, "POST", "/tasks", { title: "t" })).body; return { id: made.id, code: `${prefix}-${made.number}` }; };
  const pulls = async (id: string): Promise<any> => (await api(ann, "GET", `/tasks/${id}/pull-requests`)).body;
  const status = async (id: string): Promise<string> => (await api(ann, "GET", `/tasks/${id}`)).body.status;
  const send = async (path: string, body: unknown, headers: Record<string, string>): Promise<number> => (await fetch(`${w.url}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) })).status;
  const toLab = (body: unknown, token = gl.webhookSecret, event = "Merge Request Hook"): Promise<number> => send(gl.connection.webhookPath, body, { "x-gitlab-event": event, "x-gitlab-token": token });
  const toTea = (event: string, body: unknown, secret = gt.webhookSecret): Promise<number> => send(gt.connection.webhookPath, body, { "x-gitea-event": event, "x-gitea-signature": createHmac("sha256", secret).update(JSON.stringify(body)).digest("hex") });
  const base = Date.now() - 60 * MINUTE;
  const iso = (n: number): string => new Date(base + n * 1_000).toISOString();
  const merge = (n: number, more: Record<string, unknown> = {}, repo = "grp/sub/shop"): unknown => ({ object_kind: "merge_request", user: { username: "dev" }, project: { path_with_namespace: repo }, object_attributes: { iid: n, title: "x", description: "", state: "opened", source_branch: `b${n}`, updated_at: iso(n), created_at: iso(0), url: `${lab.url}/${repo}/-/merge_requests/${n}`, last_commit: { id: `${n}`.padStart(40, "c") }, source: { path_with_namespace: repo }, ...more } });
  const one = await task();
  check("each server's secret counts on its own connection alone", [await toLab(merge(1), "wrong"), await toLab(merge(1), gt.webhookSecret), await toTea("pull_request", {}, gl.webhookSecret), await send(gl.connection.webhookPath, merge(1), {})], [401, 401, 401, 401]);
  await toLab(merge(1, { title: `${one.code} first` }));
  const got = await pulls(one.id);
  check("a merge request finds its task, in a group within a group", got.pulls.map((each: any) => [each.provider, each.repo, each.number, each.state]), [["gitlab", "grp/sub/shop", 1, "open"]]);
  check("its size is asked for after", await until(async () => (await pulls(one.id)).pulls[0].additions), 2);
  const pipeline = (id: number, status: string, at: number): unknown => ({ object_kind: "pipeline", project: { path_with_namespace: "grp/sub/shop" }, object_attributes: { id, sha: "1".padStart(40, "c"), status, finished_at: status === "running" ? null : iso(at) } });
  const result = async (): Promise<string | undefined> => (await pulls(one.id)).pulls[0].checks?.conclusion;
  await toLab(pipeline(10, "running", 1), undefined, "Pipeline Hook");
  const running = await result();
  await toLab(pipeline(10, "failed", 5), undefined, "Pipeline Hook");
  const failed = await result();
  await toLab(pipeline(11, "success", 9), undefined, "Pipeline Hook");
  await toLab(pipeline(10, "failed", 5), undefined, "Pipeline Hook");
  check("a pipeline's word is kept in its order, a late one changes nothing", [running, failed, await result()], ["pending", "failed", "passed"]);
  await toLab(merge(1, { title: `${one.code} first`, state: "merged", updated_at: iso(50) }));
  await toLab(merge(1, { title: `${one.code} first`, updated_at: iso(40) }));
  check("merged moves the task, an older word does not bring it back", [await status(one.id), (await pulls(one.id)).pulls[0].state], ["done", "merged"]);
  const two = await task();
  await toLab(merge(7, { title: `${two.code} x` }, "other/secret"), undefined, "System Hook");
  check("a hook of the whole server counts only for a repository on the list that the key reads", (await pulls(two.id)).pulls.length, 0);
  await api(ann, "PATCH", "", { repos: [{ url: `${lab.url}/other/secret` }, { url: `${lab.url}/grp/sub/shop` }] });
  await toLab(merge(7, { title: `${two.code} x` }, "other/secret"), undefined, "System Hook");
  const unread = (await pulls(two.id)).pulls.length;
  reads.add("other/secret");
  await toLab(merge(7, { title: `${two.code} x` }, "other/secret"), undefined, "System Hook");
  check("listed is not enough, readable too is", [unread, (await pulls(two.id)).pulls.length], [0, 1]);
  const three = await task();
  const sha = "3".padStart(40, "d");
  const teaPull = (more: Record<string, unknown> = {}): unknown => ({ action: "opened", repository: { full_name: "acme/shop" }, pull_request: { number: 3, title: `${three.code} t`, body: "", state: "open", merged: false, html_url: `${tea.url}/acme/shop/pulls/3`, head: { ref: "b", sha, repo: { full_name: "acme/shop" } }, user: { login: "dev" }, created_at: iso(0), updated_at: iso(3), ...more } });
  await toTea("status", { repository: { full_name: "acme/shop" }, sha, state: "failure", context: "ci", updated_at: iso(1) });
  await toTea("pull_request", teaPull());
  check("a check that came before its pull request is not lost", (await pulls(three.id)).pulls[0]?.checks?.conclusion, "failed");
  await toTea("status", { repository: { full_name: "acme/shop" }, sha, state: "success", context: "ci", updated_at: iso(9) });
  await toTea("status", { repository: { full_name: "acme/shop" }, sha, state: "failure", context: "ci", updated_at: iso(1) });
  check("nor does an old one undo a new", (await pulls(three.id)).pulls[0]?.checks?.conclusion, "passed");
  await toTea("pull_request", teaPull({ html_url: "javascript:alert(1)", updated_at: iso(20) }));
  check("an address that runs something is not kept", (await pulls(three.id)).pulls[0]?.url.startsWith("http"), true);
  check("junk is passed over", [await toTea("pull_request", { pull_request: 5 }), await toLab({ object_kind: "merge_request", project: { path_with_namespace: "../../etc" }, object_attributes: { iid: -1 } })], [202, 202]);
  check("its key went to its own server alone", [lab.asked.some((each) => each.key.includes(GT)), tea.asked.some((each) => each.key.includes(GL)), tea.asked.some((each) => each.path === "/stolen")], [false, false, false]);
}

async function appOf(w: World, hub: Fake, db: pg.Client, said: unknown[], key: ReturnType<typeof createPublicKey>, go: (ms: number) => void, now: () => number): Promise<void> {
  const [ann, bob, eve] = ["ann-ga", "bob-ga", "eve-ga"].map((name) => w.person(name)) as [Person, Person, Person];
  const make = async (who: Person, name: string): Promise<string> => (await w.call(who, "POST", "/workspaces", { name })).body.id as string;
  const [ws, evil] = [await make(ann, "appone"), await make(eve, "apptwo")];
  const call = async (who: Person, method: string, path: string, body?: unknown): Promise<any> => { const got = await w.call(who, method, path, body); said.push(got.body); return got; };
  await w.call(bob, "POST", `/links/${(await w.call(ann, "POST", `/workspaces/${ws}/links`, { role: "member" })).body.code}/join`, {});
  // Whose code is whose: ann owns installation 100, is admin of all of 200, and only sees 300; eve is nobody there.
  const people: Record<string, { id: number; login: string }> = { "code-ann": { id: 1, login: "ann" }, "code-eve": { id: 9, login: "eve" } };
  const user = (login: string, id: number, type = "User"): unknown => ({ login, id, type, avatar_url: "https://a.b/x.png" });
  const installs = [{ id: 100, account: user("ann", 1), suspended_at: null }, { id: 200, account: user("acme", 50, "Organization"), suspended_at: null }, { id: 300, account: user("big", 60, "Organization"), suspended_at: null }];
  const repos: Record<number, { id: number; full_name: string }[]> = { 100: [{ id: 1, full_name: "ann/own" }], 200: [{ id: 2, full_name: "acme/shop" }, { id: 3, full_name: "acme/site" }], 300: [{ id: 4, full_name: "big/open" }, { id: 5, full_name: "big/CLOSEDREPO" }] };
  const eves = { id: 400, account: user("eve", 9), suspended_at: null };
  repos[400] = [{ id: 6, full_name: "eve/own" }];
  let mints = 0;
  let gone = false;
  const badJwt: string[] = [];
  hub.answer = (method, url, auth, body) => {
    const token = auth.replace(/^(bearer|token)\s+/i, "");
    if (url.pathname === "/login/oauth/access_token") return people[body?.code] !== undefined && body.client_secret === CLIENT ? [200, { access_token: `${OAUTH}-${body.code}` }] : [200, { error: "bad_verification_code" }];
    if (/^\/applications\/[^/]+\/token$/.test(url.pathname) && method === "DELETE") return [204, null];
    const minted = /^\/app\/installations\/(\d+)(\/access_tokens)?$/.exec(url.pathname);
    if (minted !== null) {
      const [head = "", payload = "", mark = ""] = token.split(".");
      if (!verify("sha256", Buffer.from(`${head}.${payload}`), key, Buffer.from(mark, "base64url"))) badJwt.push(url.pathname);
      if (minted[2] === undefined) return gone ? [404, {}] : [200, { ...installs.find((one) => one.id === Number(minted[1])), permissions: { metadata: "read", pull_requests: "read", checks: "read", statuses: "read" }, html_url: "https://github.com/x" }];
      mints += 1;
      return [201, { token: `INSTSECRET-${minted[1]}-${mints}`, expires_at: new Date(now() + 60 * MINUTE).toISOString() }];
    }
    const who = people[token.replace(`${OAUTH}-`, "")];
    if (who !== undefined) {
      if (url.pathname === "/user") return [200, { ...who, type: "User" }];
      const seen = who.login === "ann" ? installs : [installs[2], eves];
      if (url.pathname === "/user/installations") return [200, { total_count: seen.length, installations: seen }];
      const id = Number(/^\/user\/installations\/(\d+)\/repositories$/.exec(url.pathname)?.[1]);
      const mine = id === 300 ? repos[300]!.slice(0, 1) : (repos[id] ?? []);
      return [200, { total_count: mine.length, repositories: mine.map((one) => ({ ...one, permissions: { admin: true } })) }];
    }
    const install = Number(/^INSTSECRET-(\d+)-/.exec(token)?.[1]);
    if (url.pathname === "/installation/repositories" && repos[install] !== undefined) return [200, { total_count: repos[install].length, repositories: repos[install].map((one) => ({ ...one, private: true, html_url: `https://github.com/${one.full_name}`, clone_url: `https://github.com/${one.full_name}.git` })) }];
    return [404, {}];
  };
  const start = async (who: Person, of: string, mode?: string): Promise<any> => call(who, "POST", `/workspaces/${of}/git/github/connect`, mode === undefined ? {} : { mode });
  const stateOf = (url: string): string => new URL(url).searchParams.get("state") ?? "";
  const setup = (who: Person, body: Record<string, unknown>): Promise<any> => call(who, "POST", "/git/github/setup", body);
  check("a member does not connect it", (await start(bob, ws)).status, 403);
  const begun = (await start(ann, ws, "existing")).body;
  check("one is sent to GitHub with a state", [begun.configured, begun.url.startsWith(`${hub.url}/login/oauth/authorize`), stateOf(begun.url).length > 20], [true, true, true]);
  const state = stateOf(begun.url);
  const [payload = "", mark = ""] = state.split(".");
  const forged = `${Buffer.from(Buffer.from(payload, "base64url").toString().replace(ws, evil)).toString("base64url")}.${mark}`;
  check("another's state, a made-up one and an altered one are refused", [code(await setup(eve, { state, code: "code-eve" })), code(await setup(ann, { state: "x.y", code: "code-ann" })), code(await setup(eve, { state: forged, code: "code-eve" }))], Array(3).fill([400, "invalid_state"]));
  const evils = stateOf((await start(eve, evil, "existing")).body.url);
  check("nobody claims an installation by its number", [code(await setup(eve, { state: evils, code: "code-eve", installationId: 100 })), code(await setup(eve, { state: evils, code: "code-eve", installationId: 300 }))], Array(2).fill([403, "installation_not_authorized"]));
  check("nor one of which they see a part alone", code(await setup(ann, { state, code: "code-ann", installationId: 300 })), [403, "installation_not_authorized"]);
  const next = (await setup(ann, { state, installationId: 200 })).body;
  check("without a code one is asked who one is, once", [next.authorizeUrl?.startsWith(`${hub.url}/login/oauth`), code(await setup(ann, { state: stateOf(next.authorizeUrl), installationId: 200 }))], [true, [400, "missing_authorization"]]);
  const choice = (await setup(ann, { state, code: "code-ann" })).body;
  check("of several one chooses among one's own", choice.choices?.map((one: any) => one.installationId).toSorted(), [100, 200]);
  check("a choice is its maker's", [code(await call(eve, "POST", "/git/github/setup/bind", { proof: choice.proof, installationId: 200 })), code(await call(ann, "POST", "/git/github/setup/bind", { proof: choice.proof, installationId: 300 }))], [[400, "invalid_state"], [403, "installation_not_authorized"]]);
  const bound = await call(ann, "POST", "/git/github/setup/bind", { proof: choice.proof, installationId: 200 });
  check("bound, and again without harm", [bound.body.connected?.account, (await call(ann, "POST", "/git/github/setup/bind", { proof: choice.proof, installationId: 200 })).status, (await call(ann, "GET", `/workspaces/${ws}/git/installations`)).body.installations.length], ["acme", 200, 1]);
  check("a person's sign-in is given back each time", hub.asked.filter((one) => one.method === "DELETE" && one.path.startsWith("/applications/")).length, hub.asked.filter((one) => one.path === "/user").length);
  check("the app signs as itself", badJwt, []);
  const id = bound.body.connected.id as string;
  const list = (who: Person): Promise<any> => call(who, "GET", `/workspaces/${ws}/git/installations/${id}/repositories`);
  check("its repositories are staff's to list", [(await list(ann)).body.repositories?.length, (await list(bob)).status, (await call(eve, "GET", `/workspaces/${evil}/git/installations/${id}/repositories`)).status], [2, 403, 404]);
  const before = mints;
  await Promise.all([list(ann), list(ann), list(ann)]);
  const held = mints;
  go(70 * MINUTE);
  await Promise.all([list(ann), list(ann), list(ann)]);
  check("a token is kept while it lives and renewed once after", [held - before, mints - held], [0, 1]);
  check("a state is old after a quarter of an hour", code(await setup(ann, { state, code: "code-ann" })), [400, "invalid_state"]);

  // Its one hook.
  const prefix = (await w.call(ann, "GET", `/workspaces/${ws}`)).body.prefix as string;
  const task = (await call(ann, "POST", `/workspaces/${ws}/tasks`, { title: "t" })).body;
  const deliver = async (event: string, body: unknown, secret = APPHOOK): Promise<number> => {
    const text = JSON.stringify(body);
    return (await fetch(`${w.url}/team/v1/git/github`, { method: "POST", headers: { "content-type": "application/json", "x-github-event": event, "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(text).digest("hex")}` }, body: text })).status;
  };
  const pull = (n: number, installation: number, title: string): unknown => ({ action: "opened", number: n, installation: { id: installation }, repository: { full_name: "acme/shop" }, pull_request: { number: n, title, body: "", state: "open", merged: false, draft: false, html_url: `https://github.com/acme/shop/pull/${n}`, user: { login: "dev" }, head: { ref: "b", sha: `${n}`.padStart(40, "a"), repo: { full_name: "acme/shop" } }, base: { ref: "main" }, created_at: new Date(now()).toISOString(), updated_at: new Date(now()).toISOString() } });
  const linked = async (): Promise<number[]> => (await call(ann, "GET", `/workspaces/${ws}/tasks/${task.id}/pull-requests`)).body.pulls.map((one: any) => one.number);
  check("its hook is heard only with the app's secret", [await deliver("pull_request", pull(1, 200, `${prefix}-${task.number} a`), "wrong"), await deliver("pull_request", pull(1, 200, `${prefix}-${task.number} a`))], [401, 202]);
  check("and links in the workspace that holds it", await linked(), [1]);
  await deliver("pull_request", pull(2, 300, `${prefix}-${task.number} b`));
  check("another installation's word does not", await linked(), [1]);
  // The App is public: another person of this server connects an account of their own, and a stranger installs it anywhere.
  const own = await setup(eve, { state: stateOf((await start(eve, evil, "existing")).body.url), code: "code-eve" });
  const held400 = (await call(ann, "GET", `/workspaces/${ws}/git/installations`)).body.installations.map((one: any) => one.account);
  check("another connects an account of their own, seen in their workspace alone", [own.body.connected?.account, held400, (await call(ann, "GET", `/workspaces/${evil}/git/installations`)).status], ["eve", ["acme"], 404]);
  await deliver("pull_request", pull(3, 400, `${prefix}-${task.number} c`));
  check("and their pull request, naming a task elsewhere, reaches none of it", await linked(), [1]);
  const rows = async (): Promise<unknown> => (await db.query("SELECT (SELECT count(*) FROM pulls)::int AS pulls, (SELECT count(*) FROM git_installations)::int AS held, (SELECT count(*) FROM git_rechecks)::int AS again")).rows[0];
  const before777 = await rows();
  const strange = { id: 777, account: user("stranger", 77) };
  check("a stranger's installation is answered and leaves nothing", [await deliver("installation", { action: "created", installation: strange }), await deliver("pull_request", pull(4, 777, `${prefix}-${task.number} d`)), await deliver("installation", { action: "deleted", installation: strange }), await rows()], [202, 202, 202, before777]);
  const there = async (): Promise<number> => (await db.query("SELECT 1 FROM git_installations WHERE installation_id = 200")).rowCount ?? 0;
  await deliver("installation", { action: "deleted", installation: installs[1] });
  await sleep(500);
  const kept = await there();
  gone = true;
  await deliver("installation", { action: "deleted", installation: installs[1] });
  check("said to be gone, it is asked first, and an old word sent again takes nothing", [kept, await until(async () => (await there()) === 0)], [1, true]);
}
