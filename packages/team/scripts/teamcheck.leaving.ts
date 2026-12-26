import pg from "pg";
import { startTeam } from "../src/index.js";
import { FILES, Tape, check, until, world, type Person, type World } from "./teamcheck.world.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** Who goes, and what one person or one server may have too much of: accounts deleted, workspaces counted, invitations held back. */
export async function leaving(): Promise<void> {
  let ahead = 0;
  const w = await world({ now: () => Date.now() + ahead, tickMs: 50, workspacesPerPerson: 3 });
  const db = new pg.Client({ connectionString: w.databaseUrl });
  // Its connection is cut with the rest in the last case.
  db.on("error", () => undefined);
  await db.connect();
  try {
    await gone(w, db);
    await limits(w, db, (ms) => (ahead += ms));
    await health(w);
  } finally {
    await db.end();
    await w.close();
  }
}

const code = (answer: { status: number; body: any }): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];

async function gone(w: World, db: pg.Client): Promise<void> {
  const [ann, bob, cat, adm] = ["ann-lv", "bob-lv", "cat-lv", "adm-lv"].map((name) => w.person(name)) as [Person, Person, Person, Person];
  w.db.prepare("UPDATE users SET is_admin = 1 WHERE id = ?").run(adm.id);
  w.db.prepare("INSERT INTO user_emails (user_id, email, email_folded, verified_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(bob.id, "bob-lv@example.com", "bob-lv@example.com", Date.now(), Date.now());
  /** Through the one door, as the page asks identity. */
  const identity = async (who: Person, method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
    const answer = await fetch(`${w.url}${path}`, { method, headers: { authorization: `Bearer ${who.key}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: answer.status, body: await answer.json().catch(() => null) };
  };
  const make = async (who: Person, name: string): Promise<string> => (await w.call(who, "POST", "/workspaces", { name })).body.id;
  const join = async (to: Person, by: Person, ws: string, role = "member"): Promise<void> => {
    await w.call(to, "POST", `/links/${(await w.call(by, "POST", `/workspaces/${ws}/links`, { role: "member" })).body.code}/join`, {});
    if (role !== "member") await w.call(by, "PATCH", `/workspaces/${ws}/members/${to.id}`, { role });
  };

  const mac = w.machine(bob, "mac");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], settings: true, extensions: true });
  await tape.wait((message) => message.type === "welcome");
  const shared = await make(ann, "Shared");
  const at = `/workspaces/${shared}`;
  await join(bob, ann, shared);
  await join(cat, ann, shared);
  const his = await make(bob, "Bobs");
  await join(cat, bob, his);
  const alone = await make(bob, "Alone");
  const agent = (await w.call(bob, "POST", `${at}/agents`, { name: "Rob", machineId: mac.id, harness: "claude", cwd: "/tmp/x", access: { mode: "public_to", targets: [{ type: "workspace" }] } })).body.id as string;
  const task = (await w.call(ann, "POST", `${at}/tasks`, { title: "t", agentId: agent })).body;
  tape.send({ type: "claim", id: "c1", max: 5 });
  const claimed = await tape.wait((message) => message.id === "c1");
  await w.call(bob, "POST", `${at}/tasks/${task.id}/comments`, { text: "BOBWROTE" });
  const autopilot = (await w.call(ann, "POST", `${at}/autopilots`, { title: "Sweep", mode: "create_task", taskTitle: "Sweep", prompt: "sweep", assignee: { type: "agent", id: agent }, subscribers: [bob.id, cat.id] })).body;
  await w.call(ann, "POST", `${at}/autopilots/${autopilot.id}/collaborators`, { userId: cat.id });

  // Leaving takes a person out of the autopilots.
  await w.call(cat, "POST", `${at}/leave`, {});
  const left = (await w.call(ann, "GET", `${at}/autopilots/${autopilot.id}`)).body;
  check("who leaves is no subscriber or helper of an autopilot", [JSON.stringify(left).includes(cat.id), JSON.stringify(left).includes(bob.id), (await db.query("SELECT 1 FROM autopilot_collaborators WHERE user_id = $1", [cat.id])).rowCount], [false, true, 0]);
  const stale = await w.call(ann, "PATCH", `${at}/autopilots/${autopilot.id}`, { subscribers: [bob.id, cat.id] });
  check("the page's old list with them in it is taken, less them", [stale.status, JSON.stringify(stale.body.autopilot?.subscribers ?? stale.body.subscribers)?.includes(cat.id)], [200, false]);

  // The only owner of what others are in stays until another is.
  const page = w.signedIn(bob);
  const refused = await identity(page, "POST", "/v1/me/delete", {});
  check("the only owner of a workspace with others in it is told which", [code(refused), refused.body.error?.detail?.workspaces], [[409, "sole_owner"], [{ id: his, name: "Bobs" }]]);
  check("an admin deletes them no sooner", code(await identity(adm, "DELETE", `/v1/admin/users/${bob.id}`)), [409, "sole_owner"]);
  const nosy = await identity(cat, "DELETE", `/v1/admin/users/${bob.id}`);
  check("who is no admin hears nothing of it", [nosy.status, JSON.stringify(nosy.body).includes("Bobs")], [403, false]);
  check("and the account stands", [(await w.call(bob, "GET", at)).status, w.db.prepare("SELECT 1 FROM users WHERE id = ?").get(bob.id) !== undefined], [200, true]);
  await w.call(bob, "PATCH", `/workspaces/${his}/members/${cat.id}`, { role: "owner" });
  const deleted = await identity(page, "POST", "/v1/me/delete", {});
  check("with another owner there it is deleted", [deleted.status, deleted.body?.deleted], [200, true]);
  const people = (await w.call(ann, "GET", `${at}/members`)).body;
  check("gone from every workspace, the one nobody else was in with it", [JSON.stringify(people).includes(bob.id), (await db.query("SELECT 1 FROM members WHERE user_id = $1", [bob.id])).rowCount, (await db.query("SELECT 1 FROM workspaces WHERE id = $1", [alone])).rowCount, (await w.call(cat, "GET", `/workspaces/${his}`)).status], [false, 0, 0, 200]);
  check("its agent's run is stopped on the machine", [claimed.runs.length, (await tape.wait((message) => message.type === "cancel" && message.run === claimed.runs[0].run)) !== null], [1, true]);
  const words = await w.call(ann, "GET", `${at}/tasks/${task.id}/comments`);
  check("what it wrote stays, under no name", [JSON.stringify(words.body).includes("BOBWROTE"), (await db.query("SELECT name, email FROM people WHERE id = $1", [bob.id])).rows], [true, [{ name: "Deleted account", email: null }]]);
  const tables = (await db.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).rows.map((row) => row.tablename as string);
  const holding: string[] = [];
  for (const table of tables) if (/bob-lv/.test(JSON.stringify((await db.query(`SELECT * FROM "${table}"`)).rows))) holding.push(table);
  check("no row of the server holds its name or address", holding, []);
  tape.close();

  // By an admin, and one that identity refuses.
  const wrong = await identity(w.signedIn(cat), "DELETE", `/v1/admin/users/${ann.id}`);
  check("refused by identity, nobody leaves anything", [wrong.status, (await w.call(ann, "GET", at)).status], [403, 200]);
  const dee = w.person("dee-lv");
  await join(dee, ann, shared);
  check("an admin's deletion leaves too", [(await identity(adm, "DELETE", `/v1/admin/users/${dee.id}`)).status, (await db.query("SELECT 1 FROM members WHERE user_id = $1", [dee.id])).rowCount], [200, 0]);
}

async function limits(w: World, db: pg.Client, go: (ms: number) => void): Promise<void> {
  const [ann, bob] = ["ann-lm", "bob-lm"].map((name) => w.person(name)) as [Person, Person];
  const make = (who: Person, url = w.url): Promise<{ status: number; body: any }> =>
    fetch(`${url}/team/v1/workspaces`, { method: "POST", headers: { authorization: `Bearer ${who.key}`, "content-type": "application/json" }, body: JSON.stringify({ name: "One" }) }).then(async (answer) => ({ status: answer.status, body: await answer.json() }));
  const may = async (who: Person): Promise<unknown> => (await w.call(who, "GET", "/workspaces")).body.mayCreateWorkspace;
  const first = await may(ann);
  const many = await Promise.all(Array.from({ length: 5 }, () => make(ann)));
  check("a person owns so many workspaces and no more, five at once", [first, many.map((one) => one.status).sort(), many.find((one) => one.status === 409)?.body.error.code, await may(ann)], [true, [201, 201, 201, 409, 409], "too_many_workspaces", false]);
  const closed = await startTeam({ databaseUrl: w.databaseUrl, identityUrl: w.identityUrl, port: 0, filesDir: FILES, workspaceCreation: "admins" });
  w.db.prepare("UPDATE users SET is_admin = 1 WHERE id = ?").run(bob.id);
  const eve = w.person("eve-lm");
  check("where only admins make them, others do not", [code(await make(eve, closed.url)), (await make(bob, closed.url)).status], [[403, "workspace_creation_disabled"], 201]);
  await closed.close();

  // Invitations.
  const ws = many.find((one) => one.status === 201)!.body.id as string;
  const at = `/workspaces/${ws}`;
  const invite = (email: string): Promise<any> => w.call(ann, "POST", `${at}/invitations`, { email });
  const sent = [];
  for (let i = 0; i < 11; i += 1) sent.push(await invite(`i${i}@example.com`));
  check("ten invitations in ten minutes", [sent.slice(0, 10).every((one) => one.status === 201), code(sent[10])], [true, [429, "invitation_rate_limited"]]);
  go(11 * 60_000);
  let address = 0;
  for (let i = 0; i < 6; i += 1) {
    const one = await invite("same@example.com");
    if (one.status === 201) address += 1;
    await w.call(ann, "DELETE", `${at}/invitations/${one.body.id}`);
  }
  check("one address six times a day, withdrawn or not", [address, code(await invite("SAME@example.com"))], [6, [429, "invitation_rate_limited"]]);

  // The workspace's picture.
  const picture = (who: Person, method: string, body?: Uint8Array): Promise<Response> => fetch(`${w.url}/team/v1${at}/avatar`, { method, headers: { authorization: `Bearer ${who.key}` }, ...(body === undefined ? {} : { body: new Uint8Array(body) }) });
  await w.call(bob, "POST", `/links/${(await w.call(ann, "POST", `${at}/links`, { role: "member" })).body.code}/join`, {});
  check("only staff sets a picture, of a kind and a size", [(await picture(bob, "PUT", PNG)).status, (await picture(ann, "PUT", Buffer.from("<svg onload=alert(1)>"))).status, (await picture(ann, "PUT", Buffer.concat([PNG, Buffer.alloc(256 * 1024)]))).status, (await picture(ann, "PUT", PNG)).status], [403, 400, 413, 204]);
  const etag = (await w.call(bob, "GET", at)).body.avatar?.image as string;
  const shown = await picture(bob, "GET");
  check("a member sees it", [shown.status, shown.headers.get("content-type"), Buffer.from(await shown.arrayBuffer()).equals(PNG), shown.headers.get("etag")], [200, "image/png", true, `"${etag}"`]);
  check("a stranger does not", (await picture(w.person("zed-lm"), "GET")).status, 404);
  check("taken away it is gone", [(await picture(ann, "DELETE")).status, (await picture(bob, "GET")).status, "avatar" in (await w.call(bob, "GET", at)).body], [204, 404, false]);

  // Told of who came in uninvited.
  const own = (await w.call(bob, "POST", `${at}/projects`, { name: "Quiet", access: "private" })).body.id as string;
  await w.call(ann, "POST", `${at}/projects/${own}/join`, {});
  const seen = await until(async () => (await w.call(bob, "GET", `${at}/inbox`)).body.rows?.find((row: any) => row.kind === "project_owner_joined"), 3_000);
  check("a private project's people hear of an owner who let himself in", [seen?.projectId, seen?.taskId], [own, null]);

  // Swept.
  await db.query("INSERT INTO invitation_sends (workspace_id, actor, email, at) VALUES ($1, $2, 'old@example.com', 1)", [ws, ann.id]);
  await w.restartTeam();
  check("what is over a day old is swept", await until(async () => (await db.query("SELECT 1 FROM invitation_sends WHERE email = 'old@example.com'")).rowCount === 0), true);
}

async function health(w: World): Promise<void> {
  const answer = await fetch(`${w.url}/team/v1/health`);
  check("the server says its database answers", [answer.status, ((await answer.json()) as any).database], [200, true]);
  const url = new URL(w.databaseUrl);
  const name = decodeURIComponent(url.pathname.slice(1));
  url.pathname = "/template1";
  const stop = new pg.Client({ connectionString: url.href });
  await stop.connect();
  // No new connection, and none of those there are: the database is as good as gone.
  await stop.query(`ALTER DATABASE "${name}" ALLOW_CONNECTIONS false`);
  await stop.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()", [name]);
  const without = await fetch(`${w.url}/team/v1/health`);
  check("and that it does not", [without.status, ((await without.json()) as any).ok], [503, false]);
  await stop.query(`ALTER DATABASE "${name}" ALLOW_CONNECTIONS true`);
  await stop.end();
}
