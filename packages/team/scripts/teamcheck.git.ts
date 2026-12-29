import { createHmac, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import pg from "pg";
import { startTeam } from "../src/index.js";
import { FILES, Tape, check, portOf, sleep, until, world, type Person, type World } from "./teamcheck.world.js";

const MINUTE = 60_000;
const TOKEN = "ghp_GITSECRET0a1b2c3d4e5f6a1b2c3d4e5f6a";

interface Pull {
  number: number;
  title: string;
  body: string;
  state: "open" | "closed";
  merged: boolean;
  draft: boolean;
  branch: string;
  sha: string;
  updated: number;
  mergeable?: boolean | null;
  mergeState?: string;
  /** Whose copy it comes from, and what the host says of its author. */
  from?: string;
  author?: string;
}

/** A GitHub that knows one repository, one token, and only what is asked of it here. */
class Hub {
  readonly pulls = new Map<number, Pull>();
  readonly checks = new Map<string, { name: string; status: string; conclusion: string | null }[]>();
  readonly asked: { path: string; key: string }[] = [];
  answer: number | null = null;
  private constructor(private readonly server: Server, readonly url: string) {}

  static async start(): Promise<Hub> {
    let hub: Hub;
    const server = createServer((request, response) => {
      const [status, body] = hub.reply(request);
      response.writeHead(status, { "content-type": "application/json", ...(status === 403 ? { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(Math.floor(Date.now() / 1_000) + 120) } : {}) });
      response.end(JSON.stringify(body));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    hub = new Hub(server, `http://127.0.0.1:${portOf(server)}`);
    return hub;
  }

  private reply(request: IncomingMessage): [number, unknown] {
    const url = new URL(request.url ?? "/", this.url);
    this.asked.push({ path: url.pathname, key: request.headers.authorization ?? "" });
    if (this.answer !== null) return [this.answer, { message: "no" }];
    if (!(request.headers.authorization ?? "").endsWith(TOKEN)) return [401, { message: "Bad credentials" }];
    if (url.pathname === "/user") return [200, { login: "acme-bot", id: 7, type: "User" }];
    const path = url.pathname.replace("/repos/acme/shop", "");
    if (path === url.pathname) return [404, { message: "Not Found" }];
    if (path === "/pulls") return [200, [...this.pulls.values()].sort((a, b) => b.updated - a.updated).map((one) => this.shape(one))];
    const pull = /^\/pulls\/(\d+)$/.exec(path);
    if (pull !== null) return this.pulls.has(Number(pull[1])) ? [200, this.shape(this.pulls.get(Number(pull[1])) as Pull)] : [404, { message: "Not Found" }];
    const runs = /^\/commits\/(\w+)\/check-runs$/.exec(path);
    if (runs !== null) {
      const all = (this.checks.get(runs[1] as string) ?? []).map((one, i) => ({ id: i + 1, ...one, head_sha: runs[1], app: { slug: "actions" } }));
      return [200, { total_count: all.length, check_runs: all }];
    }
    if (/^\/commits\/\w+\/status$/.test(path)) return [200, { state: "pending", statuses: [], total_count: 0 }];
    if (path.startsWith("/actions/runs")) return [200, { total_count: 0, workflow_runs: [] }];
    if (path === "") return [200, { full_name: "acme/shop", default_branch: "main" }];
    return [404, { message: "Not Found" }];
  }

  shape(pull: Pull): Record<string, unknown> {
    const at = new Date(pull.updated).toISOString();
    return {
      number: pull.number,
      title: pull.title,
      body: pull.body,
      state: pull.state,
      merged: pull.merged,
      draft: pull.draft,
      html_url: `https://github.com/acme/shop/pull/${pull.number}`,
      user: { login: "dev" },
      head: { ref: pull.branch, sha: pull.sha, repo: { full_name: pull.from ?? "acme/shop", fork: pull.from !== undefined } },
      author_association: pull.author ?? "NONE",
      base: { ref: "main", repo: { full_name: "acme/shop" } },
      created_at: new Date(1_700_000_000_000).toISOString(),
      updated_at: at,
      merged_at: pull.merged ? at : null,
      closed_at: pull.state === "closed" ? at : null,
      mergeable: pull.mergeable ?? null,
      mergeable_state: pull.mergeState ?? "unknown",
      additions: 3,
      deletions: 1,
      changed_files: 2,
    };
  }

  close(): void {
    this.server.closeAllConnections();
    this.server.close();
  }
}

/** What happens to a task's branch on a Git server, told by it or found out by asking. */
export async function git(_: World): Promise<void> {
  const hub = await Hub.start();
  let ahead = 0;
  const clock = { now: () => Date.now() + ahead, tickMs: 50 };
  const w = await world({ ...clock, githubApiUrl: hub.url }, randomBytes(32).toString("base64"));
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  try {
    await ties(w, hub, db, (ms) => (ahead += ms), clock);
  } finally {
    await db.end();
    await w.close();
    hub.close();
  }
}

async function ties(w: World, hub: Hub, db: pg.Client, go: (ms: number) => void, clock: { now: () => number; tickMs: number }): Promise<void> {
  const [ann, bob, dan] = ["ann-gt", "bob-gt", "dan-gt"].map((name) => w.person(name)) as [Person, Person, Person];
  const mac = w.machine(ann, "mac");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, extensions: true, processes: true });
  await tape.wait((message) => message.type === "welcome");
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => {
    const id = `g${++asked}`;
    tape.send({ ...message, id });
    return tape.wait((answer) => answer.id === id);
  };
  const claim = async (): Promise<any[]> => (await ask({ type: "claim", max: 20 })).runs;
  const start = (run: any): Promise<any> => ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` });
  const finish = (run: any, handover: unknown = null): Promise<any> => ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome: "succeeded", text: "ok", error: null, handover });
  const { w: ws, agent: ada } = await w.desk(ann, mac);
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: { status: number; body: any }): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];
  await api(ann, "PATCH", `/agents/${ada}`, { maxRuns: 9 });
  for (const who of [bob, dan]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const shown = (await api(ann, "POST", "/projects", { name: "shown" })).body.id as string;
  await api(ann, "PATCH", `/members/${dan.id}`, { role: "guest", projects: [shown] });
  const prefix = (await w.call(ann, "GET", at)).body.prefix as string;
  const feed = await Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await api(dan, "POST", "/tickets", {})).body.ticket}`);
  const task = async (body: Record<string, unknown> = {}): Promise<{ id: string; code: string }> => {
    const made = (await api(ann, "POST", "/tasks", { title: "t", ...body })).body;
    return { id: made.id, code: `${prefix}-${made.number}` };
  };
  const status = async (id: string): Promise<string> => (await api(ann, "GET", `/tasks/${id}`)).body.status;

  // Connecting.
  const connect = (who: Person, token = TOKEN): Promise<any> => api(who, "POST", "/git/connections", { provider: "github", token });
  check("only an owner or admin connects, and with a token that is one", [code(await connect(bob)), code(await connect(dan)), code(await connect(ann, "ghp_wrong"))], [[403, "forbidden"], [403, "forbidden"], [400, "token_refused"]]);
  const made = await connect(ann);
  const { connection, webhookSecret } = made.body;
  check("connected, the webhook's secret is told once", [made.status, connection.account, typeof webhookSecret, JSON.stringify((await api(ann, "GET", "/git/connections")).body).includes(webhookSecret)], [201, "acme-bot", "string", false]);
  check("members see that it is, guests nothing", [(await api(bob, "GET", "/git/connections")).body.canManage, code(await api(dan, "GET", "/git/connections"))], [false, [403, "forbidden"]]);
  await api(ann, "PATCH", "", { repos: [{ url: "https://github.com/acme/shop" }] });
  check("a member does not change the list", (await api(bob, "PATCH", "", { repos: [] })).status, 403);
  check("without a key to seal by there is no connecting", await (async () => {
    const bare = await startTeam({ databaseUrl: w.databaseUrl, identityUrl: w.identityUrl, port: 0, filesDir: FILES, ...clock, githubApiUrl: hub.url });
    const answer = await fetch(`${bare.url}/team/v1${at}/git/connections`, { method: "POST", headers: { authorization: `Bearer ${ann.key}`, "content-type": "application/json" }, body: JSON.stringify({ provider: "github", token: TOKEN }) });
    const got = [answer.status, ((await answer.json()) as any).error?.code];
    await bare.close();
    return got;
  })(), [403, "git_not_configured"]);

  // The webhook.
  const base = clock.now() - 60 * MINUTE;
  const put = (number: number, more: Partial<Pull> = {}): Pull => {
    const next: Pull = { number, title: `change ${number}`, body: "", state: "open", merged: false, draft: false, branch: `b${number}`, sha: `${number}`.padStart(40, "a"), updated: base + number * 1_000, ...hub.pulls.get(number), ...more };
    hub.pulls.set(number, next);
    return next;
  };
  const deliver = async (event: string, body: unknown, options: { secret?: string | null; path?: string } = {}): Promise<number> => {
    const text = typeof body === "string" ? body : JSON.stringify(body);
    const secret = options.secret === undefined ? webhookSecret : options.secret;
    const answer = await fetch(`${w.url}${options.path ?? connection.webhookPath}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-github-event": event, "x-github-delivery": randomBytes(8).toString("hex"), ...(secret === null ? {} : { "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(text).digest("hex")}` }) },
      body: text,
    });
    return answer.status;
  };
  const tell = (pull: Pull, action = "synchronize"): Promise<number> => deliver("pull_request", { action, number: pull.number, pull_request: hub.shape(pull), repository: { full_name: "acme/shop", name: "shop", owner: { login: "acme" }, html_url: "https://github.com/acme/shop" } });
  const pulls = async (id: string, who: Person = ann): Promise<any> => (await api(who, "GET", `/tasks/${id}/pull-requests`)).body;
  const linked = async (id: string): Promise<[number, string][]> => (await pulls(id)).pulls.map((one: any) => [one.number, one.source]);
  check("a word without its sign is not heard", [await deliver("ping", { zen: "x" }), await deliver("ping", {}, { secret: null }), await deliver("ping", {}, { secret: "other" }), await deliver("ping", "[1]"), await deliver("ping", {}, { path: "/team/v1/git/hooks/gc_none" })], [202, 401, 401, 400, 404]);

  const one = await task({ projectId: shown });
  const twelve = await task();
  await tell(put(1, { title: `${one.code} first` }), "opened");
  await tell(put(1), "opened");
  check("a code in the title ties it to its task, once", [await linked(one.id), (await pulls(one.id)).autoComplete.state], [[[1, "title"]], "waiting"]);
  check("a guest sees it with the task and unties nothing", [(await pulls(one.id, dan)).pulls?.length, (await api(dan, "DELETE", `/tasks/${one.id}/pull-requests/${(await pulls(one.id)).pulls[0].id}`)).status], [1, 403]);
  await tell(put(2, { title: `X${twelve.code} ${twelve.code}0`, branch: `${prefix.toLowerCase()}-${twelve.code.split("-")[1]}-by-branch` }), "opened");
  check("a longer word is no code, a branch may be", await linked(twelve.id), [[2, "branch"]]);
  const three = await task();
  await tell(put(3, { body: `see ${one.code}, and fixes ${three.code}` }), "opened");
  check("in the text only after a word that closes", [(await linked(one.id)).length, (await linked(three.id)).map(([n]) => n)], [1, [3]]);

  const own = await task();
  await tell(put(31, { title: own.code, from: "passer/shop" }), "opened");
  check("a stranger's words tie nothing by themselves", await linked(own.id), []);
  await tell(put(32, { title: own.code, from: "mate/shop", author: "COLLABORATOR" }), "opened");
  check("those of somebody the repository knows do", (await linked(own.id)).map(([n]) => n), [32]);

  // Late, twice, out of order.
  await tell(put(3, { state: "closed", merged: true, updated: base + 100_000 }), "closed");
  check("merged, its task is done", await status(three.id), "done");
  await tell({ ...(hub.pulls.get(3) as Pull), state: "open", merged: false, updated: base + 50_000 }, "synchronize");
  check("an older word that comes late changes nothing", [(await pulls(three.id)).pulls[0].state, await status(three.id)], ["merged", "done"]);
  await api(ann, "PATCH", `/tasks/${three.id}`, { status: "todo" });
  await tell(hub.pulls.get(3) as Pull, "closed");
  check("the same merge told again does not close it again", await status(three.id), "todo");

  // Two for one task, and what waits for it.
  const four = await task({ status: "in_progress" });
  const after = (await api(ann, "POST", "/tasks", { title: "after", agentId: ada, blockedBy: [four.id] })).body;
  await tell(put(4, { title: four.code }), "opened");
  await tell(put(5, { title: four.code }), "opened");
  await tell(put(4, { state: "closed", merged: true, updated: base + 200_000 }), "closed");
  check("one of two merged, it waits for the other", [await status(four.id), (await pulls(four.id)).autoComplete.state], ["in_progress", "waiting"]);
  await tell(put(5, { state: "closed", updated: base + 200_000 }), "closed");
  check("the other closed unmerged, it is left to a person", [await status(four.id), (await pulls(four.id)).autoComplete.state], ["in_progress", "not_merged"]);
  const five = (await pulls(four.id)).pulls.find((each: any) => each.number === 5);
  await api(ann, "DELETE", `/tasks/${four.id}/pull-requests/${five.id}`);
  check("untied from the closed one it is done, and what waited for it starts", [await status(four.id), after.waiting === true || after.run === null, (await until(async () => { const runs = await claim(); return runs.length > 0 ? runs : null; }))?.map((run) => run.task?.id)], ["done", true, [after.id]]);
  const history = JSON.stringify((await api(ann, "GET", `/tasks/${four.id}/timeline`)).body);
  check("the history says what did it", [history.includes("pr_automation"), history.includes("pr_unlinked")], [true, true]);

  // Untied stays untied.
  await tell(put(5, { title: `${four.code} again`, state: "open", updated: base + 300_000 }), "reopened");
  check("what a person untied is not tied again by itself", await linked(four.id), [[4, "title"]]);
  const byHand = await api(bob, "POST", `/tasks/${four.id}/pull-requests`, { url: "github.com/acme/shop/pull/5/files" });
  check("by hand it is", [byHand.status < 300, (await linked(four.id)).find(([n]) => n === 5)], [true, [5, "manual"]]);
  check("an address that is none of ours is refused, and nobody is asked", [(await api(bob, "POST", `/tasks/${four.id}/pull-requests`, { url: "http://127.0.0.1:1/acme/shop/pull/1" })).status, (await api(bob, "POST", `/tasks/${four.id}/pull-requests`, { url: "https://github.com/acme/shop/pull/999" })).status], [400, 404]);

  // Kept by hand.
  const held = await task();
  await api(bob, "PUT", `/tasks/${held.id}/pr-auto-complete`, { disabled: true });
  await tell(put(6, { title: held.code }), "opened");
  await tell(put(6, { state: "closed", merged: true, updated: base + 400_000 }), "closed");
  check("a task told to stay stays", [await status(held.id), (await pulls(held.id)).autoComplete.state], ["todo", "issue_disabled"]);
  await api(ann, "PATCH", "", { github: { enabled: false } });
  const off = await task();
  await tell(put(7, { title: off.code }), "opened");
  await tell(put(7, { state: "closed", merged: true, updated: base + 500_000 }), "closed");
  check("turned off, nothing moves", [await status(off.id), await linked(off.id)], ["todo", []]);
  await api(ann, "PATCH", "", { github: { enabled: true, mergeStatus: "in_review" } });
  const review = await task();
  await tell(put(8, { title: review.code, state: "closed", merged: true, updated: base + 600_000 }), "closed");
  check("merged goes where the workspace says", await status(review.id), "in_review");
  const shipped = (await api(ann, "POST", "/statuses", { name: "Shipped", category: "done" })).body;
  await api(ann, "PATCH", "", { github: { mergeStatus: shipped.key } });
  const ship = await task();
  await tell(put(18, { title: ship.code, state: "closed", merged: true, updated: base + 650_000 }), "closed");
  check("the workspace's own status too", [typeof shipped.key, await status(ship.id)], ["string", shipped.key]);
  const nowhere = await api(ann, "PATCH", "", { github: { mergeStatus: "blocked" } });
  check("a status no merge may move to is refused and changes nothing", [nowhere.status, nowhere.body.error.code, (await w.call(ann, "GET", at)).body.github.mergeStatus], [400, "bad_merge_status", shipped.key]);
  await api(ann, "PATCH", "", { github: { mergeStatus: "done" } });

  // The run's own branch.
  const work = await task({ agentId: ada });
  const [run] = (await claim()).filter((each) => each.task?.id === work.id);
  await start(run);
  const robot: Person = { id: "", key: run.token };
  check("an agent sees and ties, and connects nothing", [(await api(robot, "GET", `/tasks/${work.id}/pull-requests`)).status, (await api(robot, "POST", "/git/connections", { provider: "github", token: TOKEN })).status, (await api(robot, "PATCH", "", { repos: [] })).status], [200, 403, 403]);
  await finish(run, { branch: "agent/some-work", commits: 1, leftovers: null, kept: null, repo: "github.com/acme/shop" });
  await tell(put(9, { title: "no code here", branch: "agent/some-work" }), "opened");
  check("what comes from a run's branch is its task's", await linked(work.id), [[9, "run"]]);

  // Checks, and waking for them.
  const sha = (hub.pulls.get(9) as Pull).sha;
  await api(ann, "POST", `/tasks/${work.id}/wakeups`, { instruction: "CHECKSDONE", agentId: ada, condition: { pr: "checks_finished" } });
  await api(ann, "POST", `/tasks/${work.id}/wakeups`, { instruction: "ISMERGED", agentId: ada, condition: { pr: "merged" } });
  hub.checks.set(sha, [{ name: "build", status: "completed", conclusion: "success" }, { name: "lint", status: "in_progress", conclusion: null }]);
  const suite = (): Promise<number> => deliver("check_suite", { action: "completed", check_suite: { head_sha: sha, pull_requests: [{ number: 9 }] }, repository: { full_name: "acme/shop", name: "shop", owner: { login: "acme" } } });
  await suite();
  const running = await until(async () => { const { checks } = (await pulls(work.id)).pulls[0]; return checks?.total === 2 ? checks : null; });
  check("checks as they stand", [running?.conclusion, running?.passed, running?.running, (await claim()).length], ["pending", 1, 1, 0]);
  hub.checks.set(sha, [{ name: "build", status: "completed", conclusion: "success" }, { name: "lint", status: "completed", conclusion: "failure" }]);
  go(31_000);
  await suite();
  const ended = await until(async () => { const { checks } = (await pulls(work.id)).pulls[0]; return checks?.conclusion === "failed" ? checks : null; });
  const woke = await until(async () => { const runs = await claim(); return runs.length > 0 ? runs : null; });
  check("ended, they say which failed and wake who waited", [ended?.failedNames, woke?.length, woke?.[0].prompt.includes("CHECKSDONE")], [["lint"], 1, true]);
  await start(woke?.[0]);
  await finish(woke?.[0]);

  // Asked for when nothing is told.
  const poll = await task();
  put(20, { title: poll.code, updated: clock.now() });
  go(16 * MINUTE);
  check("one never told of is found by asking", (await until(async () => { const all = await linked(poll.id); return all.length > 0 ? all : null; }, 5_000)), [[20, "title"]]);
  put(20, { state: "closed", merged: true, updated: clock.now() + 1_000 });
  go(16 * MINUTE);
  check("and so is a merge that was lost", await until(async () => (await status(poll.id)) === "done", 5_000), true);
  hub.answer = 401;
  go(16 * MINUTE);
  check("a token that is worth nothing more is said to be", (await until(async () => (await api(ann, "GET", "/git/connections")).body.connections[0].problem, 5_000)), "unauthorized");
  hub.answer = null;
  check("only github is ever asked, with the token in its place", [hub.asked.every((each) => each.key.endsWith(TOKEN) || each.key.endsWith("ghp_wrong") || each.key === ""), hub.asked.length > 0], [true, true]);

  // A project's own repositories.
  const resource = await api(bob, "POST", `/projects/${shown}/resources`, { type: "repo", url: "git@github.com:acme/shop.git" });
  check("a project names its repositories", [resource.status, (await api(bob, "POST", `/projects/${shown}/resources`, { type: "repo", url: "git@github.com:acme/shop.git" })).status, (await api(bob, "POST", `/projects/${shown}/resources`, { type: "repo", url: "file:///etc" })).status, (await api(dan, "POST", `/projects/${shown}/resources`, { type: "repo", url: "https://github.com/a/b" })).status], [201, 409, 400, 403]);
  // A member naming a repository does not get to read it by the connection's token.
  await api(bob, "POST", `/projects/${shown}/resources`, { type: "repo", url: "https://github.com/acme/vault" });
  const from = hub.asked.length;
  const peek = await api(bob, "POST", `/tasks/${one.id}/pull-requests`, { url: "https://github.com/acme/vault/pull/1" });
  check("nor may one read by it what no admin listed", [peek.status, hub.asked.slice(from).filter((each) => each.path.includes("vault") && each.key !== "").length], [404, 0]);
  const inShown = await task({ agentId: ada, projectId: shown });
  const told = (await claim()).find((each) => each.task?.id === inShown.id);
  check("its agent is told of them, and of the code to write", [told?.prompt.includes("acme/shop"), told?.prompt.includes(inShown.code)], [true, true]);

  // The secret, and the end of it.
  const turned = await api(ann, "POST", `/git/connections/${connection.id}/rotate-webhook`);
  check("a new secret, and the old is dead at once", [turned.body.webhookSecret !== webhookSecret, await deliver("ping", {}), await deliver("ping", {}, { secret: turned.body.webhookSecret })], [true, 401, 202]);
  const tables = (await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'")).rows;
  const holding: string[] = [];
  for (const { table_name: name } of tables) for (const word of ["GITSECRET", webhookSecret]) if ((await db.query(`SELECT 1 FROM "${name}" t WHERE t::text LIKE $1 LIMIT 1`, [`%${word}%`])).rowCount !== 0) holding.push(name);
  const last = await task({ projectId: shown });
  await feed.wait((message) => message.data?.id === last.id);
  const words = JSON.stringify(feed.got);
  check("no table and no feed holds a secret, and a guest hears of his tasks' alone", [holding, /GITSECRET|whsec/.test(words), feed.got.filter((each) => each.kind === "pulls.changed").every((each) => each.data.taskId === one.id), feed.got.some((each) => each.kind === "git.changed")], [[], false, true, false]);
  check("let go, what is known stays and nothing is heard", [(await api(ann, "DELETE", `/git/connections/${connection.id}`)).status, (await api(ann, "DELETE", `/git/connections/${connection.id}`)).status, await deliver("ping", {}, { secret: turned.body.webhookSecret }), (await linked(one.id)).length], [204, 204, 404, 1]);
  await sleep(50);
  for (const socket of [feed, tape]) socket.close();
}
