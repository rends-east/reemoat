import pg from "pg";
import { Tape, check, sleep, world, type Machine, type Person, type World } from "./teamcheck.world.js";

export async function opened(_shared: World): Promise<void> {
  const w = await world({ tickMs: 50 }, Buffer.alloc(32, 7).toString("base64"));
  const db = new pg.Client({ connectionString: w.databaseUrl });
  db.on("error", () => {});
  await db.connect();
  try {
    const [boss, ann, bob, cat, dan] = ["boss", "ann", "bob", "cat", "dan"].map((name) => w.person(`${name}-207`)) as [Person, Person, Person, Person, Person];
    const ws = (await w.call(boss, "POST", "/workspaces", { name: "open" })).body.id as string;
    const at = `/workspaces/${ws}`;
    const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
    const code = (a: any): [number, string | null] => [a.status, a.body?.error?.code ?? null];
    const join = async (who: Person): Promise<unknown> => w.call(who, "POST", `/links/${(await api(boss, "POST", "/links", { role: "member" })).body.code}/join`, {});
    for (const who of [ann, bob, cat, dan]) await join(who);
    const project = (await api(boss, "POST", "/projects", { name: "p" })).body.id as string;
    await api(boss, "PATCH", `/members/${dan.id}`, { role: "guest", projects: [project] });

    const mac = w.machine(ann, "anns");
    let modern: Record<string, boolean> = { models: true };
    const dial = async (machine: Machine): Promise<Tape> => {
      const tape = await Tape.open(`${w.url}/team/v1/machine/link`, machine.key);
      tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], ...modern, settings: true, extensions: true, places: true, chats: true, processes: true });
      await tape.wait((m) => m.type === "welcome");
      return tape;
    };
    let tape = await dial(mac);
    let claims = 0;
    const claim = async (): Promise<any[]> => {
      const id = `c${++claims}`;
      tape.send({ type: "claim", id, max: 10 });
      return (await tape.wait((m) => m.id === id))?.runs ?? [];
    };
    const runsOf = async (agent: string): Promise<[string, string | null][]> => (await db.query("SELECT status, error_code FROM runs WHERE agent_id = $1 ORDER BY ord", [agent])).rows.map((r: any) => [r.status, r.error_code]);
    const put = (who: Person, body: unknown): Promise<any> => api(who, "PUT", `/machines/${mac.id}/access`, body);
    const listed = async (who: Person): Promise<any> => (await api(who, "GET", "/machines")).body.machines.find((m: any) => m.id === mac.id);
    const make = (who: Person, body: Record<string, unknown>): Promise<any> => api(who, "POST", "/agents", { machineId: mac.id, harness: "claude", ...body });
    const task = (who: Person, agentId: string, title = "t"): Promise<any> => api(who, "POST", "/tasks", { title, agentId });

    process.stdout.write("closed\n");
    check("a closed machine is not listed to a colleague", await listed(bob), undefined);
    check("and takes no agent of theirs", code(await make(bob, { name: "Bo" })), [403, "machine_not_yours"]);
    check("only its owner opens it: not an admin, not a colleague", [code(await put(boss, { mode: "everyone" })), code(await put(bob, { mode: "everyone" }))], [[404, "not_found"], [404, "not_found"]]);
    check("a guest is not chosen", code(await put(ann, { mode: "people", userIds: [dan.id] })), [400, "bad_people"]);

    process.stdout.write("opened to one\n");
    check("opened", (await put(ann, { mode: "people", userIds: [bob.id] })).body, { mode: "people", userIds: [bob.id] });
    const his = await listed(bob);
    check("the colleague sees it, whose it is, not its disk or list", [his?.usable, his?.mine, his?.online, "disk" in (his ?? {}), "access" in (his ?? {})], [true, false, true, false, false]);
    check("its owner sees who", (await listed(ann))?.access, { mode: "people", userIds: [bob.id] });
    check("one not chosen does not", await listed(cat), undefined);
    check("the colleague picks no folder", code(await make(bob, { name: "Bo", cwd: "/tmp/x" })), [403, "folder_not_yours"]);
    const made = await make(bob, { name: "Bo", env: { TOKEN: "SECRET207" }, args: ["--x=1"] });
    const bo = made.body.id as string;
    check("the colleague makes an agent there and owns it", [made.status, made.body.owner?.id, made.body.cwd, made.body.ready?.state], [201, bob.id, null, "ok"]);
    check("nor adds a folder later", code(await api(bob, "PATCH", `/agents/${bo}`, { cwd: "/tmp/y" })), [403, "folder_not_yours"]);
    const seen = (await api(ann, "GET", `/agents/${bo}`)).body;
    check("the machine's owner reads no env, changes nothing, may not start it", [code(await api(ann, "GET", `/agents/${bo}/env`)), code(await api(ann, "PATCH", `/agents/${bo}`, { instructions: "x" })), seen?.error?.code ?? seen.may?.start, JSON.stringify(seen).includes("SECRET207")], [[403, "forbidden"], [403, "forbidden"], "forbidden", false]);
    const given = await task(ann, bo);
    check("and may not give it work", [JSON.stringify(given.body).includes("invocation_not_allowed"), (await runsOf(bo)).length], [true, 0]);
    check("its owner reads its env", (await api(bob, "GET", `/agents/${bo}/env`)).body.env, { TOKEN: "SECRET207" });

    const skill = (await api(bob, "POST", "/skills", { name: "Own", text: "BOBWORDS", visibility: "members", people: [] })).body.id as string;
    check("its owner links a skill to it and accepts it", (await api(bob, "POST", `/agents/${bo}/skills/add`, { skillIds: [skill] })).status < 300, true);
    const peek = await api(ann, "GET", `/skills/${skill}`);
    check("the machine's owner does not read it through the link", [peek.status >= 400, JSON.stringify(peek.body).includes("BOBWORDS")], [true, false]);
    check("nor connects a messenger to the agent", code(await api(ann, "POST", "/messengers", { agentId: bo, kind: "telegram", keys: { bot_token: "9:x" } })), [403, "forbidden"]);

    process.stdout.write("models\n");
    const models = (who: Person, harness = "claude", machine = mac.id): Promise<any> => api(who, "GET", `/machines/${machine}/models?harness=${harness}`);
    let asks = 0;
    const answer = async (listed: unknown): Promise<void> => {
      const ask = await tape.wait((m) => m.type === "models_ask" && !answered.has(m.id));
      answered.add(ask.id);
      asks += 1;
      tape.send({ type: "models", id: ask.id, models: listed });
    };
    const answered = new Set<string>();
    const failing = models(bob);
    await answer(null);
    check("a daemon that cannot list says so", code(await failing), [502, "machine_failed"]);
    const ten = Array.from({ length: 10 }, (_, i) => models(i % 2 === 0 ? bob : ann));
    await answer([{ id: "m1", name: "One", secret: "LEAK207" }]);
    const got = await Promise.all(ten);
    await sleep(200);
    const more = await models(bob);
    check("ten askers are one question, and only id and name pass", [asks, new Set(got.map((one) => JSON.stringify(one.body))).size, more.body, tape.got.filter((m) => m.type === "models_ask").length], [2, 1, { models: [{ id: "m1", name: "One" }] }, 2]);
    check("not for another, a guest, a program it lacks or a machine unknown", [code(await models(cat)), code(await models(dan)), code(await models(bob, "codex")), code(await models(bob, "claude", "m_nope"))], [[404, "not_found"], [404, "not_found"], [404, "not_found"], [404, "not_found"]]);
    tape.close();
    await sleep(300);
    check("an offline machine says so, cached or not", code(await models(bob)), [503, "machine_offline"]);
    modern = {};
    tape = await dial(mac);
    check("an old daemon is not waited for", code(await models(bob)), [409, "machine_outdated"]);
    tape.close();
    modern = { models: true };
    tape = await dial(mac);
    const slow = Date.now();
    const silent = code(await models(bob));
    check("a silent one is given up on by 21 s", [silent, Date.now() - slow < 21_000], [[504, "machine_silent"], true]);

    process.stdout.write("runs\n");
    await task(bob, bo, "one");
    const claimed = await claim();
    check("its run is claimed with no folder and its own settings", [claimed.length, claimed[0]?.cwd, claimed[0]?.settings?.env], [1, null, { TOKEN: "SECRET207" }]);
    await task(bob, bo, "two");
    const pilot = (await api(bob, "POST", "/autopilots", { title: "Sweep", mode: "create_task", taskTitle: "Sweep", prompt: "sweep", assignee: { type: "agent", id: bo } })).body;
    const pilotId = pilot.id ?? pilot.autopilot?.id;
    tape.send({ type: "plans", id: "pl1", snapshots: [{ harness: "claude", observedAt: Date.now(), plan: "max", windows: [], credits: null }] });
    await sleep(300);
    const plans = async (who: Person): Promise<number> => ((await api(who, "GET", "/plans")).body.plans ?? []).length;
    check("plan limits are the machine owner's", [await plans(ann), await plans(bob)], [1, 0]);

    process.stdout.write("narrowed\n");
    const refused = await put(ann, { mode: "private" });
    check("narrowing names who is cut and changes nothing", [code(refused), refused.body.error?.detail, (await runsOf(bo)).map((r) => r[0]), (await listed(bob))?.usable], [[409, "machine_has_dependents"], { agents: [{ id: bo, name: "Bo", ownerName: "bob-207" }], runs: 2 }, ["claimed", "queued"], true]);
    check("a confirm of another list is refused", code(await put(ann, { mode: "private", confirm: true, agents: [] })), [409, "machine_has_dependents"]);
    check("confirmed", code(await put(ann, { mode: "private", confirm: true, agents: [bo] })), [200, null]);
    check("its open runs are cancelled", await runsOf(bo), [["cancelled", "machine_access_revoked"], ["cancelled", "machine_access_revoked"]]);
    check("the machine is told", (await tape.wait((m) => m.type === "cancel" && m.run === claimed[0]?.run)) !== null, true);
    const after = (await api(bob, "GET", `/agents/${bo}`)).body;
    check("the agent stays, and says why", [after.archived, after.machineId === mac.id, after.ready, after.whyNot, after.may?.start], [false, true, { state: "no", reason: "machine_access_denied" }, "machine_closed", false]);
    const blocked = await task(bob, bo, "three");
    check("nothing new starts", [blocked.status >= 400 ? blocked.body.error?.code : JSON.stringify(blocked.body).includes("machine_access_denied"), (await runsOf(bo)).length], [true, 2]);
    const paused = (await api(bob, "GET", `/autopilots/${pilotId}`)).body;
    check("their autopilot pauses with the reason", [(paused.autopilot ?? paused).status, (paused.autopilot ?? paused).pauseReason], ["paused", "machine_access_revoked"]);
    check("opened again", code(await put(ann, { mode: "everyone" })), [200, null]);
    await task(bob, bo, "four");
    const again = await claim();
    check("and it starts", [again.length, (await runsOf(bo)).at(-1)?.[0]], [1, "claimed"]);
    check("the machine's owner stops a colleague's run", code(await api(ann, "POST", `/runs/${again[0]?.run}/cancel`, {})), [200, null]);

    await task(bob, bo, "five");
    await db.query("DELETE FROM machine_shares");
    check("checked again at the claim", [(await claim()).length, (await runsOf(bo)).at(-1)], [0, ["cancelled", "machine_access_revoked"]]);

    process.stdout.write("racing\n");
    const ends: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      await put(ann, { mode: "everyone" });
      const [narrow, born] = await Promise.all([put(ann, { mode: "private", confirm: true, agents: [bo] }), make(cat, { name: `Cat${i}` })]);
      const past = (await db.query("SELECT 1 FROM agents WHERE name = $1", [`Cat${i}`])).rowCount;
      ends.push(narrow.status === 200 && born.status === 201 ? "PAST" : narrow.status === 409 && past === 1 ? "made-then-asked" : narrow.status === 200 && born.status === 403 ? "closed-then-refused" : `?${narrow.status}/${born.status}`);
      if (born.status === 201) await api(cat, "POST", `/agents/${born.body.id}/archive`, {});
    }
    check("no race leaves an agent past the cut", ends.filter((e) => e !== "made-then-asked" && e !== "closed-then-refused"), []);

    process.stdout.write("guest\n");
    await put(ann, { mode: "people", userIds: [bob.id] });
    await task(bob, bo, "six");
    await api(boss, "PATCH", `/members/${bob.id}`, { role: "guest", projects: [project] });
    check("becoming a guest cancels, keeps the agent and closes", [(await runsOf(bo)).at(-1), (await db.query("SELECT archived FROM agents WHERE id = $1", [bo])).rows[0].archived, (await db.query("SELECT 1 FROM machine_shares").then((r: any) => r.rowCount))], [["cancelled", "machine_access_revoked"], false, 0]);
    await api(boss, "PATCH", `/members/${bob.id}`, { role: "member" });

    process.stdout.write("handed over\n");
    await put(ann, { mode: "everyone" });
    const own = (await make(ann, { name: "Anns", cwd: "/tmp/a", env: { K: "ANNSECRET" } })).body.id as string;
    const cats = (await make(cat, { name: "Catx", env: { K: "CATSECRET" }, args: ["--c"] })).body.id as string;
    const bosses = (await make(boss, { name: "Bossy", env: { K: "BOSSSECRET" }, args: ["--b"] })).body.id as string;
    await task(bob, bo, "seven");
    tape.close();
    w.db.prepare("UPDATE machine_owners SET user_id = ? WHERE machine_id = ?").run(cat.id, mac.id);
    w.db.prepare("UPDATE grants SET user_id = ? WHERE machine_id = ?").run(cat.id, mac.id);
    await sleep(600);
    tape = await dial(mac);
    await sleep(300);
    check("another colleague's env and args are emptied, theirs the new owner's are kept", [(await db.query("SELECT owner_id, env, args FROM agents WHERE id = $1", [bo])).rows[0], (await db.query("SELECT env IS NULL AS e, args IS NULL AS a FROM agents WHERE id = $1", [cats])).rows[0]], [{ owner_id: bob.id, env: null, args: null }, { e: false, a: false }]);
    check("a third colleague's too", (await db.query("SELECT env, args FROM agents WHERE id = $1", [bosses])).rows[0], { env: null, args: null });
    check("and its owner sees an empty env", (await api(bob, "GET", `/agents/${bo}/env`)).body.env, {});
    const rows = (await db.query("SELECT id, owner_id, env IS NULL AS wiped FROM agents WHERE id = ANY($1) ORDER BY name", [[own, bo]])).rows;
    check("the old owner's agents go over wiped, a colleague's stay theirs, wiped too", rows.map((r: any) => [r.id, r.owner_id, r.wiped]), [[own, cat.id, true], [bo, bob.id, true]]);
    check("and stop until the new owner opens it", [(await runsOf(bo)).at(-1), (await db.query("SELECT 1 FROM machine_shares").then((r: any) => r.rowCount))], [["cancelled", "machine_access_revoked"], 0]);

    process.stdout.write("owner leaves\n");
    await put(cat, { mode: "everyone" });
    await task(bob, bo, "eight");
    await task(cat, own, "nine");
    await claim();
    await w.call(cat, "POST", `${at}/leave`, {});
    const kept = (await db.query("SELECT id, archived FROM agents WHERE id = ANY($1) ORDER BY name", [[own, bo]])).rows;
    check("the leaver's agents are archived, a colleague's stay", kept.map((r: any) => [r.id, r.archived]), [[own, true], [bo, false]]);
    check("runs end with their own reasons, the machine closes", [(await runsOf(bo)).at(-1), (await runsOf(own)).at(-1), (await db.query("SELECT 1 FROM machine_shares").then((r: any) => r.rowCount))], [["cancelled", "machine_access_revoked"], ["cancelled", "owner_left"], 0]);
    check("no warnings of the server's own", w.warnings.filter((one) => !one.startsWith("link ")), []);
    tape.close();
  } finally {
    await db.end();
    await w.close();
  }
}
