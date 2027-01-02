import pg from "pg";
import { standing } from "../src/messengers/hooks.js";
import { Tape, check, sleep, world, type Person, type World } from "./teamcheck.world.js";

export async function narrow(_shared: World): Promise<void> {
  const w = await world({ tickMs: 50 }, Buffer.alloc(32, 7).toString("base64"));
  const db = new pg.Client({ connectionString: w.databaseUrl });
  db.on("error", () => {});
  await db.connect();
  try {
    const [boss, ann, bob, cat] = ["boss", "ann", "bob", "cat"].map((name) => w.person(`${name}-211`)) as [Person, Person, Person, Person];
    const ws = (await w.call(boss, "POST", "/workspaces", { name: "doors" })).body.id as string;
    const at = `/workspaces/${ws}`;
    const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
    const code = (a: any): [number, string | null] => [a.status, a.body?.error?.code ?? null];
    for (const who of [ann, bob, cat]) await w.call(who, "POST", `/links/${(await api(boss, "POST", "/links", { role: "member" })).body.code}/join`, {});
    const mac = w.machine(ann, "anns");
    const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
    tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], settings: true, extensions: true, places: true, chats: true, docs: true, processes: true, automations: true });
    await tape.wait((m) => m.type === "welcome");
    let claims = 0;
    const claim = async (): Promise<any[]> => {
      const id = `c${++claims}`;
      tape.send({ type: "claim", id, max: 20 });
      return (await tape.wait((m) => m.id === id))?.runs ?? [];
    };
    const put = (body: unknown): Promise<any> => api(ann, "PUT", `/machines/${mac.id}/access`, body);
    const runs = async (agent: string): Promise<number> => (await db.query("SELECT count(*)::int AS n FROM runs WHERE agent_id = $1", [agent])).rows[0].n;
    const everyone = { mode: "public_to", targets: [{ type: "workspace" }] };
    await put({ mode: "everyone" });
    const agent = async (who: Person, name: string): Promise<string> => (await api(who, "POST", "/agents", { machineId: mac.id, harness: "claude", name, access: everyone })).body.id;
    const open = await agent(bob, "Open");
    const closed = await agent(bob, "Closed");
    const anns = await agent(ann, "Anns");
    const both = [open, closed];

    const prepared = new Map<string, Record<string, string>>();
    for (const id of both) {
      const name = id === open ? "Open" : "Closed";
      const chat = (await api(cat, "POST", "/chats", { agentId: id })).body;
      const task = (await api(cat, "POST", "/tasks", { title: `plain ${name}` })).body;
      const pilot = (await api(cat, "POST", "/autopilots", { title: `P ${name}`, prompt: "p", mode: "run_only", assignee: { type: "agent", id } })).body;
      const quick = (await api(cat, "POST", "/quick-actions", { title: `Q ${name}`, text: "go", visibility: "private", target: { type: "agent", id } })).body;
      const made = await api(bob, "POST", "/squads", { name: `S ${name}`, leaderId: id });
      const project = (await api(cat, "POST", "/projects", { name: `R ${name}` })).body;
      await api(cat, "PATCH", `/projects/${project.id}`, { leadType: "agent", leadId: id });
      prepared.set(id, { chat: chat.id ?? chat.chat?.id, task: task.id, pilot: pilot.id ?? pilot.autopilot?.id, quick: quick.id, squad: (made.body.squad ?? made.body).id, project: project.id });
    }
    const doc = (await api(cat, "POST", "/docs", { title: "D", content: "x" })).body;
    const failedTask = async (id: string): Promise<string> => {
      const task = (await api(cat, "POST", "/tasks", { title: "to fail", agentId: id })).body;
      await db.query("UPDATE runs SET status = 'failed', finished_at = 1, error_code = 'x' WHERE task_id = $1", [task.id]);
      return task.id;
    };
    for (const id of both) prepared.get(id)!["failed"] = await failedTask(id);
    check("while the machine is open to all, everything was made", [...prepared.values()].flatMap((one) => Object.entries(one).filter(([, v]) => v === undefined).map(([k]) => k)), []);

    await put({ mode: "people", userIds: [bob.id] });
    await api(bob, "PATCH", `/agents/${closed}`, { access: { mode: "private" } });

    const shape = (answer: any): unknown => {
      const body = answer.body ?? {};
      const outcomes = (body.outcomes ?? body.triggers ?? body.agents ?? []).map?.((one: any) => [one.status ?? one.state ?? null, one.reason ?? one.code ?? null]) ?? [];
      return { status: answer.status, code: body.error?.code ?? null, outcomes, run: body.run?.id === undefined ? null : "made" };
    };
    const to = (id: string): string => `[@x](mention://agent/${id}) look`;
    const doors: [string, (id: string, p: Record<string, string>) => Promise<any>][] = [
      ["task made for it", (id) => api(cat, "POST", "/tasks", { title: "t", agentId: id })],
      ["task given to it", (id, p) => api(cat, "PATCH", `/tasks/${p["task"]}`, { agentId: id })],
      ["comment trial", (id, p) => api(cat, "POST", `/tasks/${p["task"]}/comments/preview`, { text: to(id) })],
      ["comment mention", (id, p) => api(cat, "POST", `/tasks/${p["task"]}/comments`, { text: to(id) })],
      ["squad mention", (_, p) => api(cat, "POST", `/tasks/${p["task"]}/comments`, { text: `[@s](mention://squad/${p["squad"]}) look` })],
      ["task for squad", (_, p) => api(cat, "POST", "/tasks", { title: "t", squadId: p["squad"] })],
      ["new chat", (id) => api(cat, "POST", "/chats", { agentId: id })],
      ["word into a chat", (_, p) => api(cat, "POST", `/chats/${p["chat"]}/messages`, { text: "hi" })],
      ["quick action", (_, p) => api(cat, "POST", `/tasks/${p["task"]}/quick-actions/${p["quick"]}/run`, {})],
      ["quick task", (id) => api(cat, "POST", "/quick-tasks", { agentId: id, text: "t", prompt: "t" })],
      ["autopilot made", (id) => api(cat, "POST", "/autopilots", { title: "n", prompt: "p", mode: "run_only", assignee: { type: "agent", id } })],
      ["autopilot run", (_, p) => api(cat, "POST", `/autopilots/${p["pilot"]}/run`, {})],
      ["wake-up", (id, p) => api(cat, "POST", `/tasks/${p["task"]}/wakeups`, { instruction: "look", agentId: id, inSeconds: 60 })],
      ["chat wake-up", (_, p) => api(cat, "POST", `/chats/${p["chat"]}/wakeups`, { instruction: "look", inSeconds: 60 })],
      ["squad made", (id) => api(cat, "POST", "/squads", { name: `n${Math.random()}`, leaderId: id })],
      ["project lead chat", (_, p) => api(cat, "POST", `/projects/${p["project"]}/chat`, {})],
      ["check-in", (_, p) => api(cat, "PUT", `/projects/${p["project"]}/checkin`, { enabled: true, seconds: 1800, instructions: "watch" })],
      ["document mention", (id) => api(cat, "POST", `/docs/${doc.id}/comments`, { text: to(id) })],
      ["retry", (_, p) => api(cat, "POST", `/tasks/${p["failed"]}/retry`, {})],
      ["release", (id) => api(cat, "POST", `/agents/${id}/release`, {})],
      ["pin", (id) => api(cat, "PUT", `/pinned-agents/${id}`, {})],
    ];
    for (const [name, door] of doors) {
      const before = [await runs(open), await runs(closed)];
      const [a, b] = [await door(open, prepared.get(open)!), await door(closed, prepared.get(closed)!)];
      const made = [(await runs(open)) - before[0]!, (await runs(closed)) - before[1]!];
      check(`${name}: as a closed agent, and no run`, [shape(a), made], [shape(b), [0, 0]]);
    }
    const linked = [await standing(db as never, { workspace_id: ws, agent_id: open }, cat.id, Date.now()), await standing(db as never, { workspace_id: ws, agent_id: closed }, cat.id, Date.now())];
    check("messenger: a linked account", linked, ["invocation_not_allowed", "invocation_not_allowed"]);

    const listed = async (who: Person, id: string): Promise<any> => (await api(who, "GET", "/agents")).body.agents.find((one: any) => one.id === id);
    const [seenOpen, seenClosed] = [await listed(cat, open), await listed(cat, closed)];
    check("the list shows her what a closed agent shows", [seenOpen.whyNot, seenOpen.may, Object.keys(seenOpen).toSorted()], [seenClosed.whyNot, seenClosed.may, Object.keys(seenClosed).toSorted()]);

    process.stdout.write("those who may\n");
    for (const who of [bob, ann]) {
      const made = await api(who, "POST", "/tasks", { title: "mine", agentId: open });
      check(`${who.id === bob.id ? "its owner" : "the machine's owner"} starts it`, [made.status, made.body.run?.status ?? null], [201, "queued"]);
    }

    process.stdout.write("her own run reaching it\n");
    const viaAnns = await api(cat, "POST", "/tasks", { title: "own machine owner's agent", agentId: anns });
    check("the machine owner's public agent is started by her on the narrow machine", [viaAnns.status, viaAnns.body.run?.status ?? null], [201, "queued"]);
    const mine = (await claim()).find((run) => run.agent.id === anns);
    const beforeRun = await runs(open);
    const asked = await w.call({ id: cat.id, key: mine!.token }, "POST", `${at}/tasks/${viaAnns.body.id}/comments`, { text: to(open) });
    check("an agent's run acting for her is refused", [(await runs(open)) - beforeRun, JSON.stringify(asked.body).includes("invocation_not_allowed") || asked.status >= 400], [0, true]);

    process.stdout.write("narrowed over runs\n");
    await put({ mode: "everyone" });
    await api(bob, "PATCH", `/agents/${closed}`, { access: everyone });
    await claim();
    const running = (await api(cat, "POST", "/tasks", { title: "running", agentId: open })).body;
    await claim();
    const queued = (await api(cat, "POST", "/tasks", { title: "queued", agentId: open })).body;
    const queuedClosed = (await api(cat, "POST", "/tasks", { title: "queued closed", agentId: closed })).body;
    check("open to all again, she starts it", [running.run?.status, queued.run?.status], ["queued", "queued"]);
    const narrowed = await put({ mode: "people", userIds: [bob.id] });
    check("narrowing asks nothing new, the agents stay", code(narrowed), [200, null]);
    await api(bob, "PATCH", `/agents/${closed}`, { access: { mode: "private" } });
    await claim();
    const ended = async (id: string): Promise<[string, string | null]> => {
      const row = (await db.query("SELECT status, error_code FROM runs WHERE task_id = $1", [id])).rows[0];
      return [row.status, row.error_code];
    };
    check("a queued one ends as losing the agent ends it", await ended(queued.id), await ended(queuedClosed.id));
    check("with that code", await ended(queued.id), ["cancelled", "invocation_not_allowed"]);
    check("a running one goes on, as it does then", await ended(running.id), ["claimed", null]);

    process.stdout.write("choosing people\n");
    const refused = await api(bob, "PATCH", `/agents/${open}`, { access: { mode: "public_to", targets: [{ type: "member", id: cat.id }, { type: "member", id: ann.id }] } });
    check("choosing her is refused, naming her alone", [code(refused), refused.body.error?.detail], [[400, "person_lacks_machine"], { userIds: [cat.id] }]);
    const making = await api(bob, "POST", "/agents", { machineId: mac.id, harness: "claude", name: "Third", access: { mode: "public_to", targets: [{ type: "member", id: cat.id }] } });
    check("and when making one", [code(making), (await db.query("SELECT count(*)::int AS n FROM agents WHERE name = 'Third'")).rows[0].n], [[400, "person_lacks_machine"], 0]);
    check("the machine's owner is chosen freely", code(await api(bob, "PATCH", `/agents/${open}`, { access: { mode: "public_to", targets: [{ type: "member", id: ann.id }] } })), [200, null]);
    await put({ mode: "people", userIds: [bob.id, cat.id] });
    await api(bob, "PATCH", `/agents/${open}`, { access: { mode: "public_to", targets: [{ type: "member", id: cat.id }] } });
    await put({ mode: "people", userIds: [bob.id] });
    check("one chosen before is marked to the agent's owner", (await api(bob, "GET", `/agents/${open}`)).body.lacking, [cat.id]);
    check("and to nobody else", [(await api(boss, "GET", `/agents/${open}`)).body.lacking, (await api(ann, "GET", `/agents/${open}`)).body.lacking], [undefined, undefined]);
    check("keeping her while adding the owner is not refused", code(await api(bob, "PATCH", `/agents/${open}`, { access: { mode: "public_to", targets: [{ type: "member", id: cat.id }, { type: "member", id: ann.id }] } })), [200, null]);
    const machine = async (who: Person): Promise<any> => (await api(who, "GET", "/machines")).body.machines.find((one: any) => one.id === mac.id);
    check("only one who may use it learns it is for chosen people", [(await machine(bob))?.chosenOnly, (await machine(cat))?.chosenOnly, (await machine(bob))?.access, (await machine(ann))?.chosenOnly], [true, undefined, undefined, undefined]);
    await sleep(100);
    check("no warnings of the server's own", w.warnings.filter((one) => !one.startsWith("link ")), []);
    tape.close();
  } finally {
    await db.end();
    await w.close();
  }
}
