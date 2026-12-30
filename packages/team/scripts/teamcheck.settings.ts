import { generateKeyPairSync, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import pg from "pg";
import { DEFAULT_DEFINITION } from "@reemoat/protocol";
import { tmp } from "../../../scripts/tmp.js";
import { Tape, check, portOf, until, world, type Person, type World } from "./teamcheck.world.js";

const code = (answer: any): unknown => [answer.status, answer.body?.error?.code ?? null];

/** What the settings pages write: a person's own, a workspace's properties and statuses, and the server's GitHub App. */
export async function settings(w: World): Promise<void> {
  await person(w);
  await properties(w);
  await parking(w);
  await others(w);
  await passing(w);
  await githubApp();
}

async function person(w: World): Promise<void> {
  const [ann, bob] = ["ann-set", "bob-set"].map((name) => w.person(name)) as [Person, Person];
  const mine = (who: Person): Promise<any> => w.call(who, "GET", "/me/settings");
  const save = (body: object, who = ann): Promise<any> => w.call(who, "PATCH", "/me/settings", body);
  check("a person's own begin empty", (await mine(ann)).body, { timeZone: null, gitName: null, gitEmail: null });
  const kept = await save({ timeZone: "Asia/Tbilisi", gitName: "  Ann B  ", gitEmail: "ann@example.com" });
  check("they are kept, and one sent alone leaves the others", [kept.body, (await save({ gitName: "" })).body, (await mine(bob)).body.timeZone], [{ timeZone: "Asia/Tbilisi", gitName: "Ann B", gitEmail: "ann@example.com" }, { timeZone: "Asia/Tbilisi", gitName: null, gitEmail: "ann@example.com" }, null]);
  const wrong = [{ timeZone: "Mars/Base" }, { timeZone: 4 }, { gitName: "A <b@c.de>" }, { gitName: "a\nb" }, { gitName: "x".repeat(101) }, { gitEmail: "no address" }, { gitEmail: "a@b>c" }];
  check("nonsense is refused whole", [(await Promise.all(wrong.map((one) => save(one)))).map((one) => one.status), (await mine(ann)).body.gitEmail], [Array(wrong.length).fill(400), "ann@example.com"]);

  const mac = w.machine(ann, "mac");
  const tape = await linked(w, mac.key);
  const { w: ws, agent } = await w.desk(ann, mac);
  await save({ gitName: "Ann B" });
  await w.call(ann, "POST", `/workspaces/${ws}/tasks`, { title: "t", agentId: agent });
  const [run] = await tape.claim();
  check("a run is told who its commits are signed as", run?.author, { name: "Ann B", email: "ann@example.com" });
  await tape.close();

  // The machine itself: what the agent's process, and so its git, is given.
  const lap = w.machine(ann, "lap");
  const daemon = await w.daemon(lap);
  const at = `/workspaces/${ws}`;
  const worker = (await w.call(ann, "POST", `${at}/agents`, { name: "Worker", machineId: lap.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: tmp("set-cwd-") })).body.id as string;
  const signs = (await w.call(ann, "POST", `${at}/tasks`, { title: "signs", description: "fake:env:GIT_AUTHOR_NAME", agentId: worker })).body;
  check("the agent's own git signs as the person who started it", (await w.finished(ann, ws, signs.run.id))?.text, "Ann B");
  await save({ gitName: "Ann C" });
  await w.call(ann, "POST", `${at}/tasks/${signs.id}/comments`, { text: "fake:env:GIT_COMMITTER_NAME" });
  const again = await until(async () => ((await w.call(ann, "GET", `${at}/agents/${worker}/runs`)).body.runs as any[]).find((one) => one.id !== signs.run.id)?.id as string | undefined);
  check("and as they are called now when the same conversation goes on", (await w.finished(ann, ws, String(again)))?.text, "Ann C");
  await daemon.close();

  const alone = (await w.call(bob, "POST", "/workspaces", { name: "Alone" })).body.id as string;
  const shared = (await w.call(bob, "POST", "/workspaces", { name: "Shared" })).body.id as string;
  const sole = async (): Promise<unknown> => (await w.call(bob, "GET", "/me/sole-owner")).body.workspaces;
  check("a workspace of one stands in nobody's way", await sole(), []);
  await w.call(ann, "POST", `/links/${(await w.call(bob, "POST", `/workspaces/${shared}/links`, { role: "member" })).body.code}/join`, {});
  check("one with others is named before the account goes", await sole(), [{ id: shared, name: "Shared" }]);
  await w.call(bob, "PATCH", `/workspaces/${shared}/members/${ann.id}`, { role: "owner" });
  check("and not once somebody else owns it too", [await sole(), typeof alone], [[], "string"]);
}

interface Linked {
  tape: Tape;
  ask(message: Record<string, unknown>): Promise<any>;
  claim(): Promise<any[]>;
  close(): Promise<void>;
}

async function linked(w: World, key: string, more: Record<string, unknown> = {}): Promise<Linked> {
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, extensions: true, processes: true, ...more });
  await tape.wait((message) => message.type === "welcome");
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => {
    const id = `set${++asked}`;
    tape.send({ ...message, id });
    return tape.wait((answer) => answer.id === id);
  };
  return {
    tape,
    ask,
    claim: async () => (await ask({ type: "claim", max: 20 })).runs,
    close: async () => {
      tape.close();
      await until(() => tape.closed);
    },
  };
}

