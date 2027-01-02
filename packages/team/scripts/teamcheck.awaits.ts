import { Tape, check, type Person, type World } from "./teamcheck.world.js";

interface Claimed {
  run: string;
  attempt: number;
  token: string;
  prompt: string;
}

export async function awaits(w: World): Promise<void> {
  const [ann, bob, cat, dan] = ["ann-aw", "bob-aw", "cat-aw", "dan-aw"].map((name) => w.person(name)) as [Person, Person, Person, Person];
  const mac = w.machine(ann, "mac");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [] });
  await tape.wait((message) => message.type === "welcome");
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => {
    const id = `w${++asked}`;
    tape.send({ ...message, id });
    return tape.wait((answer) => answer.id === id);
  };
  const claim = async (): Promise<Claimed[]> => (await ask({ type: "claim", max: 20 })).runs;
  const finish = async (run: Claimed): Promise<void> => {
    await ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` });
    await ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome: "succeeded", text: "done", error: null, handover: null });
  };
  const { w: ws } = await w.desk(ann, mac);
  const at = `/workspaces/${ws}`;
  const api = (who: { key: string } & Partial<Person>, method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<any> => w.call(who as Person, method, `${at}${path}`, body, headers);
  const code = (answer: { status: number; body: any }): unknown => [answer.status, answer.body?.error?.code ?? null];
  const link = (await api(ann, "POST", "/links", { role: "member" })).body.code as string;
  for (const who of [bob, cat]) await w.call(who, "POST", `/links/${link}/join`, {});
  const agent = async (name: string): Promise<string> =>
    (await api(ann, "POST", "/agents", { name, machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp/x" })).body.id;
  const [ben, cyd] = [await agent("Ben"), await agent("Cyd")];
  const to = (id: string): string => `[@x](mention://agent/${id})`;
  const make = async (title: string, more: Record<string, unknown> = {}): Promise<any> => (await api(ann, "POST", "/tasks", { title, ...more })).body;
  const say = (who: Person, on: string, text: string, more: Record<string, unknown> = {}, headers?: Record<string, string>): Promise<any> => api(who, "POST", `/tasks/${on}/comments`, { text, ...more }, headers);
  const read = async (on: string): Promise<any> => (await api(ann, "GET", `/tasks/${on}`)).body;
  const runs = async (on: string): Promise<any[]> => (await read(on)).runs;
  const live = async (on: string): Promise<unknown> => (await runs(on)).filter((one) => one.status === "queued").map((one) => [one.agentId, one.commentIds]);
  const waiting = async (on: string, id: string): Promise<any> => (await api(ann, "GET", `/tasks/${on}/comments`)).body.comments.find((one: any) => one.id === id)?.waiting;
  const left = async (on: string, id: string): Promise<unknown> => (await waiting(on, id))?.for.filter((one: any) => one.answeredAt === null).map((one: any) => one.personId) ?? null;
  const row = async (who: Person, on: string): Promise<any> => (await api(who, "GET", "/inbox")).body.rows.find((one: any) => one.taskId === on);
  const cleared = async (on: string): Promise<void> => {
    for (let held = await claim(); held.length > 0; held = await claim()) for (const run of held) await finish(run);
    check(`nothing waits on ${on.slice(0, 2)}`, await live(on), []);
  };

  const one = await make("the letter");
  const first = (await say(ann, one.id, `${to(ben)} wait for both`, { waitFor: [bob.id, cat.id, bob.id] })).body.comment;
  check("a held comment starts nobody and says whom it awaits, each once", [await live(one.id), first.waiting.agentIds, first.waiting.for.map((who: any) => [who.personId, who.answeredAt])], [[], [ben], [[bob.id, null], [cat.id, null]]]);
  check("the task says it too, with who asks", [(await read(one.id)).awaits, (await read(one.id)).awaitsBy], [[bob.id, cat.id], { [bob.id]: ann.id, [cat.id]: ann.id }]);
  check("those awaited are told as for an agent's question, the writer is not", [(await row(bob, one.id))?.kind, (await row(bob, one.id))?.level, (await row(cat, one.id))?.kind, await row(ann, one.id)], ["answer_awaited", "action_required", "answer_awaited", undefined]);
  const own = (await say(ann, one.id, `${to(ben)} and one thing more`, { parentId: first.id })).body.comment;
  check("nobody's word in that thread starts the held agent, the writer's and a named one included", await live(one.id), []);
  await say(cat, one.id, "not about that");
  check("a comment elsewhere is no answer", await left(one.id, first.id), [bob.id, cat.id]);
  const bobs = (await say(bob, one.id, `${to(ben)} drop the second paragraph`, { parentId: first.id })).body.comment;
  check("one has answered: the other is awaited, still nobody starts", [await left(one.id, first.id), await live(one.id), (await read(one.id)).awaits], [[cat.id], [], [cat.id]]);
  check("the one who answered has nothing to answer any more", (await row(bob, one.id))?.kind === "answer_awaited", false);
  const cats = (await say(cat, one.id, "fine with me", { parentId: bobs.id })).body.comment;
  check("the last answer starts it once, with every word of the thread in order", [await live(one.id), await waiting(one.id, first.id), (await read(one.id)).awaits], [[[ben, [first.id, own.id, bobs.id, cats.id]]], null, []]);
  const [went] = await claim();
  check("and the agent reads them all", ["wait for both", "one thing more", "drop the second paragraph", "fine with me"].map((text) => went!.prompt.includes(text)), [true, true, true, true]);
  check("it runs as the writer", (await runs(one.id)).map((run) => run.startedBy), [ann.id]);
  await finish(went!);
  await cleared(one.id);
  await say(bob, one.id, `${to(ben)} once more`, { parentId: first.id });
  check("the thread is an ordinary one again", ((await live(one.id)) as unknown[]).length, 1);
  await cleared(one.id);

  const two = await make("now");
  const held = (await say(ann, two.id, `${to(ben)} ${to(cyd)} later`, { waitFor: [bob.id], suppressAgentIds: [cyd] })).body.comment;
  check("an agent struck out is not held", held.waiting.agentIds, [ben]);
  const put = (who: Person, id: string, people: unknown): Promise<any> => api(who, "PUT", `/comments/${id}/waiting`, { for: people });
  await say(bob, two.id, `${to(cyd)} you can go`, { parentId: (await say(bob, two.id, "another thread")).body.comment.id });
  check("another thread and another agent go on as always", ((await live(two.id)) as [string, string[]][]).map(([id]) => id), [cyd]);
  await cleared(two.id);
  check("only the writer and those who run the workspace change it", [code(await put(cat, held.id, [])), code(await put(ann, held.id, [ann.id])), code(await put(ann, held.id, "bob"))], [[403, "forbidden"], [422, "bad_wait_for"], [422, "bad_wait_for"]]);
  check("somebody is added, somebody taken off", [(await put(ann, held.id, [cat.id])).body.waiting.for.map((who: any) => who.personId), (await row(cat, two.id))?.kind, (await row(bob, two.id))?.kind === "answer_awaited"], [[cat.id], "answer_awaited", false]);
  check("nobody left to wait for is a start", [(await put(ann, held.id, [])).body.waiting, await live(two.id)], [null, [[ben, [held.id]]]]);
  check("and it is over", [code(await put(ann, held.id, [bob.id])), (await row(cat, two.id))?.kind === "answer_awaited"], [[409, "not_waiting"], false]);
  await cleared(two.id);

  const three = await make("refused");
  const many = Array.from({ length: 21 }, (_, i) => `u_${i}`);
  check("oneself, a stranger, too many or no list are refused", await Promise.all([[ann.id], [dan.id], many, "bob"].map(async (waitFor) => code(await say(ann, three.id, `${to(ben)} x`, { waitFor })))), [[422, "bad_wait_for"], [422, "bad_wait_for"], [422, "bad_wait_for"], [422, "bad_wait_for"]]);
  check("and nothing was written", [(await api(ann, "GET", `/tasks/${three.id}/comments`)).body.comments, await live(three.id)], [[], []]);
  const plain = (await say(ann, three.id, "just a word", { waitFor: [bob.id] })).body.comment;
  check("with no agent to hold it is an ordinary comment", [plain.waiting, (await row(bob, three.id))?.kind === "answer_awaited"], [null, false]);
  const keyed = (): Promise<any> => say(ann, three.id, `${to(ben)} once`, { waitFor: [bob.id] }, { "idempotency-key": "same-wait" });
  const [a, b] = [await keyed(), await keyed()];
  check("the same key again is the same comment and one wait", [a.body.comment.id === b.body.comment.id, b.body.comment.waiting.for.length, await live(three.id)], [true, 1, []]);
  await api(ann, "PATCH", `/comments/${a.body.comment.id}`, { text: `${to(ben)} once, reworded` });
  check("rewording starts nothing", [await live(three.id), await left(three.id, a.body.comment.id)], [[], [bob.id]]);
  const answer = (await say(bob, three.id, "yes", { parentId: a.body.comment.id })).body.comment;
  const [words] = await claim();
  check("the agent gets the new words", [words!.prompt.includes("once, reworded"), words!.prompt.includes("yes")], [true, true]);
  await finish(words!);
  await api(bob, "DELETE", `/comments/${answer.id}`);
  check("an answer deleted after the start starts nothing and awaits nobody", [await live(three.id), await waiting(three.id, a.body.comment.id)], [[], null]);

  const four = await make("taken back");
  const both = (await say(ann, four.id, `${to(ben)} both`, { waitFor: [bob.id, cat.id] })).body.comment;
  const early = (await say(bob, four.id, "hasty", { parentId: both.id })).body.comment;
  await api(bob, "DELETE", `/comments/${early.id}`);
  check("an answer taken back is awaited again", [await left(four.id, both.id), (await row(bob, four.id))?.kind], [[bob.id, cat.id], "answer_awaited"]);
  await Promise.all([say(bob, four.id, "b", { parentId: both.id }), say(cat, four.id, "c", { parentId: both.id })]);
  check("two answers in one instant are one start", ((await live(four.id)) as [string, string[]][]).map(([id, plan]) => [id, plan.length]), [[ben, 3]]);
  await cleared(four.id);
  const race = (await say(ann, four.id, `${to(ben)} race`, { waitFor: [bob.id] })).body.comment;
  await Promise.all([say(bob, four.id, "now", { parentId: race.id }), put(ann, race.id, [])]);
  check("an answer and a start by hand are one start", ((await live(four.id)) as unknown[]).length, 1);
  await cleared(four.id);
  const gone = (await say(ann, four.id, `${to(ben)} gone`, { waitFor: [bob.id] })).body.comment;
  await api(ann, "DELETE", `/comments/${gone.id}`);
  check("deleted, it starts nobody and asks nobody", [await live(four.id), (await read(four.id)).awaits, (await row(bob, four.id))?.kind === "answer_awaited"], [[], [], false]);

  const five = await make("closed");
  const shut = (await say(ann, five.id, `${to(ben)} closing`, { waitFor: [bob.id] })).body.comment;
  await api(ann, "PATCH", `/tasks/${five.id}`, { status: "done" });
  check("a task that is done waits for nobody and starts nobody", [await waiting(five.id, shut.id), await live(five.id), (await row(bob, five.id))?.kind === "answer_awaited"], [null, [], false]);

  const six = await make("leaving");
  const last = (await say(ann, six.id, `${to(ben)} leaving`, { waitFor: [cat.id] })).body.comment;
  const mine = async (who: Person): Promise<unknown> => (await api(who, "GET", "/tasks")).body.tasks.filter((task: any) => task.awaits.includes(who.id)).map((task: any) => task.title);
  check("lists say what awaits me", [await mine(cat), await mine(bob)], [["leaving"], []]);
  await w.restartTeam();
  check("a restart forgets nothing", await left(six.id, last.id), [cat.id]);
  await api(ann, "DELETE", `/members/${cat.id}`);
  check("who leaves is not waited for", [await waiting(six.id, last.id), ((await live(six.id)) as [string, string[]][]).map(([id]) => id)], [null, [ben]]);
}
