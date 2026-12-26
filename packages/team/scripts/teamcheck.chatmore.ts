import { Tape, check, until, world, type Person, type World } from "./teamcheck.world.js";

/** What a person does with a chat besides talking: its queue, words into a running turn, pins, search, wake-ups, a project's lead, short prompts. */
export async function chatmore(): Promise<void> {
  let ahead = 0;
  const w = await world({ now: () => Date.now() + ahead, tickMs: 50 });
  try {
    await more(w, (ms) => (ahead += ms));
  } finally {
    await w.close();
  }
}

async function more(w: World, go: (ms: number) => void): Promise<void> {
  const [ann, bob, cat] = ["ann-cm", "bob-cm", "cat-cm"].map((name) => w.person(name)) as [Person, Person, Person];
  const mac = w.machine(bob, "mac");
  const dial = async (more: object = { says: true }): Promise<Tape> => {
    const line = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
    line.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, extensions: true, ...more });
    await line.wait((message) => message.type === "welcome");
    return line;
  };
  let tape = await dial();
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => {
    const id = `m${++asked}`;
    tape.send({ ...message, id });
    return tape.wait((answer) => answer.id === id);
  };
  const claim = async (): Promise<any[]> => (await ask({ type: "claim", max: 20 })).runs;
  const start = (run: any): Promise<any> => ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` });
  const finish = (run: any, text = "ok", outcome = "succeeded", error: unknown = null): Promise<any> => ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome, text, error, handover: null });
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "chatmore" })).body.id as string;
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: { status: number; body: any }): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];
  for (const who of [bob, cat]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const agent = async (name: string): Promise<string> => (await api(bob, "POST", "/agents", { name, machineId: mac.id, harness: "claude", cwd: "/tmp/x", maxRuns: 9, access: { mode: "public_to", targets: [{ type: "workspace" }] } })).body.id;
  const [ada, zed] = [await agent("Ada"), await agent("Zed")];
  const open = async (who = cat, agentId = ada): Promise<string> => (await api(who, "POST", "/chats", { agentId })).body.id;
  const send = (id: string, text: string, extra: object = {}, who = cat): Promise<any> => api(who, "POST", `/chats/${id}/messages`, { text, ...extra });
  const said = async (id: string, who = cat): Promise<any[]> => ((await api(who, "GET", `/chats/${id}/messages`)).body.messages ?? []).toReversed();
  const queue = async (id: string): Promise<string[]> => (await api(cat, "GET", `/chats/${id}/queue`)).body.waiting.map((one: any) => one.message.text);
  const turn = async (): Promise<any> => { const [run] = await claim(); if (run !== undefined) await start(run); return run; };

  // The queue.
  const c = await open();
  await send(c, "first");
  const running = await turn();
  const ids: Record<string, string> = {};
  for (const text of ["a", "b", "c", "d"]) ids[text] = (await send(c, text)).body.message.id;
  await api(cat, "POST", `/chats/${c}/queue/${ids["c"]}/front`);
  check("one is raised to the front", await queue(c), ["c", "a", "b", "d"]);
  await api(cat, "POST", `/chats/${c}/queue/reorder`, { messageIds: [ids["d"], ids["a"]] });
  check("those named change places among themselves", await queue(c), ["c", "d", "b", "a"]);
  check("nobody else touches it, and one not waiting is said", [(await api(bob, "POST", `/chats/${c}/queue/${ids["a"]}/front`)).status, (await api(ann, "DELETE", `/chats/${c}/queue`)).status, code(await api(cat, "POST", `/chats/${c}/queue/reorder`, { messageIds: [ids["a"], "n_none"] }))], [404, 404, [409, "not_waiting"]]);

  // Into the turn under way.
  check("one said now goes to the machine", (await api(cat, "POST", `/chats/${c}/queue/${ids["b"]}/now`)).body, { passed: true });
  const word = await tape.wait((message) => message.type === "say");
  check("with the turn it is for", [word.run, word.text, word.id], [running.run, "b", ids["b"]]);
  check("and is not begun beside", await claim(), []);
  tape.send({ type: "said", id: word.id, run: word.run, outcome: "delivered" });
  check("taken, it stands in the talk and waits no more", await until(async () => { const one = (await said(c)).find((each) => each.text === "b"); return one?.into === running.run && (await queue(c)).join() === "c,d,a"; }), true);
  await api(cat, "POST", `/chats/${c}/queue/${ids["d"]}/now`);
  await tape.wait((message) => message.type === "say" && message.id === ids["d"]);
  tape.send({ type: "said", id: ids["d"], run: running.run, outcome: "refused" });
  check("not taken, it is the next turn", await until(async () => (await queue(c))[0] === "d"), true);
  await api(cat, "POST", `/chats/${c}/queue/${ids["a"]}/now`);
  await tape.wait((message) => message.type === "say" && message.id === ids["a"]);
  go(61_000);
  await finish(running, "answered");
  const next = await turn();
  check("a machine that says nothing holds it up for a minute and no longer", ["d", "a"].some((text) => next?.prompt.includes(text)), true);
  await api(cat, "DELETE", `/chats/${c}/queue`);
  check("cleared, nothing waits, and what runs goes on", [await queue(c), (await api(cat, "GET", `/runs/${next.run}`)).body.status], [[], "running"]);

  // Failed and tried again; quoted.
  await finish(next, "", "failed", { code: "agent_error", message: "it broke" });
  const broke = (await said(c)).at(-1);
  check("only a failed answer is tried again, by its person", [code(await api(cat, "POST", `/chats/${c}/messages/${ids["b"]}/retry`))[0], (await api(bob, "POST", `/chats/${c}/messages/${broke.id}/retry`)).status], [404, 404]);
  const retried = await Promise.all([1, 2].map(() => api(cat, "POST", `/chats/${c}/messages/${broke.id}/retry`)));
  check("twice at once it is one turn", retried.map((one) => one.status).sort(), [201, 409]);
  const redo = await turn();
  check("of the same words", redo.prompt === next.prompt || ["d", "a"].some((text) => redo.prompt.includes(text)), true);
  await finish(redo, "QUOTABLE answer");
  const answer = (await said(c)).at(-1);
  const quoting = await send(c, "about that", { quoteId: answer.id });
  const other = await open();
  check("a message of another chat is not quoted", code(await send(other, "x", { quoteId: answer.id })), [409, "quoted_message_unavailable"]);
  const told = await turn();
  check("the quoted words go along", [quoting.body.message.quote.id, told.prompt.includes("QUOTABLE")], [answer.id, true]);
  await finish(told);

  // Pins and search.
  await api(cat, "PATCH", `/chats/${c}`, { pinned: true });
  await open();
  check("a pinned chat stands first", (await api(cat, "GET", "/chats")).body.chats[0].id, c);
  await api(cat, "PUT", `/chats/${c}/messages/${answer.id}/pin`);
  check("a pinned message is found again, by its person alone", [JSON.stringify((await api(cat, "GET", `/chats/${c}/pins`)).body).includes("QUOTABLE"), (await api(bob, "GET", `/chats/${c}/pins`)).status], [true, 404]);
  const pinned = [];
  for (const name of ["P1", "P2", "P3", "P4", "P5", "P6"]) pinned.push(code(await api(cat, "PUT", `/pinned-agents/${await agent(name)}`)));
  check("five agents at most", [pinned.slice(0, 5).every(([status]) => status < 300), pinned[5]], [true, [400, "too_many_pins"]]);
  const hits = async (who: Person, q: string): Promise<any[]> => (await api(who, "GET", `/chats/search?q=${encodeURIComponent(q)}`)).body.hits;
  check("one's own chats are searched and nobody else's", [(await hits(cat, "quotable")).map((one) => [one.chatId, one.messageId]), await hits(bob, "quotable"), await hits(ann, "quotable"), (await hits(cat, "100%_")).length], [[[c, answer.id]], [], [], 0]);

  // Wake-ups.
  const wake = await api(cat, "POST", `/chats/${other}/wakeups`, { instruction: "WAKEWORDS", inSeconds: 60 });
  check("a chat wakes its agent later, set by its person alone", [wake.status, (await api(bob, "POST", `/chats/${other}/wakeups`, { instruction: "x", inSeconds: 60 })).status, await claim()], [201, 404, []]);
  go(61_000);
  const woken = await until(async () => (await claim())[0]);
  check("at its time it does, in that chat", [woken?.chat?.id, woken?.prompt.includes("WAKEWORDS")], [other, true]);
  await start(woken);
  const robot: Person = { id: "", key: woken.token };
  check("the agent sets one in its own chat and in no other", [(await w.call(robot, "POST", `${at}/chats/${other}/wakeups`, { instruction: "later", inSeconds: 3_600 })).status, (await w.call(robot, "POST", `${at}/chats/${c}/wakeups`, { instruction: "x", inSeconds: 60 })).status >= 403], [201, true]);
  await w.call(robot, "POST", `${at}/chats/${other}/wakeups/silent`, { note: "nothing new", finish: true });
  await finish(woken, "SHOULDNOTBESAID");
  check("one that found nothing says nothing", JSON.stringify(await said(other)).includes("SHOULDNOTBESAID"), false);

  // A project and its lead.
  const shut = (await api(ann, "POST", "/projects", { name: "SHUTPROJECT", access: "private" })).body.id as string;
  const shown = (await api(cat, "POST", "/projects", { name: "SHOWNPROJECT" })).body.id as string;
  check("a chat is of a project its person sees", [(await api(cat, "PATCH", `/chats/${c}`, { projectId: shown })).body.projectId, (await api(cat, "PATCH", `/chats/${c}`, { projectId: shut })).status], [shown, 404]);
  await send(c, "in it");
  const within = await turn();
  check("and its agent is told", within?.prompt.includes("SHOWNPROJECT") || within?.instructions.includes("SHOWNPROJECT"), true);
  await finish(within);
  await api(cat, "PATCH", `/projects/${shown}`, { leadType: "agent", leadId: zed });
  const lead = await api(cat, "POST", `/projects/${shown}/chat`, {});
  const [again, others] = [await api(cat, "POST", `/projects/${shown}/chat`, {}), await api(bob, "GET", `/projects/${shown}/chat`)];
  const other2 = (await api(cat, "POST", "/projects", { name: "elsewhere" })).body.id as string;
  const leads = (one: any): string => one.body.chat?.id ?? one.body.id;
  check("a project has one chat with its lead", [lead.status < 300, typeof leads(lead), leads(again) === leads(lead), JSON.stringify(others.body).includes(leads(lead))], [true, "string", true, false]);
  check("and it is not taken out of its project", [(await api(cat, "GET", `/chats/${leads(lead)}`)).body.lead, code(await api(cat, "PATCH", `/chats/${leads(lead)}`, { projectId: other2 }))], [shown, [409, "lead_chat"]]);

  // Short prompts.
  const quick = (who: Person, body: object): Promise<any> => api(who, "POST", "/quick-actions", body);
  const own = await quick(cat, { title: "Mine", text: "PRIVATEPROMPT", visibility: "private" });
  const team = await quick(ann, { title: "Ours", text: "SHAREDPROMPT", visibility: "public" });
  check("one's own are one's own, the team's are made by staff", [own.status, team.status, (await quick(cat, { title: "x", text: "y", visibility: "public" })).status, (await api(bob, "GET", "/quick-actions")).body.actions.map((one: any) => one.title), (await api(bob, "PATCH", `/quick-actions/${own.body.id}`, { title: "z" })).status], [201, 201, 403, ["Ours"], 404]);
  await api(cat, "POST", `/chats/${other}/quick-actions/${team.body.id}/run`);
  const used = await turn();
  check("used in a chat its words are sent", used?.prompt.includes("SHAREDPROMPT"), true);
  await finish(used);
  const target = (await quick(cat, { title: "Review", text: "REVIEWTHIS", visibility: "private", target: { type: "agent", id: ada } })).body.id as string;
  const task = (await api(cat, "POST", "/tasks", { title: "t" })).body.id as string;
  await api(cat, "POST", `/tasks/${task}/quick-actions/${target}/run`);
  const reviewed = await turn();
  check("on a task they are a comment to its agent", [reviewed?.task?.id, reviewed?.prompt.includes("REVIEWTHIS")], [task, true]);
  await finish(reviewed);
  check("not on a task one does not see", (await api(bob, "POST", `/tasks/t_none/quick-actions/${team.body.id}/run`)).status, 404);

  const ticket = (await api(bob, "POST", "/tickets", {})).body.ticket as string;
  const feed = await Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${ticket}`);
  await until(() => feed.got.length > 1);
  await new Promise((resolve) => setTimeout(resolve, 200));
  check("nobody else's feed has a word of it", ["chat.changed", c, other].filter((one) => JSON.stringify(feed.got).includes(one)), []);
  feed.close();

  // An older machine.
  tape.close();
  tape = await dial({});
  await send(c, "working");
  const older = await turn();
  await send(c, "hurry", { now: true });
  check("one that takes no words into a turn stops it, and they are next", [(await tape.wait((message) => message.type === "cancel" && message.run === older.run)) !== null, tape.got.some((message) => message.type === "say")], [true, false]);
  await finish(older, "", "cancelled");
  check("at once", (await turn())?.prompt.includes("hurry"), true);
  tape.close();
}
