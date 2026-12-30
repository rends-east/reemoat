import { Tape, check, sleep, until, type Person, type World } from "./teamcheck.world.js";

/** Squads: a leader who gives work out, members who hand it on, and who is started by whose word. */
export async function squads(w: World): Promise<void> {
  const [ann, bob, cat, dan] = ["ann-sq", "bob-sq", "cat-sq", "dan-sq"].map((name) => w.person(name)) as [Person, Person, Person, Person];
  const mac = w.machine(ann, "mac");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true });
  await tape.wait((message) => message.type === "welcome");
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => {
    const id = `q${++asked}`;
    tape.send({ ...message, id });
    return tape.wait((answer) => answer.id === id);
  };
  const claim = async (): Promise<any[]> => (await ask({ type: "claim", max: 20 })).runs;
  const start = (run: any): Promise<any> => ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` });
  const finish = (run: any, text = "", outcome = "succeeded", failure: string | null = null): Promise<any> =>
    ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome, text, error: failure === null ? null : { code: failure, message: "no luck" }, handover: null });

  const { w: ws, agent: lea } = await w.desk(ann, mac);
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: { status: number; body: any }): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];
  const agent = async (name: string, more: Record<string, unknown> = {}): Promise<string> => (await api(ann, "POST", "/agents", { name, machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp/x", maxRuns: 9, ...more })).body.id;
  await api(ann, "PATCH", `/agents/${lea}`, { maxRuns: 9, name: "Lea" });
  const [max, mia, out, shy] = [await agent("Max"), await agent("Mia"), await agent("Out"), await agent("Shy", { access: { mode: "private" } })];
  for (const who of [bob, cat, dan]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const shown = (await api(ann, "POST", "/projects", { name: "shown" })).body.id as string;
  await api(ann, "PATCH", `/members/${dan.id}`, { role: "guest", projects: [shown] });
  const feedDan = await Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await api(dan, "POST", "/tickets", {})).body.ticket}`);

  const make = async (who: Person, body: Record<string, unknown>): Promise<any> => { const made = await api(who, "POST", "/squads", { name: "Crew", leaderId: lea, ...body }); return made.status === 201 ? (made.body.squad ?? made.body) : made; };
  const call = (id: string, name = "x", type = "agent"): string => `[@${name}](mention://${type}/${id})`;
  const drain = async (): Promise<void> => { for (let runs = await claim(); runs.length > 0; runs = await claim()) for (const run of runs) await finish(run, "", "cancelled"); };
  const names: Record<string, string> = { [lea]: "Lea", [max]: "Max", [mia]: "Mia", [out]: "Out", [shy]: "Shy" };
  /** Who is started, by name. */
  const called = async (runs: any[]): Promise<string[]> => runs.map((run) => names[run.agent.id] ?? "?").toSorted();
  /** Under the comment that started its run, where one did. */
  const say = async (run: any, task: string, text: string): Promise<any> => {
    const parentId = (await api(ann, "GET", `/runs/${run.run}`)).body.triggerCommentId;
    return w.call({ id: "", key: run.token }, "POST", `${at}/tasks/${task}/comments`, { text, ...(parentId !== null && { parentId }) });
  };
  const task = async (body: Record<string, unknown>, who: Person = ann): Promise<any> => (await api(who, "POST", "/tasks", { title: "job", ...body })).body;
  const read = async (id: string, who: Person = ann): Promise<any> => (await api(who, "GET", `/tasks/${id}`)).body;

  // Who may.
  const crew = await make(bob, {});
  check("any member makes one, its leader is in it", [crew.name, crew.routing, crew.leaderId, crew.members?.map((one: any) => [one.type, one.id]), crew.createdBy, crew.may?.change], ["Crew", "leader", lea, [["agent", lea]], bob.id, true]);
  check("a guest has none, and cannot tell which there are", (await Promise.all([api(dan, "GET", "/squads"), api(dan, "GET", `/squads/${crew.id}`), api(dan, "GET", "/squads/sq_none"), make(dan, {})])).map(code), Array(4).fill([403, "forbidden"]));
  check("another member sees it and changes nothing", [(await api(cat, "GET", `/squads/${crew.id}`)).status, code(await api(cat, "PATCH", `/squads/${crew.id}`, { name: "x" })), code(await api(cat, "DELETE", `/squads/${crew.id}`)), code(await api(cat, "POST", `/squads/${crew.id}/members`, { type: "agent", id: max }))], [200, [403, "forbidden"], [403, "forbidden"], [403, "forbidden"]]);
  check("one may not lead with an agent one may not start", [(await make(bob, { leaderId: shy })).status, (await make(bob, { leaderId: "g_none" })).status, (await make(bob, { name: "" })).status, (await make(bob, { routing: "chaos" })).status], [403, 400, 400, 400]);
  const add = (id: string, type = "agent", role = "", who: Person = bob, on: string = crew.id): Promise<any> => api(who, "POST", `/squads/${on}/members`, { type, id, role });
  check("members come in once", [(await add(max, "agent", "writes")).status < 300, (await add(mia, "agent", "reviews")).status < 300, (await add(cat.id, "person", "decides")).status < 300, (await add(max)).status, (await add(shy)).status, (await add("g_none")).status, (await add(dan.id, "person")).status], [true, true, true, 409, 403, 400, 400]);
  check("the leader is not taken out", (await api(bob, "DELETE", `/squads/${crew.id}/members?type=agent&id=${lea}`)).status, 400);
  const briefs = (await api(bob, "GET", `/squads/${crew.id}/briefs`)).body.briefs;
  const of = (id: string): string => briefs?.find((one: any) => one.agentId === id)?.text ?? "";
  check("what each is told can be read", [briefs?.length, of(lea).includes(`mention://agent/${max}`), of(lea).includes("writes"), of(max).includes("writes"), of(max).includes("reviews")], [3, true, true, true, true]);
  const status = (await api(cat, "GET", `/squads/${crew.id}/status`)).body;
  check("and how each is doing", JSON.stringify(status).includes("idle"), true);

  // Its task: the leader first.
  const job = await task({ squadId: crew.id });
  check("its task is its leader's", [job.squadId, job.agentId, job.run?.agentId, (await read(job.id)).squadId], [crew.id, lea, lea, crew.id]);
  check("a squad and an agent at once is refused", [(await api(ann, "POST", "/tasks", { title: "x", squadId: crew.id, agentId: max })).status, (await api(ann, "POST", "/tasks", { title: "x", squadId: "sq_none" })).status >= 400], [400, true]);
  const [lead] = await claim();
  check("the leader is told how to lead, and whom", [lead?.prompt.includes(`mention://agent/${max}`), lead?.prompt.includes("team_squad_decide")], [true, true]);
  await start(lead);
  const handed = await say(lead, job.id, `${call(max, "Max")} write it`);
  const decided = await w.call({ id: "", key: lead.token }, "POST", `${at}/tasks/${job.id}/squad-decision`, { action: "action", note: "Max writes" });
  check("he hands it to one", [handed.status, decided.status], [201, 201]);
  await finish(lead, "handed over");
  const first = await claim();
  check("and that one starts, nobody else", await called(first), ["Max"]);
  check("who knows his place", [first[0].prompt.includes("writes"), first[0].prompt.includes("team_squad_decide")], [true, false]);
  await start(first[0]);
  await say(first[0], job.id, "written, see above");
  await finish(first[0]);
  const back = await claim();
  check("done, the leader hears of it", await called(back), ["Lea"]);
  await start(back[0]);
  const quiet = await w.call({ id: "", key: back[0].token }, "POST", `${at}/tasks/${job.id}/squad-decision`, { action: "no_action", note: "all is well" });
  const before = (await api(ann, "GET", `/tasks/${job.id}/comments`)).body.comments.length;
  const hush = await say(back[0], job.id, "one more word");
  await finish(back[0], "FINALWORDS");
  check("nothing to do is said once, and then nothing", [quiet.status, hush.status, (await api(ann, "GET", `/tasks/${job.id}/comments`)).body.comments.length - before, (await claim()).length], [201, 409, 0, 0]);
  check("only the leader decides", [(await w.call(ann, "POST", `${at}/tasks/${job.id}/squad-decision`, { action: "action", note: "x" })).status], [403]);

  // Whose word starts whom.
  const told = async (text: string, who: Person = ann, more: Record<string, unknown> = {}): Promise<string[]> => {
    await api(who, "POST", `/tasks/${job.id}/comments`, { text, ...more });
    const runs = await claim();
    for (const run of runs) await finish(run, "", "cancelled");
    return called(runs);
  };
  check("a person's word goes to the leader, a named one to whom it names", [await told("how is it?"), await told(`${call(mia)} look`), await told(`${call(crew.id, "Crew", "squad")} go`)], [["Lea"], ["Mia"], ["Lea"]]);
  const failing = async (): Promise<string[]> => {
    await api(ann, "POST", `/tasks/${job.id}/comments`, { text: `${call(max)} try` });
    const [run] = await claim();
    await start(run);
    await finish(run, "", "failed", "agent_error");
    const next = await claim();
    for (const one of next) await finish(one, "", "cancelled");
    return called(next);
  };
  check("a member who fails is the leader's to know", await failing(), ["Lea"]);
  await drain();
  const elsewhere = await task({ agentId: out });
  await drain();
  await api(ann, "POST", `/tasks/${elsewhere.id}/comments`, { text: `${call(crew.id, "Crew", "squad")} help` });
  const guests = await claim();
  check("on another's task the squad is asked through its leader, and the task stays", [await called(guests), (await read(elsewhere.id)).agentId, (await read(elsewhere.id)).squadId ?? null], [["Lea"], out, null]);
  await drain();

  // From one to the next, without the leader.
  const line = await make(ann, { name: "Line", routing: "direct" });
  for (const id of [max, mia]) await add(id, "agent", "", ann, line.id);
  const relay = await task({ squadId: line.id });
  let [turn] = await claim();
  check("a direct squad begins with its leader too", names[turn.agent.id], "Lea");
  await start(turn);
  await say(turn, relay.id, `${call(max)} first`);
  await finish(turn);
  const passed: string[] = [];
  for (let i = 0; i < 9; i += 1) {
    const runs = await claim();
    if (runs.length !== 1) { passed.push(`${runs.length} runs`); break; }
    turn = runs[0];
    passed.push(names[turn.agent.id] ?? "?");
    await start(turn);
    if (turn.agent.id === lea) break;
    const word = await say(turn, relay.id, `${call(turn.agent.id === max ? mia : max)} your turn`);
    if (word.status !== 201) passed.push(JSON.stringify(word.body));
    await finish(turn);
  }
  check("two who only pass it to and fro are stopped, and the leader called", passed, ["Max", "Mia", "Max", "Mia", "Lea"]);
  await finish(turn, "", "cancelled");
  await drain();
  const [silent] = await (async () => { await api(ann, "POST", `/tasks/${relay.id}/comments`, { text: `${call(max)} tell` }); return claim(); })();
  await start(silent);
  await say(silent, relay.id, `${call(cat.id, "cat", "member")} is this right?`);
  await finish(silent);
  check("who asks a person starts nobody", await called(await claim()), []);

  // The leader changes; the squad goes.
  const change = await api(ann, "PATCH", `/squads/${line.id}`, { leaderId: mia });
  check("another leads: his open tasks follow, nothing starts", [change.status, (await read(relay.id)).agentId, (await claim()).length], [200, mia, 0]);
  const pilot = (await api(ann, "POST", "/autopilots", { title: "Crew work", prompt: "do", mode: "create_task", assignee: { type: "squad", id: line.id } })).body;
  const pilotId = (pilot.autopilot ?? pilot).id;
  const fired = (await api(ann, "POST", `/autopilots/${pilotId}/run`, {})).body;
  check("an autopilot gives work to a squad", [fired.status, (await read(fired.taskId)).squadId, (await read(fired.taskId)).agentId], ["task_created", line.id, mia]);
  await drain();
  check("it is put away for good", [(await api(ann, "DELETE", `/squads/${line.id}`)).status, code(await api(ann, "DELETE", `/squads/${line.id}`))[0], (await api(ann, "GET", "/squads")).body.squads.some((one: any) => one.id === line.id), (await read(relay.id)).squadId ?? null, (await read(relay.id)).agentId], [204, 400, false, null, mia]);
  const heir = (await api(ann, "GET", `/autopilots/${pilotId}`)).body.autopilot.assignee;
  check("its autopilot is its leader's now", heir, { type: "agent", id: mia });
  check("no task is given to it any more", code(await api(ann, "POST", "/tasks", { title: "x", squadId: line.id })), [409, "squad_archived"]);
  await api(ann, "DELETE", `/members/${cat.id}`);
  check("a person who leaves is out of every squad", (await api(ann, "GET", `/squads/${crew.id}`)).body.members?.some((one: any) => one.id === cat.id) ?? (await api(ann, "GET", `/squads/${crew.id}`)).body.squad.members.some((one: any) => one.id === cat.id), false);

  // What a guest is told.
  const inShown = await task({ squadId: crew.id, projectId: shown });
  await drain();
  const seen = await read(inShown.id, dan);
  const last = (await api(ann, "POST", "/tasks", { title: "last-sq", projectId: shown })).body.id as string;
  await feedDan.wait((message) => message.data?.id === last);
  const words = JSON.stringify(feedDan.got.filter((one) => one.data?.id === inShown.id || one.kind?.startsWith("squad")));
  check("a guest sees the task and not the squad", [seen.id, seen.squadId ?? null, words.includes(crew.id), JSON.stringify((await api(dan, "GET", `/tasks/${inShown.id}/timeline`)).body).includes("squad")], [inShown.id, null, false, false]);
  await sleep(50);
  await until(() => true);
  for (const one of [feedDan, tape]) one.close();
}
