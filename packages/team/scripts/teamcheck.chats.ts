import { Tape, check, until, type Person, type World } from "./teamcheck.world.js";

/** One person talks with one agent: nobody else sees it, no word is lost, and one turn runs at a time. */
export async function chats(w: World): Promise<void> {
  const [ann, bob] = ["ann-h", "bob-h"].map((name) => w.person(name)) as [Person, Person];
  const mac = w.machine(ann, "mac");
  const dial = async (): Promise<Tape> => {
    const line = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
    line.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true });
    await line.wait((message) => message.type === "welcome");
    return line;
  };
  let tape = await dial();
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => {
    const id = `k${++asked}`;
    tape.send({ ...message, id });
    return tape.wait((answer) => answer.id === id);
  };
  const claim = async (): Promise<any[]> => (await ask({ type: "claim", max: 20 })).runs;
  const start = (run: any, session = `s_${run.run}`): Promise<any> => ask({ type: "run_started", run: run.run, attempt: run.attempt, session });
  const finish = (run: any, outcome: string, text: string, error: unknown = null): Promise<any> => ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome, text, error, handover: null });
  const { w: ws, agent: ada } = await w.desk(ann, mac);
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: { status: number; body: any }): unknown => [answer.status, answer.body?.error?.code ?? null];
  await w.call(bob, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const open = async (who = ann): Promise<string> => (await api(who, "POST", "/chats", { agentId: ada })).body.id;
  const send = (id: string, text: string, more: Record<string, unknown> = {}, who = ann): Promise<any> => api(who, "POST", `/chats/${id}/messages`, { text, ...more });
  const said = async (id: string, who = ann): Promise<any[]> => ((await api(who, "GET", `/chats/${id}/messages`)).body.messages ?? []).toReversed();
  const lines = async (id: string, who = ann): Promise<unknown> => (await said(id, who)).map((one) => [one.by, one.kind, one.text]);
  const feed = async (who: Person): Promise<Tape> => Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await w.call(who, "POST", `${at}/tickets`, {})).body.ticket}`);

  // A turn there and back.
  const c = await open(bob);
  const one = await send(c, "SECRETHELLO", {}, bob);
  check("a message is taken, with its run", [one.status, one.body.message?.text, one.body.run?.status, one.body.waiting], [201, "SECRETHELLO", "queued", false]);
  const [turn] = await claim();
  check("the machine gets a chat and no task", [turn?.task, turn?.chat?.id, turn?.prompt.includes("SECRETHELLO"), turn?.resume], [null, c, true, null]);
  await start(turn, "s_first");
  await finish(turn, "succeeded", "HELLOBACK");
  check("the answer is there, whole", (await said(c, bob)).map((each) => [each.by, each.kind, each.text]), [["person", "message", "SECRETHELLO"], ["agent", "message", "HELLOBACK"]]);
  check("and unread until read", [(await api(bob, "GET", `/chats/${c}`)).body.unread, (await api(bob, "POST", `/chats/${c}/read`, {})).status, (await api(bob, "GET", `/chats/${c}`)).body.unread], [1, 204, 0]);
  check("it says whose machine it is", (await api(bob, "GET", `/chats/${c}`)).body.machineOwner, ann.id);

  // Nobody else's.
  check("to anybody else, an owner too, it is not there", [(await api(ann, "GET", `/chats/${c}`)).status, (await api(ann, "GET", `/chats/${c}/messages`)).status, (await send(c, "x")).status, (await api(ann, "GET", "/chats?status=all")).body.chats, (await api(ann, "GET", `/runs/${turn.run}`)).status, (await api(ann, "GET", `/runs/${turn.run}/events`)).status], [404, 404, 404, [], 404, 404]);
  check("nor among the tasks", JSON.stringify((await api(bob, "GET", "/tasks")).body).includes(c), false);

  // The same session goes on.
  await send(c, "again", {}, bob);
  const [next] = await claim();
  check("the next turn goes on in the same session, with this message alone", [next?.resume, next?.prompt.includes("again"), next?.prompt.includes("SECRETHELLO")], ["s_first", true, false]);
  await start(next, "s_first");

  // Waiting, editing, taking back.
  const later = await send(c, "second", {}, bob);
  const third = await send(c, "third", {}, bob);
  check("while a turn runs the next ones wait, out of the feed", [later.body.waiting, third.body.waiting, (await said(c, bob)).at(-1)?.text], [true, true, "again"]);
  check("and no second turn of a chat runs beside", await claim(), []);
  const queue = async (who = bob): Promise<any> => (await api(who, "GET", `/chats/${c}/queue`)).body;
  check("the queue is in order", [(await queue()).head?.run?.id, (await queue()).waiting.map((each: any) => each.message.text)], [next.run, ["second", "third"]]);
  check("a waiting one is changed", (await api(bob, "PATCH", `/chats/${c}/queue/${later.body.message.id}`, { text: "second, better" })).status, 200);
  check("or taken back into a draft", [(await api(bob, "DELETE", `/chats/${c}/queue/${third.body.message.id}?keep=1`)).status, (await api(bob, "GET", "/chats/drafts")).body.drafts.map((each: any) => [each.chatId, each.text])], [204, [[c, "third"]]]);
  await finish(next, "succeeded", "answer two");
  const [after] = await claim();
  check("then the next goes, as it was changed, below the answer", [after?.prompt.includes("second, better"), (await said(c, bob)).slice(-2).map((each) => each.text)], [true, ["answer two", "second, better"]]);
  check("once taken it is changed no more", code(await api(bob, "PATCH", `/chats/${c}/queue/${later.body.message.id}`, { text: "late" })), [409, "not_waiting"]);

  // Stopping.
  await start(after, "s_first");
  await api(bob, "POST", `/chats/${c}/stop`, {});
  check("the machine is told to stop", (await tape.wait((message) => message.type === "cancel" && message.run === after.run)) !== null, true);
  await finish(after, "cancelled", "");
  check("stopped before a word, the message comes back as a draft", [(await said(c, bob)).at(-1)?.text, (await api(bob, "GET", "/chats/drafts")).body.drafts.some((each: any) => each.text === "second, better")], ["answer two", true]);
  check("with nothing running, there is nothing to stop", code(await api(bob, "POST", `/chats/${c}/stop`, {})), [409, "nothing_running"]);

  // Ends without an answer.
  const d = await open();
  await send(d, "quiet");
  const [quiet] = await claim();
  await start(quiet);
  await finish(quiet, "succeeded", "");
  await send(d, "break");
  const [broken] = await claim();
  await start(broken);
  await finish(broken, "failed", "", { code: "agent_error", message: "it broke" });
  check("silence and failure are both said", ((await lines(d)) as unknown[][]).map((each) => each.slice(0, 2)), [["person", "message"], ["agent", "no_response"], ["person", "message"], ["agent", "error"]]);
  await finish(broken, "failed", "", { code: "agent_error", message: "it broke" });
  check("a result told twice is written once", (await said(d)).length, 4);

  // The same key, bad messages, two at once.
  const [k1, k2] = [await send(d, "keyed", { key: "a1" }), await send(d, "keyed", { key: "a1" })];
  check("a key makes one message", [k1.body.message?.id === k2.body.message?.id, code(await send(d, "other", { key: "a1" }))], [true, [409, "key_reused"]]);
  check("nothing said is refused", (await send(d, "  \n ")).status, 400);
  const [run3] = await claim();
  await start(run3);
  const both = await Promise.all([send(d, "p1"), send(d, "p2")]);
  await finish(run3, "succeeded", "ok");
  const taken = await claim();
  check("two at once become two turns, one after the other", [both.map((each) => each.status), taken.length], [[201, 201], 1]);
  await start(taken[0]);

  // What its agent may do.
  const as = { id: "", key: taken[0].token as string };
  const own = await w.call(as, "GET", `${at}/chats/${d}/messages`);
  check("the agent reads its own chat and no other", [own.status, (await w.call(as, "GET", `${at}/chats/${c}/messages`)).status >= 403], [200, true]);
  check("it cannot speak for the person", (await w.call(as, "POST", `${at}/chats/${d}/messages`, { text: "me" })).status >= 403, true);
  const made = await w.call(as, "POST", `${at}/tasks`, { title: "from the chat" });
  check("it makes a task in the person's name", [made.status, (await api(ann, "GET", `/tasks/${made.body.id}`)).body.createdBy], [201, ann.id]);
  await finish(taken[0], "succeeded", "made it");

  // A machine that forgets its turn, and a failure that is tried again.
  const [rest] = await claim();
  await start(rest);
  await finish(rest, "succeeded", "and that");
  const f = await open(bob);
  await send(f, "carry this", {}, bob);
  const lose = async (): Promise<void> => {
    tape.close();
    await until(() => tape.closed);
    tape = await dial();
  };
  const [held] = await claim();
  await start(held, "s_held");
  await send(f, "and then this", {}, bob);
  await lose();
  const [again] = await claim();
  check("a turn its machine lost is tried again, before what waits, and nothing is said", [again?.prompt.includes("carry this"), again?.resume, await lines(f, bob)], [true, "s_held", [["person", "message", "carry this"]]]);
  await start(again, "s_held");
  await lose();
  check("lost twice, the chat says so once", (await said(f, bob)).slice(0, 2).map((each) => [each.kind, each.error?.code ?? null]), [["message", null], ["error", "machine_lost"]]);
  const [onward] = await claim();
  check("and what waited goes on", [onward?.prompt.includes("and then this"), (await said(f, bob)).at(-1)?.text], [true, "and then this"]);
  await start(onward, "s_held");
  await finish(onward, "failed", "", { code: "provider_network", message: "no line" });
  const [retried] = await claim();
  await start(retried, "s_held");
  await finish(retried, "succeeded", "got there");
  check("a failure tried again leaves only the answer", (await lines(f, bob) as unknown[]).slice(-2), [["person", "message", "and then this"], ["agent", "message", "got there"]]);

  // One who leaves, and comes back.
  await send(f, "last words", {}, bob);
  await send(f, "never sent", {}, bob);
  const [parting] = await claim();
  await start(parting, "s_held");
  const before = (await said(f, bob)).length;
  check("a member with chats is let go", (await api(ann, "DELETE", `/members/${bob.id}`)).status, 204);
  check("the turn is told to stop", (await tape.wait((message) => message.type === "cancel" && message.run === parting.run)) !== null, true);
  await finish(parting, "cancelled", "");
  check("nothing of theirs is run any more", [await claim(), (await api(bob, "GET", `/chats/${f}`)).status], [[], 404]);
  await w.call(bob, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  check("back again, the chat is there as it was", [(await api(bob, "GET", `/chats/${f}`)).status, (await said(f, bob)).length >= before - 1], [200, true]);

  // Archive and delete.
  await api(ann, "PATCH", `/chats/${d}`, { status: "archived" });
  check("archived, nothing more is sent, all is read", [code(await send(d, "x")), (await said(d)).length > 0, (await api(ann, "GET", "/chats")).body.chats.length], [[409, "chat_archived"], true, 0]);
  const e = await open();
  await send(e, "doomed");
  const doomed = (await claim()).find((run) => run.chat?.id === e);
  await start(doomed);
  check("only a chat out of the archive is deleted", code(await api(ann, "DELETE", `/chats/${e}`)), [409, "chat_active"]);
  await api(ann, "PATCH", `/chats/${e}`, { status: "archived" });
  check("archived while it works, and deleted", (await api(ann, "DELETE", `/chats/${e}`)).status, 204);
  check("the machine is told, and twice is not there", [(await tape.wait((message) => message.type === "cancel" && message.run === doomed.run)) !== null, (await api(ann, "DELETE", `/chats/${e}`)).status], [true, 404]);
  check("a late word about it is answered", typeof (await finish(doomed, "succeeded", "late"))?.type, "string");

  // The feed tells its person alone.
  const [hers, his] = [await feed(ann), await feed(bob)];
  const last = (await api(ann, "POST", "/tasks", { title: "last" })).body.id as string;
  await hers.wait((message) => message.data?.id === last);
  await his.wait((message) => message.data?.id === last);
  check("his feed tells of his chat", his.got.some((message) => message.kind === "chat.changed" && message.data?.chatId === c), true);
  check("hers has nothing of it, not a word nor a run", ["SECRETHELLO", "HELLOBACK", c, turn.run].filter((word) => JSON.stringify(hers.got).includes(word)), []);

  // An old daemon.
  const old = w.machine(ann, "old");
  const oldTape = await Tape.open(`${w.url}/team/v1/machine/link`, old.key);
  oldTape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [] });
  await oldTape.wait((message) => message.type === "welcome");
  const slow = (await api(ann, "POST", "/agents", { name: "Old", machineId: old.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp/x" })).body.id;
  check("a daemon that knows no chats is not sent one", code(await api(ann, "POST", "/chats", { agentId: slow })), [409, "machine_outdated"]);
  for (const socket of [hers, his, tape, oldTape]) socket.close();
}