async function team(w: World, name: string): Promise<{ ann: Person; bob: Person; eve: Person; at: string; project: string; api: (who: Person, method: string, path: string, body?: unknown) => Promise<any> }> {
  const [ann, bob, eve] = ["ann", "bob", "eve"].map((one) => w.person(`${one}-${name}`)) as [Person, Person, Person];
  const at = `/workspaces/${(await w.call(ann, "POST", "/workspaces", { name })).body.id}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  for (const who of [bob, eve]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const project = (await api(ann, "POST", "/projects", { name: "p" })).body.id as string;
  await api(ann, "PATCH", `/members/${eve.id}`, { role: "guest", projects: [project] });
  return { ann, bob, eve, at, project, api };
}

async function properties(w: World): Promise<void> {
  const { ann, bob, eve, project, api } = await team(w, "props");
  const make = (body: object, who = ann): Promise<any> => api(who, "POST", "/properties", body);
  const list = async (who = ann): Promise<any[]> => (await api(who, "GET", "/properties")).body.properties;
  const severity = (await make({ name: "Severity", type: "select", options: [{ name: "Low" }, { name: "High", color: "red" }] })).body;
  const [low, high] = severity.options.map((one: any) => one.id) as [string, string];
  const size = (await make({ name: "Estimate", type: "number" })).body.id as string;
  const who = (await make({ name: "Reviewer", type: "person" })).body.id as string;
  const page = (await make({ name: "Page", type: "link" })).body.id as string;
  const due = (await make({ name: "Launch", type: "date" })).body.id as string;
  check("a property is made with its choices", [severity.type, severity.options.map((one: any) => one.name), severity.options[1].color], ["select", ["Low", "High"], "red"]);
  check("staff make them, everybody reads them", [code(await make({ name: "x", type: "text" }, bob)), code(await make({ name: "x", type: "text" }, eve)), (await list(eve)).length], [[403, "forbidden"], [403, "forbidden"], 5]);
  check("no name twice, nor one a task has already", [code(await make({ name: "severity", type: "text" })), code(await make({ name: "Status", type: "text" })), (await make({ name: "", type: "text" })).status, (await make({ name: "x", type: "colour" })).status], [[409, "property_exists"], [409, "name_reserved"], 400, 400]);

  const task = (await api(bob, "POST", "/tasks", { title: "t", projectId: project, properties: { Severity: "High", [size]: 3 } })).body;
  const values = async (id = task.id): Promise<any> => (await api(ann, "GET", `/tasks/${id}`)).body.properties;
  check("a value is set by name and by id", task.properties, { [severity.id]: high, [size]: 3 });
  const put = (body: Record<string, unknown>): Promise<any> => api(bob, "PATCH", `/tasks/${task.id}`, { properties: body });
  await put({ Reviewer: "bob-props", Page: "https://example.com/a", Launch: "2027-01-31" });
  check("only the named ones change", await values(), { [severity.id]: high, [size]: 3, [who]: bob.id, [page]: "https://example.com/a", [due]: "2027-01-31" });
  const wrong = [{ Severity: "Huge" }, { Estimate: "three" }, { Launch: "2027-02-31" }, { Page: "javascript:alert(1)" }, { Reviewer: "nobody" }, { Nothing: 1 }];
  const refused = await Promise.all(wrong.map((one) => put({ Estimate: 9, ...one })));
  check("a value that does not fit refuses all of it", [refused.map((one) => code(one)), (await values())[size]], [[...Array(5).fill([400, "bad_value"]), [400, "bad_property"]], 3]);
  await put({ Estimate: null });
  const said = (await api(ann, "GET", `/tasks/${task.id}/timeline`)).body.entries.filter((one: any) => one.kind === "property").map((one: any) => [one.data.name, one.data.from, one.data.to]);
  check("clearing is said in the history, in words", [said.at(-1), said.some((one: any) => one[0] === "Reviewer" && one[2] === "bob-props")], [["Estimate", "3", null], true]);

  const change = (id: string, body: object): Promise<any> => api(ann, "PATCH", `/properties/${id}`, body);
  const inUse = await change(severity.id, { options: [{ id: low, name: "Low" }] });
  check("a choice tasks hold is not dropped", [code(inUse), inUse.body.error.detail?.tasks], [[409, "option_in_use"], 1]);
  const renamed = await change(severity.id, { options: [{ id: high, name: "Urgent" }, { id: low, name: "Low" }, { name: "New" }] });
  check("choices are renamed, moved and added", [renamed.body.options.map((one: any) => [one.name, one.tasks]), code(await change(severity.id, { type: "text" }))], [[["Urgent", 1], ["Low", 0], ["New", 0]], [400, "bad_request"]]);
  await change(page, { position: 0 });
  check("their order is the workspace's", (await list()).map((one) => one.name), ["Page", "Severity", "Estimate", "Reviewer", "Launch"]);
  check("a living one is not deleted", code(await api(ann, "DELETE", `/properties/${severity.id}`)), [409, "not_archived"]);
  await change(severity.id, { archived: true });
  check("archived, it leaves the tasks and takes no value", [(await values())[severity.id] ?? null, code(await put({ [severity.id]: low }))], [null, [400, "bad_property"]]);
  await change(severity.id, { archived: false });
  check("brought back with what they held", (await values())[severity.id], high);

  const view = (await api(ann, "POST", "/views", { name: "By severity", scope: "workspace", definition: { ...DEFAULT_DEFINITION, group: `prop:${severity.id}`, sort: { key: `prop:${size}`, dir: "desc" }, filter: { match: "all", rules: [{ field: `prop:${severity.id}`, values: [high] }] } } }));
  check("a view may group, sort and filter by one", [view.status, view.body.definition?.group, view.body.definition?.filter?.rules?.[0]?.field], [201, `prop:${severity.id}`, `prop:${severity.id}`]);
  await api(ann, "DELETE", `/members/${bob.id}`);
  check("a person who left is no value", (await values())[who] ?? null, null);
  await change(severity.id, { archived: true });
  check("an archived one is deleted with its values", [(await api(ann, "DELETE", `/properties/${severity.id}`)).status, (await list()).some((one) => one.id === severity.id)], [204, false]);
}

async function parking(w: World): Promise<void> {
  const { ann, bob, api } = await team(w, "parking");
  const mac = w.machine(ann, "mac");
  const link = await linked(w, mac.key);
  const agent = (await api(ann, "POST", "/agents", { name: "Ada", machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp/x", maxRuns: 9 })).body.id as string;
  const statuses = async (): Promise<any[]> => (await api(ann, "GET", "/statuses")).body.statuses;
  await api(ann, "POST", "/tasks", { title: "t", agentId: agent, status: "backlog" });
  check("in Backlog nothing starts, as it always was", [await link.claim(), (await statuses())[0].parking], [[], true]);
  check("staff say otherwise", [code(await api(bob, "PATCH", "/statuses/backlog", { parking: false })), (await api(ann, "PATCH", "/statuses/backlog", { parking: false })).body.parking, (await statuses())[0].parking], [[403, "forbidden"], false, false]);
  await api(ann, "POST", "/tasks", { title: "u", agentId: agent, status: "backlog" });
  check("and there an agent starts", (await link.claim()).some((one) => one.prompt.includes("u")), true);
  check("nothing else of a built-in one changes", code(await api(ann, "PATCH", "/statuses/backlog", { parking: true, name: "Later" })), [403, "forbidden"]);
  await link.close();

  const own = (await api(ann, "POST", "/statuses", { name: "QA", category: "started" })).body.key as string;
  await api(ann, "DELETE", `/statuses/${own}`);
  check("an archived status is brought back", [(await statuses()).some((one) => one.key === own && !one.archived), (await api(ann, "PATCH", `/statuses/${own}`, { archived: false })).status, (await statuses()).some((one) => one.key === own && !one.archived)], [false, 200, true]);
  await api(ann, "DELETE", `/statuses/${own}`);
  await api(ann, "POST", "/statuses", { name: "QA", category: "started" });
  check("not over a living one of its name", code(await api(ann, "PATCH", `/statuses/${own}`, { archived: false })), [409, "status_taken"]);
}

async function others(w: World): Promise<void> {
  const { ann, bob, eve, at, project, api } = await team(w, "others");
  const mac = w.machine(ann, "mac");
  const link = await linked(w, mac.key);
  const agent = async (name: string): Promise<string> => (await api(ann, "POST", "/agents", { name, machineId: mac.id, harness: "claude", cwd: "/tmp/x", access: { mode: "public_to", targets: [{ type: "workspace" }] } })).body.id;
  const [ada, ben] = [await agent("Ada"), await agent("Ben")];
  const chat = (await api(ann, "POST", "/chats", { agentId: ada })).body.id as string;
  const action = async (id: string): Promise<string> => (await api(ann, "POST", "/quick-actions", { title: "Review", text: "GO", visibility: "public", target: { type: "agent", id } })).body.id;
  const [own, foreign] = [await action(ada), await action(ben)];
  check("an action that calls another agent is not said in this one's chat", [code(await api(ann, "POST", `/chats/${chat}/quick-actions/${foreign}/run`)), (await api(ann, "POST", `/chats/${chat}/quick-actions/${own}/run`)).status < 300], [[409, "other_target"], true]);

  const repos = (list: object[]): Promise<any> => api(ann, "PATCH", "", { repos: list });
  const shop = "https://github.com/acme/shop";
  check("one repository stands in the list once, however it is spelled", code(await repos([{ url: shop }, { url: "git@github.com:acme/shop.git" }])), [409, "repo_listed"]);
  const secret = await repos([{ url: "https://me:HUNTER2@github.com/acme/shop" }]);
  check("an address with a password is refused and not repeated", [secret.status, JSON.stringify(secret.body).includes("HUNTER2"), (await repos([{ url: shop }, { url: "ssh://git@git.example.com/a/b" }])).status], [400, false, 200]);

  const label = (await api(ann, "POST", "/labels", { name: "bug", color: "red" })).body.id as string;
  await api(bob, "POST", "/tasks", { title: "t", labelIds: [label] });
  check("a label says how many tasks carry it, not to a guest", [(await api(ann, "GET", `/labels/${label}/count`)).body, code(await api(eve, "GET", `/labels/${label}/count`))], [{ count: 1 }, [403, "forbidden"]]);

  await api(bob, "PUT", `/projects/${project}/follow`);
  const made = (await api(ann, "POST", "/tasks", { title: "FOLLOWED", projectId: project })).body.id as string;
  const inbox = async (who: Person): Promise<any[]> => (await api(who, "GET", "/inbox")).body.rows;
  const hears = async (who: Person, task: string): Promise<boolean> => (await inbox(who)).some((one) => one.taskId === task);
  check("who follows a project hears of its new task, and its author does not", [(await until(() => hears(bob, made))) !== null, await hears(ann, made)], [true, false]);

  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  const invited = (await api(ann, "POST", "/invitations", { email: "late@example.com", role: "member" })).body.id as string;
  await db.query("UPDATE invitations SET expires_at = 1 WHERE id = $1", [invited]);
  await db.end();
  const pending = async (): Promise<any[]> => (await api(ann, "GET", "/invitations")).body.invitations.map((one: any) => [one.email, one.expired ?? false]);
  check("an invitation that ran out is shown as such", await pending(), [["late@example.com", true]]);
  check("and is asked again or taken away", [(await api(ann, "POST", "/invitations", { email: "late@example.com", role: "member" })).status, await pending(), (await api(ann, "DELETE", `/invitations/${(await api(ann, "GET", "/invitations")).body.invitations[0].id}`)).status, await pending()], [201, [["late@example.com", false]], 204, []]);
  check("a member says when they came", typeof (await w.call(ann, "GET", `${at}/members`)).body.members[0].joinedAt, "number");
  await link.close();
}

/** "Add to current run": a comment goes into the running turn, or stops it where the machine cannot take words. */
async function passing(w: World): Promise<void> {
  const { ann, api } = await team(w, "passing");
  const mac = w.machine(ann, "mac");
  for (const says of [true, false]) {
    const link = await linked(w, mac.key, says ? { says: true } : {});
    const agent = (await api(ann, "POST", "/agents", { name: `Ada${says}`, machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp/x", maxRuns: 9 })).body.id as string;
    const task = (await api(ann, "POST", "/tasks", { title: "t", agentId: agent })).body.id as string;
    const [run] = await link.claim();
    await link.ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` });
    const posted = await api(ann, "POST", `/tasks/${task}/comments`, { text: "ONEMORETHING", now: [agent] });
    const comment = posted.body.comment?.id ?? posted.body.id;
    if (says) {
      const said = await link.tape.wait((message) => message.type === "say");
      check("the words go into the running turn", [said.run, said.id, said.text.includes("ONEMORETHING")], [run.run, comment, true]);
      link.tape.send({ type: "said", id: comment, run: run.run, outcome: "delivered" });
      await link.ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome: "succeeded", text: "ok", error: null });
      check("and are not answered a second time", await link.claim(), []);
    } else {
      const cancel = await link.tape.wait((message) => message.type === "cancel");
      check("a machine that cannot take them stops the turn", cancel.run, run.run);
      await link.ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome: "cancelled", text: "", error: null });
      check("and the comment's own run goes next", (await until(async () => (await link.claim())[0]))?.prompt.includes("ONEMORETHING"), true);
    }
    await link.close();
  }
}

