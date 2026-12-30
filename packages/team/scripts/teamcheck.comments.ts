import { Tape, check, until, type Person, type World } from "./teamcheck.world.js";

interface Held {
  run: string;
  attempt: number;
  prompt: string;
  token: string;
  resume: string | null;
  task: { id: string };
  agent: { id: string };
}

export async function comments(w: World): Promise<void> {
  const make = (name: string): Person => {
    const who = w.person(name);
    w.db.prepare("INSERT INTO user_emails (user_id, email, email_folded, verified_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(who.id, `${name}@example.com`, `${name}@example.com`, Date.now(), Date.now());
    return who;
  };
  const [ann, bob, gus] = ["ann-c", "bob-c", "gus-c"].map(make) as [Person, Person, Person];
  const mac = w.machine(ann, "mac");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [] });
  await tape.wait((message) => message.type === "welcome");
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => {
    const id = `k${++asked}`;
    tape.send({ ...message, id });
    return tape.wait((answer) => answer.id === id);
  };
  const claim = async (max = 20): Promise<Held[]> => (await ask({ type: "claim", max })).runs;
  const start = (run: Held, session = `s_${run.run}`): Promise<any> => ask({ type: "run_started", run: run.run, attempt: run.attempt, session });
  const finish = (run: Held, text: string, outcome = "succeeded", error: { code: string; message: string } | null = null): Promise<any> =>
    ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome, text, error, handover: null });
  /** Claims, starts and ends whatever waits. */
  const drain = async (): Promise<void> => {
    for (let held = await claim(); held.length > 0; held = await claim()) for (const run of held) [await start(run), await finish(run, "done")];
  };

  const { w: ws, agent: ada } = await w.desk(ann, mac);
  const at = `/workspaces/${ws}`;
  const code = (answer: { status: number; body: any }): unknown => [answer.status, answer.body?.error?.code ?? null];
  const agent = async (name: string): Promise<string> => (await w.call(ann, "POST", `${at}/agents`, { name, machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp/x" })).body.id;
  const [ben, cyd] = [await agent("Ben"), await agent("Cyd")];
  const project = (await w.call(ann, "POST", `${at}/projects`, { name: "open" })).body.id as string;
  for (const [who, role, projects] of [[bob, "member", undefined], [gus, "guest", [project]]] as const) {
    const invitation = (await w.call(ann, "POST", `${at}/invitations`, { email: `${who === bob ? "bob" : "gus"}-c@example.com`, role, projects })).body.id;
    await w.call(who, "POST", `/invitations/${invitation}/accept`, {});
  }
  const task = async (body: Record<string, unknown> = {}): Promise<any> => (await w.call(ann, "POST", `${at}/tasks`, { title: "t", projectId: project, ...body })).body;
  const patch = (id: string, body: unknown): Promise<any> => w.call(ann, "PATCH", `${at}/tasks/${id}`, body);
  const runsOf = async (id: string): Promise<any[]> => (await w.call(ann, "GET", `${at}/tasks/${id}`)).body.runs;
  const thread = async (id: string, who = ann): Promise<any[]> => (await w.call(who, "GET", `${at}/tasks/${id}/comments`)).body.comments;
  const say = (who: Person, on: string, text: string, more: Record<string, unknown> = {}, headers?: Record<string, string>): Promise<any> =>
    w.call(who, "POST", `${at}/tasks/${on}/comments`, { text, ...more }, headers);
  const as = (run: Held, method: string, path: string, body?: unknown): Promise<any> => w.call({ id: "", key: run.token }, method, `${at}${path}`, body);
  const to = (id: string, name = "x"): string => `[@${name}](mention://agent/${id})`;
  const outcomes = (answer: any): unknown => answer.body.outcomes.map((one: any) => [one.id, one.status, one.reason]);
  const started = async (id: string): Promise<string[]> => (await runsOf(id)).filter((one) => one.status === "queued").map((one) => one.agentId).sort();

  // What a person typed is kept as Markdown's source, and an agent reads it as typed.
  {
    const on = await task();
    const source = "3\\) do it, \\*\\*now\\*\\*\\\n\\- `a\\*b`";
    await say(ann, on.id, `${to(ben)} ${source}`);
    const [run] = (await claim()) as [Held];
    await start(run);
    const typed = "3) do it, **now**\n- `a\\*b`";
    check("the run is told a person's words as they were typed", [run.prompt.includes(typed), run.prompt.includes("3\\)")], [true, false]);
    await as(run, "POST", `/tasks/${on.id}/comments`, { text: "mine 3\\) \\*", parentId: (await thread(on.id))[0].id });
    const read = (await as(run, "GET", `/tasks/${on.id}/comments`)).body.comments.map((one: any) => one.text);
    check("so is its list of comments, while an agent's own words stay as it wrote them", [read[0].endsWith(typed), read.some((one: string) => one === "mine 3\\) \\*")], [true, true]);
    check("a person is given the source, to change it", (await thread(on.id))[0].text.endsWith(source), true);
    await finish(run, "done");
    await drain();
  }

  // Writing, and who may.
  const plain = await task();
  const first = await say(bob, plain.id, "hello\u0000 there");
  check("a comment is kept, its zero bytes not", [first.status, first.body.comment.text, first.body.comment.author, first.body.comment.kind, first.body.outcomes], [201, "hello there", { type: "person", id: bob.id }, "comment", []]);
  check("with nobody assigned it starts nobody", (await runsOf(plain.id)).length, 0);
  check("an empty one is refused", code(await say(bob, plain.id, "  \n")), [400, "bad_request"]);
  check("so is one too long", code(await say(bob, plain.id, "x".repeat(65_537))), [413, "field_too_long"]);
  check("and an answer to a comment that is not here", code(await say(bob, plain.id, "x", { parentId: "c_none" })), [400, "bad_parent"]);
  const guests = await say(gus, plain.id, "may I");
  check("a guest may comment", guests.status, 201);
  check("and may not call an agent", code(await say(gus, plain.id, to(ada))), [403, "guest_mention"]);
  const id = first.body.comment.id as string;
  check("only its author edits a comment", [code(await w.call(ann, "PATCH", `${at}/comments/${id}`, { text: "y" })), (await w.call(bob, "PATCH", `${at}/comments/${id}`, { text: "y" })).body.comment?.text], [[403, "comment_author_required"], "y"]);
  check("an edit over a newer one is refused", code(await w.call(bob, "PATCH", `${at}/comments/${id}`, { text: "z", expectedRevision: 1 })), [409, "revision_conflict"]);
  const key = { "idempotency-key": "k-1" };
  const twice = [await say(bob, plain.id, "once", {}, key), await say(bob, plain.id, "once", {}, key)];
  check("sent twice under one key it is one comment", [twice.map((one) => one.status), twice[0].body.comment.id === twice[1].body.comment.id, (await thread(plain.id)).filter((one) => one.text === "once").length], [[201, 200], true, 1]);
  check("the key for another place is refused", code(await say(bob, plain.id, "once", { parentId: id }, key)), [422, "idempotency_mismatch"]);
  const reply = (await say(ann, plain.id, "reply", { parentId: id })).body.comment.id as string;
  check("deleted with answers it leaves its place", [(await w.call(ann, "DELETE", `${at}/comments/${id}`)).status, (await thread(plain.id)).filter((one) => one.id === id).map((one) => [one.deleted, one.text])], [204, [[true, ""]]]);
  await w.call(ann, "DELETE", `${at}/comments/${reply}`);
  check("and goes with its last answer", (await thread(plain.id)).some((one) => one.id === id || one.id === reply), false);
  check("a member does not delete another's", code(await w.call(bob, "DELETE", `${at}/comments/${guests.body.comment.id}`)), [403, "forbidden"]);
  await w.call(bob, "POST", `${at}/comments/${guests.body.comment.id}/resolve`, {});
  const settled = async (): Promise<unknown> => (await thread(plain.id)).find((one) => one.id === guests.body.comment.id)?.resolved?.by ?? null;
  const was = await settled();
  await say(bob, plain.id, "still", { parentId: guests.body.comment.id });
  check("a thread is settled, and a new answer opens it again", [was, await settled()], [bob.id, null]);

  // Who is started.
  const mine = await task({ agentId: ada });
  await drain();
  const quiet = async (name: string, text: string, more?: Record<string, unknown>): Promise<void> => {
    await say(bob, mine.id, text, more);
    check(name, await started(mine.id), []);
  };
  await quiet("a note starts nobody", `/note ${to(ben)} look`);
  await quiet("nor does naming only a person", `[@Ann](mention://member/${ann.id}) see`);
  await quiet("nor everybody", "[@all](mention://all/all) see");
  const inert = await say(bob, mine.id, `\`${to(ben)}\` @Ben ![x](mention://agent/${ben})`);
  check("a name in code, bare or in a picture is no call", [inert.body.outcomes, await started(mine.id)], [[], [ada]]);
  await drain();
  const call = await say(bob, mine.id, `${to(ben)} and ${to(cyd)} and ${to(ben)} [@Ann](mention://member/${ann.id})`);
  check("those called are started, once each, and not the assignee", [outcomes(call), await started(mine.id)], [[[ben, "queued", null], [cyd, "queued", null]], [ben, cyd].sort()]);
  check("by whoever called", (await runsOf(mine.id)).filter((one) => one.status === "queued").map((one) => one.startedBy), [bob.id, bob.id]);
  await drain();
  await say(bob, mine.id, "and then?", { parentId: call.body.comment.id });
  check("an answer in their thread goes on with the first one called there", await started(mine.id), [ben]);
  await drain();
  const bobs = (await say(bob, mine.id, "just saying", { suppressAgentIds: [ada] })).body.comment.id as string;
  check("an agent can be left out", await started(mine.id), []);
  await say(ann, mine.id, "me too", { parentId: bobs });
  check("an answer to a person starts nobody", await started(mine.id), []);
  const nobody = await say(bob, mine.id, `${to("g_00000000", "Zed")} hey`);
  check("calling an agent that is not there says so on the task", [outcomes(nobody), (await thread(mine.id)).filter((one) => one.system?.code === "mention_refused").map((one) => one.parentId)], [[["g_00000000", "blocked", "invocation_not_allowed"]], [nobody.body.comment.id]]);
  await say(gus, mine.id, "guests start nobody");
  check("a guest's comment starts nobody", await started(mine.id), []);
  const preview = (await w.call(bob, "POST", `${at}/tasks/${mine.id}/comments/preview`, { text: `${to(cyd)}` })).body;
  check("who would start can be asked first", [preview.agents, (await runsOf(mine.id)).filter((one) => one.status === "queued").length], [[{ id: cyd, reason: "mention_agent" }], 0]);

  // Folding, and nothing lost.
  const busy = await task();
  const top = await say(bob, busy.id, `${to(ada)} one`);
  const folded = await say(ann, busy.id, "two", { parentId: top.body.comment.id });
  const [waiting] = await runsOf(busy.id);
  check("a second word before it starts joins the first", [(await runsOf(busy.id)).length, waiting.commentIds, waiting.triggerCommentId, waiting.startedBy], [1, [top.body.comment.id, folded.body.comment.id], folded.body.comment.id, ann.id]);
  const [run] = (await claim()) as [Held];
  check("and both are in what the agent is told, in order", [run.prompt.indexOf("one") >= 0, run.prompt.lastIndexOf("two") > run.prompt.indexOf("one")], [true, true]);
  const third = await say(bob, busy.id, `${to(ada)} three`, { parentId: top.body.comment.id });
  check("one that comes while it is handed over is held", [outcomes(third), (await runsOf(busy.id)).length], [[[ada, "deferred", (third.body.outcomes[0]?.reason ?? null)]], 1]);
  await start(run);
  const after = await runsOf(busy.id);
  check("and makes one run more once that one works", [after.map((one) => one.status), after[0].commentIds], [["queued", "running"], [third.body.comment.id]]);
  const fourth = await say(bob, busy.id, "four", { parentId: top.body.comment.id });
  check("which takes in what follows", [(await runsOf(busy.id)).length, (await runsOf(busy.id))[0].commentIds.at(-1)], [2, fourth.body.comment.id]);
  check("and is not handed out beside it", await claim(), []);

  // What the end writes back.
  await finish(run, "here is the answer");
  const answer = (await thread(busy.id)).find((one) => one.runId === run.run);
  check("the answer is written on the task by the agent", [answer?.text, answer?.author, answer?.parentId], ["here is the answer", { type: "agent", id: ada }, folded.body.comment.id]);
  await finish(run, "here is the answer");
  check("once", (await thread(busy.id)).filter((one) => one.runId === run.run).length, 1);
  const [next] = (await claim()) as [Held];
  check("the next run goes on in the same session", next.resume, `s_${run.run}`);
  await start(next);
  const spoke = await as(next, "POST", `/tasks/${busy.id}/comments`, { text: "said it myself", parentId: fourth.body.comment.id });
  await finish(next, "said it");
  check("an agent that already spoke is not spoken for", [spoke.status, (await thread(busy.id)).filter((one) => one.runId === next.run).map((one) => one.text)], [201, ["said it myself"]]);
  for (const [name, text, want] of [["a bare done is not written", "Готово.", []], ["a key is not repeated", "use sk-abcdefghijklmnopqrstuvwxyz0123456789 now", [false]]] as const) {
    await say(bob, busy.id, `${to(ada)} go`);
    const [one] = (await claim()) as [Held];
    await start(one);
    await finish(one, text);
    check(name, (await thread(busy.id)).filter((each) => each.runId === one.run).map((each) => each.text.includes("abcdefghijklm")), want);
  }

  // Changing what a run carries.
  const edited = await say(bob, busy.id, `${to(ada)} first wording`);
  const old = (await runsOf(busy.id))[0].id as string;
  await w.call(bob, "PATCH", `${at}/comments/${edited.body.comment.id}`, { text: `${to(ben)} second wording` });
  const redone = await runsOf(busy.id);
  check("an edited comment is taken back and starts afresh", [redone.find((one) => one.id === old)?.status, redone[0].agentId, redone[0].status], ["cancelled", ben, "queued"]);
  const [working] = (await claim()) as [Held];
  await start(working);
  await w.call(bob, "DELETE", `${at}/comments/${edited.body.comment.id}`);
  check("deleted under a run, it stops the run", [(await runsOf(busy.id)).find((one) => one.id === working.run)?.cancelling, (await tape.wait((message) => message.type === "cancel" && message.run === working.run)) !== null], [true, true]);
  check("whose token is dead at once", code(await as(working, "GET", `/tasks/${busy.id}`)), [401, "run_token_expired"]);
  await finish(working, "too late", "cancelled");
  check("and which writes nothing", (await thread(busy.id)).some((one) => one.runId === working.run), false);

  // What an agent may do.
  await say(bob, busy.id, `${to(ada)} your turn`);
  const [acting] = (await claim()) as [Held];
  await start(acting);
  check("an agent reads the task and changes its status", [(await as(acting, "GET", `/tasks/${busy.id}`)).status, (await as(acting, "PATCH", `/tasks/${busy.id}`, { status: "in_progress" })).body.status], [200, "in_progress"]);
  check("and nothing beyond that", await Promise.all([as(acting, "PATCH", `/tasks/${busy.id}`, { agentId: ben }), as(acting, "GET", "/projects"), as(acting, "DELETE", ""), as(acting, "POST", "/invitations", { email: "x@example.com" }), as(acting, "POST", `/runs/${acting.run}/cancel`, {})].map(async (one) => code(await one))), Array.from({ length: 5 }, () => [403, "run_forbidden"]));
  const second = (await w.call(ann, "POST", "/workspaces", { name: "elsewhere" })).body.id;
  check("nor in another workspace", (await w.call({ id: "", key: acting.token }, "GET", `/workspaces/${second}/tasks`)).status, 403);
  check("it answers where it was called", code(await as(acting, "POST", `/tasks/${busy.id}/comments`, { text: "elsewhere", parentId: top.body.comment.id })), [409, "reply_not_allowed"]);
  const [locked] = [(await w.call(ann, "POST", `${at}/projects`, { name: "closed", access: "private" })).body.id];
  const secret = (await w.call(ann, "POST", `${at}/tasks`, { title: "secret", projectId: locked })).body.id;
  check("it sees no more than the person it works for", (await as(acting, "GET", `/tasks/${secret}`)).status, 404);
  await finish(acting, "ok, there");
  check("its token ends with it", code(await as(acting, "GET", `/tasks/${busy.id}`)), [401, "run_token_expired"]);

  // Agents calling agents.
  await w.call(ann, "PATCH", at, { chainLimit: 3 });
  const loop = await task();
  await say(bob, loop.id, `${to(ada)} start`);
  const order: string[] = [];
  const chains: number[] = [];
  for (let [one] = await claim(); one !== undefined && order.length < 10; [one] = await claim()) {
    order.push(one.agent.id);
    chains.push((await runsOf(loop.id)).find((each) => each.id === one!.run)?.chain);
    await start(one);
    await finish(one, `${to(one.agent.id === ada ? ben : ada)} your turn`);
  }
  check("two agents calling each other stop at the limit", [order, chains], [[ada, ben, ada], [1, 2, 3]]);
  check("and the task says why", (await thread(loop.id)).filter((one) => one.system?.code === "chain_limit").length, 1);
  await say(bob, loop.id, `${to(ada)} go on`);
  check("a person's word starts the count again", (await runsOf(loop.id))[0].chain, 1);
  await drain();
  await w.call(ann, "PATCH", at, { chainLimit: 10 });

  // Failing and trying again.
  const flaky = await task({ agentId: cyd });
  const fail = async (codeOf: string): Promise<any[]> => {
    const [one] = (await claim()) as [Held];
    await start(one);
    await finish(one, "", "failed", { code: codeOf, message: "no luck" });
    return runsOf(flaky.id);
  };
  const retried = await fail("provider_network");
  check("a failure of the network is tried again by itself", [retried.length, retried[0].status, retried[0].retryOf === retried[1].id, retried[0].try], [2, "queued", true, 2]);
  const given = await fail("agent_error");
  check("another one is not, and the task says so", [given.length, (await thread(flaky.id)).filter((one) => one.system?.code === "run_failed").length], [2, 1]);
  check("a guest is told no detail of it", (await thread(flaky.id, gus)).filter((one) => one.system?.code === "run_failed").map((one) => one.system.detail ?? null), [null]);
  const hand = await w.call(bob, "POST", `${at}/runs/${given[0].id}/retry`, {});
  check("a person may try again", [hand.status, hand.body.status, hand.body.try, hand.body.startedBy], [202, "queued", 1, bob.id]);
  await w.call(bob, "POST", `${at}/runs/${given[0].id}/retry`, {});
  check("pressed twice there is one", await started(flaky.id), [cyd]);
  await drain();

  // Statuses and assignment.
  const parked = await task({ agentId: ada, status: "backlog" });
  check("a parked task starts nobody", parked.run, null);
  await patch(parked.id, { status: "todo" });
  check("taken out it does", await started(parked.id), [ada]);
  await patch(parked.id, { agentId: ben });
  check("given to another, the first one's waiting run goes", [await started(parked.id), (await runsOf(parked.id)).filter((one) => one.agentId === ada).map((one) => one.status)], [[ben], ["cancelled"]]);
  const silent = await w.call(ann, "PATCH", `${at}/tasks/${parked.id}`, { agentId: cyd, start: false });
  check("a change can be made without a start", [silent.status, await started(parked.id)], [200, []]);

  // An agent's own limit.
  await w.call(ann, "PATCH", `${at}/agents/${ada}`, { maxRuns: 2 });
  for (let i = 0; i < 4; i += 1) await task({ agentId: ada });
  const some = await claim();
  check("an agent works on no more at once than it may", [some.length, (await claim()).length], [2, 0]);
  await start(some[0]!);
  await finish(some[0]!, "done");
  check("and takes the next when one ends", (await claim()).length, 1);
  check("a number out of bounds is refused", [(await w.call(ann, "PATCH", `${at}/agents/${ada}`, { maxRuns: 0 })).status, (await w.call(bob, "PATCH", `${at}/agents/${ada}`, { maxRuns: 3 })).status], [400, 403]);

  // The history and the feed.
  const kinds = (await w.call(bob, "GET", `${at}/tasks/${parked.id}/timeline`)).body.entries.map((one: any) => (one.type === "event" ? one.kind : one.type));
  check("the task's page tells what happened, in order", kinds.filter((one: string) => ["created", "status", "agent"].includes(one)), ["created", "status", "agent", "agent"]);
  const feed = async (who: Person): Promise<Tape> => Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await w.call(who, "POST", `${at}/tickets`, {})).body.ticket}`);
  const [seen, guest] = [await feed(bob), await feed(gus)];
  const hidden = (await w.call(ann, "POST", `${at}/tasks/${secret}/comments`, { text: "whisper-secret" })).body.comment.id;
  const last = (await say(ann, plain.id, "loud")).body.comment.id;
  await until(() => [seen, guest].every((one) => one.got.some((event) => event.kind === "comment.created" && event.data.id === last)));
  check("a comment is told to whoever sees its task", [seen, guest].map((one) => one.got.some((event) => event.kind === "comment.created" && event.data.id === last)), [true, true]);
  check("and to nobody else", [seen, guest].map((one) => JSON.stringify(one.got).includes(hidden) || JSON.stringify(one.got).includes("whisper-secret")), [false, false]);
  check("with numbers that leave no gap", [seen, guest].map((one) => one.got.filter((event) => event.type === "event").every((event, i) => event.seq === i + 1)), [true, true]);
  seen.close();
  guest.close();
  tape.close();
}