/** The App a server's admin makes from the page, against a GitHub that turns a code into one. */
async function githubApp(): Promise<void> {
  const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs1", format: "pem" }) as string;
  const asked: string[] = [];
  let answer: [number, unknown] = [201, null];
  const app = { id: 77, slug: "reemoat-team", name: "Reemoat team", html_url: "https://github.com/apps/reemoat-team", owner: { login: "acme" }, client_id: "Iv1.CLIENT", client_secret: "CLIENTSECRET", pem, webhook_secret: null };
  const server = createServer((request, response) => {
    asked.push(`${request.method} ${request.url}`);
    response.writeHead(answer[0], { "content-type": "application/json" });
    response.end(JSON.stringify(answer[1]));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const secret = randomBytes(32).toString("base64");
  const w = await world({ githubApiUrl: `http://127.0.0.1:${portOf(server)}`, publicUrl: "https://team.example.com" }, secret);
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  try {
    const [ann, bob] = ["ann-app", "bob-app"].map((name) => w.person(name)) as [Person, Person];
    w.db.prepare("UPDATE users SET is_admin = 1 WHERE id = ?").run(ann.id);
    const ws = (await w.call(ann, "POST", "/workspaces", { name: "app" })).body.id as string;
    await w.call(bob, "POST", `/links/${(await w.call(ann, "POST", `/workspaces/${ws}/links`, { role: "admin" })).body.code}/join`, {});
    const APP = "/git/github/app";
    const installations = async (who: Person): Promise<any> => (await w.call(who, "GET", `/workspaces/${ws}/git/installations`)).body;
    check("a workspace is told only that there is no App, its server's admin too", [await installations(ann), await installations(bob)].map((one) => [one.configured, one.installations, "canSetUp" in one]), Array(2).fill([false, [], false]));
    check("and nobody else makes it", [code(await w.call(bob, "GET", APP)), code(await w.call(bob, "POST", `${APP}/start`, {})), code(await w.call(bob, "DELETE", APP))], Array(3).fill([403, "forbidden"]));
    const start = await w.call(ann, "POST", `${APP}/start`, {});
    const manifest = JSON.parse(start.body.manifest);
    const form = new URL(start.body.url);
    check("GitHub is sent what it needs: an App anybody may install, which only reads", [form.origin + form.pathname, manifest.redirect_url, manifest.public, new Set(Object.values(manifest.default_permissions)), manifest.hook_attributes.url], ["https://github.com/settings/apps/new", "https://team.example.com/team/git/app", true, new Set(["read"]), "https://team.example.com/team/v1/git/github"]);
    check("its name fits and is plain", [manifest.name.length <= 34, /^[\x20-\x7e]+$/.test(manifest.name)], [true, true]);
    check("an organisation's own page, and no address in its name", [new URL((await w.call(ann, "POST", `${APP}/start`, { organization: "acme" })).body.url).pathname, code(await w.call(ann, "POST", `${APP}/start`, { organization: "../x" }))], ["/organizations/acme/settings/apps/new", [400, "bad_organization"]]);
    const state = form.searchParams.get("state") as string;
    const cat = w.person("cat-app");
    w.db.prepare("UPDATE users SET is_admin = 1 WHERE id = ?").run(cat.id);
    check("it is the server's: an admin of it in no workspace starts one, and may not finish another's", [(await w.call(cat, "POST", `${APP}/start`, {})).status, code(await w.call(cat, "POST", `${APP}/finish`, { state, code: "c" })), asked], [200, [400, "invalid_state"], []]);
    const finish = (body: object, who = ann): Promise<any> => w.call(who, "POST", `${APP}/finish`, body);
    check("a state that is not ours reaches GitHub with nothing", [code(await finish({ state: `${state}x`, code: "c" })), code(await finish({ state: "a.b", code: "c" })), code(await finish({ state, code: "../../x" })), asked], [[400, "invalid_state"], [400, "invalid_state"], [400, "bad_code"], []]);
    answer = [404, { message: "Not Found" }];
    check("a used code is said to be one", code(await finish({ state, code: "old" })), [400, "code_expired"]);
    answer = [201, { ...app, pem: "not a key" }];
    check("an answer that is no App keeps nothing", [code(await finish({ state, code: "odd" })), (await w.call(ann, "GET", APP)).body.app], [[502, "bad_answer"], null]);
    answer = [201, app];
    const done = await finish({ state, code: "good" });
    check("the App is taken up at once", [done.status, done.body.app, "installUrl" in done.body, asked.at(-1)], [200, { name: "Reemoat team", slug: "reemoat-team", url: "https://github.com/apps/reemoat-team", owner: "acme" }, false, "POST /app-manifests/good/conversions"]);
    check("every workspace may connect its accounts now, and none is connected by the making", [await installations(bob), await installations(ann)].map((one) => [one.configured, one.installations]), Array(2).fill([true, []]));
    const row = JSON.stringify((await db.query("SELECT * FROM github_app")).rows);
    const shown = JSON.stringify([(await w.call(ann, "GET", APP)).body, done.body]);
    check("its secrets are neither told nor kept open", ["CLIENTSECRET", "PRIVATE KEY"].filter((one) => row.includes(one) || shown.includes(one)), []);
    check("a second one is not made over it", [code(await w.call(ann, "POST", `${APP}/start`, {})), code(await finish({ state, code: "again" }))], Array(2).fill([409, "github_app_exists"]));
    await w.restartTeam();
    check("it lives through a restart", [(await installations(bob)).configured, (await w.call(ann, "GET", APP)).body.app?.from], [true, "page"]);
    check("taken away, GitHub is not set up again", [(await w.call(ann, "DELETE", APP)).status, (await installations(ann)).configured], [204, false]);
  } finally {
    await db.end();
    await w.close();
    server.closeAllConnections();
    server.close();
  }
  for (const publicUrl of ["https://team.reemoat.test", "http://10.1.2.3:8787", "https://192.168.1.4"]) {
    const near = await world({ publicUrl }, secret);
    try {
      const ann = near.person("ann-near");
      near.db.prepare("UPDATE users SET is_admin = 1 WHERE id = ?").run(ann.id);
      const manifest = JSON.parse((await near.call(ann, "POST", "/git/github/app/start", {})).body.manifest);
      check(`GitHub, which cannot reach ${publicUrl}, is asked for no hook and no events`, ["hook_attributes" in manifest, "default_events" in manifest], [false, false]);
    } finally {
      await near.close();
    }
  }
}
