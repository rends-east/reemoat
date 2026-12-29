import { Tape, check, until, type Person, type World } from "./teamcheck.world.js";

interface Held {
  run: string;
  attempt: number;
  prompt: string;
  task: { id: string };
}

/** What tasks are to each other: parents, waiting, order, labels, and finding them. */
export async function ties(w: World): Promise<void> {
  const [ann, bob, gus] = ["ann-t", "bob-t", "gus-t"].map((name) => w.person(name)) as [Person, Person, Person];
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
  const claim = async (): Promise<Held[]> => (await ask({ type: "claim", max: 20 })).runs;
  const start = (run: Held): Promise<any> => ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` });
  const finish = (run: Held): Promise<any> => ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome: "succeeded", text: "done", error: null, handover: null });
  const drain = async (): Promise<string[]> => {
    const tasks: string[] = [];
    for (let held = await claim(); held.length > 0; held = await claim()) for (const run of held) [tasks.push(run.task.id), await start(run), await finish(run)];
    return tasks;
  };

  const { w: ws, agent: ada } = await w.desk(ann, mac);
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: { status: number; body: any }): unknown => [answer.status, answer.body?.error?.code ?? null];
  const link = (await api(ann, "POST", "/links", { role: "member" })).body.code as string;
  for (const who of [bob, gus]) await w.call(who, "POST", `/links/${link}/join`, {});
  const shared = (await api(ann, "POST", "/projects", { name: "shared" })).body.id as string;
  await api(ann, "PATCH", `/members/${gus.id}`, { role: "guest", projects: [shared] });
  const secret = (await api(ann, "POST", "/projects", { name: "secret", access: "private" })).body.id as string;
  const make = async (title: string, more: Record<string, unknown> = {}, who = ann): Promise<any> => (await api(who, "POST", "/tasks", { title, ...more })).body;
  const read = async (id: string, who = ann): Promise<any> => (await api(who, "GET", `/tasks/${id}`)).body;
  const put = (id: string, change: unknown, who = ann): Promise<any> => api(who, "PATCH", `/tasks/${id}`, change);
  const feed = async (who: Person): Promise<Tape> => Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await w.call(who, "POST", `${at}/tickets`, {})).body.ticket}`);
  check("the guest is in", (await api(gus, "GET", "/tasks")).status, 200);

  // Fields.
  const plain = await make("plain");
  check("a task has its new fields from the start", ["priority", "personId", "parentId", "stage", "blockedBy", "hiddenBlockers", "waiting", "labelIds", "startOn", "dueOn", "children"].map((key) => plain[key]), ["none", null, null, null, [], 0, false, [], null, null, { total: 0, closed: 0 }]);
  const dated = await put(plain.id, { priority: "high", startOn: "2026-02-01", dueOn: "2026-02-28" });
  check("priority and dates are kept", [dated.status, dated.body.priority, dated.body.dueOn], [200, "high", "2026-02-28"]);
  check("a date there never was is refused", [(await put(plain.id, { dueOn: "2026-02-30" })).status, (await put(plain.id, { priority: "huge" })).status], [400, 400]);
  check("given to a person, no agent has it", await put(plain.id, { personId: bob.id }).then((one) => [one.body.personId, one.body.agentId]), [bob.id, null]);
  check("and the other way", await put(plain.id, { agentId: ada, start: false }).then((one) => [one.body.personId, one.body.agentId]), [null, ada]);
  check("both at once is a mistake", (await put(plain.id, { agentId: ada, personId: bob.id })).status, 400);
  check("nor to somebody who would not see it", code(await api(ann, "POST", "/tasks", { title: "x", projectId: secret, personId: bob.id })), [409, "person_cannot_see_project"]);
  check("a stranger is not there", (await put(plain.id, { personId: w.person("nobody-t").id })).status, 404);

  // Order.
  const [one, two, three] = [await make("one"), await make("two"), await make("three")];
  check("the newest is on top", [three.position < two.position, two.position < one.position], [true, true]);
  const move = (id: string, body: unknown, who = ann): Promise<any> => api(who, "POST", `/tasks/${id}/move`, body);
  const before = (await read(one.id)).updatedAt;
  const moved = await move(one.id, { above: three.id, below: two.id });
  check("one is put between two others", [moved.status, moved.body.position > three.position, moved.body.position < two.position], [200, true, true]);
  check("which is no work on it", moved.body.updatedAt, before);
  check("neighbours the wrong way round are refused", code(await move(one.id, { above: two.id, below: three.id })), [409, "order_changed"]);
  check("so is one from another column", code(await move(one.id, { above: three.id, below: null, status: "done" })), [409, "order_changed"]);
  check("and itself, and one twice", [(await move(one.id, { above: one.id, below: null })).status, (await move(one.id, { above: two.id, below: two.id })).status], [400, 400]);
  check("a new status is a new top", (await move(one.id, { above: null, below: null, status: "in_review" })).body.status, "in_review");
  let [upper, lower] = [three.id, two.id];
  let full: any = null;
  for (let i = 0; i < 80 && full === null; i += 1) {
    const next = await make(`fill ${i}`, { status: "in_review" });
    const answer = await move(next.id, { above: upper, below: lower, status: "todo" });
    if (answer.status !== 200) full = answer;
    else [upper, lower] = i % 2 === 0 ? [upper, next.id] : [next.id, lower];
  }
  check("when no place is left it says so, and never puts two in one", full === null ? null : code(full), [409, "order_changed"]);
  check("a guest moves nothing", (await move(two.id, { above: null, below: null }, gus)).status >= 403, true);

  // Parents.
  const root = await make("root", { projectId: secret });
  const child = await make("child", { parentId: root.id });
  check("a child goes where its parent is", [child.projectId, child.parentId], [secret, root.id]);
  const grandchild = await make("grandchild", { parentId: child.id });
  check("nobody is their own ancestor", [code(await put(root.id, { parentId: grandchild.id })), code(await put(root.id, { parentId: root.id }))], [[400, "task_cycle"], [400, "task_cycle"]]);
  let deep = grandchild;
  for (let i = 0; i < 14; i += 1) deep = await make(`deep ${i}`, { parentId: deep.id });
  check("however far down", code(await put(root.id, { parentId: deep.id })), [400, "task_cycle"]);
  check("a stage needs a parent", (await make("alone", { stage: 2 })).stage ?? null, null);
  await put(child.id, { projectId: null });
  check("a child outside shows no parent to who may not see it", [(await read(child.id, bob)).parentId, (await read(child.id)).parentId], [null, root.id]);
  check("the parent counts its children", (await read(root.id)).children, { total: 1, closed: 0 });
  await put(child.id, { status: "done" });
  check("and those closed", (await read(root.id)).children, { total: 1, closed: 1 });
  const [a, b] = [await make("a"), await make("b")];
  const both = await Promise.all([put(a.id, { parentId: b.id }), put(b.id, { parentId: a.id })]);
  check("two at once make no circle", both.map((answer) => answer.status).sort(), [200, 400]);

  // Waiting.
  await drain();
  const [hidden, open] = [await make("hidden blocker", { projectId: secret }), await make("open blocker")];
  const waits = await api(ann, "POST", "/tasks", { title: "waits", agentId: ada, blockedBy: [hidden.id, open.id, open.id] });
  const w1 = waits.body.id as string;
  check("one that waits starts nobody", [waits.body.waiting, waits.body.blockedBy, waits.body.outcome?.status, waits.body.outcome?.reason, await claim()], [true, [hidden.id, open.id], "deferred", "waiting_on_tasks", []]);
  const bobs = await read(w1, bob);
  check("somebody else is told of the hidden one by number alone", [bobs.blockedBy, bobs.hiddenBlockers, JSON.stringify(bobs).includes(hidden.id)], [[open.id], 1, false]);
  await put(w1, { blockedBy: [] }, bob);
  check("and cannot take off what they do not see", [(await read(w1)).blockedBy, (await read(w1)).waiting], [[hidden.id], true]);
  await put(w1, { blockedBy: [hidden.id, open.id] });
  check("waiting in a circle is refused", [code(await put(open.id, { blockedBy: [w1] })), code(await put(w1, { blockedBy: [w1] })), code(await put(root.id, { blockedBy: [grandchild.id] }))], [[400, "task_cycle"], [400, "task_cycle"], [400, "task_cycle"]]);
  const crossed = [await make("x1"), await make("x2")];
  const opposite = await Promise.all([put(crossed[0].id, { blockedBy: [crossed[1].id] }), put(crossed[1].id, { blockedBy: [crossed[0].id] })]);
  check("nor by two at once", opposite.map((answer) => answer.status).sort(), [200, 400]);
  await put(open.id, { status: "done" });
  check("one of two done frees nobody", [(await read(w1)).waiting, await claim()], [true, []]);
  await put(hidden.id, { status: "cancelled" });
  const freed = await claim();
  check("the last one does, once", [freed.map((run) => run.task.id), (await read(w1)).waiting, (await read(w1)).runs[0]?.cause], [[w1], false, "blockers_done"]);
  for (const run of freed) [await start(run), await finish(run)];
  const parkedBlocker = await make("pb");
  const parked = await make("parked", { agentId: ada, status: "backlog", blockedBy: [parkedBlocker.id] });
  await put(parkedBlocker.id, { status: "done" });
  check("one in the backlog waits to be taken out", [(await read(parked.id)).waiting, await claim()], [false, []]);
  const silentBlocker = await make("sb");
  await make("silent", { agentId: ada, blockedBy: [silentBlocker.id] });
  await put(silentBlocker.id, { status: "done", start: false });
  check("asked to start nobody, it does not", await claim(), []);

  // Stages, and a parent told of its children.
  const plan = await make("plan", { agentId: ada, start: false });
  const s1 = await make("first", { parentId: plan.id, stage: 1 });
  const s2 = await make("second", { parentId: plan.id, stage: 2, agentId: ada });
  check("a later stage waits for the one before", [s2.waiting, await claim()], [true, []]);
  await put(s1.id, { status: "done" });
  const causes = async (held: Held[]): Promise<unknown> => Promise.all(held.map(async (run) => [run.task.id, (await read(run.task.id)).runs[0]?.cause])).then((all) => all.sort());
  const after = await claim();
  check("the stage done starts the next, and the parent", await causes(after), [[plan.id, "child_done"], [s2.id, "blockers_done"]].sort());
  check("which hears of its children", after.find((run) => run.task.id === plan.id)?.prompt.includes(s1.key), true);
  for (const run of after) [await start(run), await finish(run)];
  await api(ann, "PATCH", "", { childDone: false });
  await put(s2.id, { status: "done" });
  check("turned off, the parent is left alone", await claim(), []);
  await api(ann, "PATCH", "", { childDone: true });
  await put(s2.id, { status: "todo", start: false });
  let times = 0;
  for (let i = 0; i < 16; i += 1) {
    await put(s2.id, { status: "done" });
    times += (await drain()).filter((id) => id === plan.id).length;
    await put(s2.id, { status: "todo", start: false });
  }
  check("not more than twelve an hour", times, 11);
  check("and it says once that it stopped", (await api(ann, "GET", `/tasks/${plan.id}/comments`)).body.comments.filter((said: any) => said.system?.code === "child_done_paused").length, 1);

  // What is said once subtasks are done: the workspace's words, a task's own, and a person instead of an agent.
  {
    const big = await make("big", { agentId: ada, start: false });
    const part = await make("part", { parentId: big.id });
    const rule = (body: unknown, id = big.id, who = ann): Promise<any> => api(who, "PUT", `/tasks/${id}/child-done`, body);
    const shut = async (child = part.id): Promise<string[]> => {
      await put(child, { status: "todo", start: false });
      await put(child, { status: "done" });
      const held = (await claim()).filter((run) => run.task.id === big.id);
      for (const run of held) [await start(run), await finish(run)];
      return held.map((run) => run.prompt);
    };
    check("the workspace's words are staff's, up to 4000 bytes", [(await api(ann, "PATCH", "", { childDoneInstruction: "WORDS-OF-ALL" })).body.childDoneInstruction, (await api(bob, "PATCH", "", { childDoneInstruction: "x" })).status, (await api(ann, "PATCH", "", { childDoneInstruction: "я".repeat(2001) })).status, (await api(ann, "PATCH", "", { childDoneInstruction: "WORDS-OF-ALL" })).status], ["WORDS-OF-ALL", 403, 400, 200]);
    const told = await shut();
    check("the agent is told them after its subtasks", [told.length, told[0]!.indexOf("Its subtasks:") > -1 && told[0]!.indexOf("WORDS-OF-ALL") > told[0]!.indexOf("Its subtasks:")], [1, true]);
    check("a task's own stand in their place", [(await rule({ on: null, instruction: "WORDS-OF-ONE" })).body, (await shut()).map((words) => [words.includes("WORDS-OF-ONE"), words.includes("WORDS-OF-ALL")])], [{ on: null, instruction: "WORDS-OF-ONE" }, [[true, false]]]);
    check("off for one task, on for the rest", [(await rule({ on: false })).body, await shut()], [{ on: false, instruction: "" }, []]);
    await api(ann, "PATCH", "", { childDone: false });
    check("on for one task while the workspace is off", [(await rule({ on: true })).body.on, (await shut()).length, (await api(ann, "GET", `/tasks/${big.id}/wakeups`)).body.childDone], [true, 1, { on: true, instruction: "" }]);
    check("a guest sets none, too long is refused", [(await rule({ on: true }, big.id, gus)).status, (await rule({ on: true, instruction: "я".repeat(2001) })).status, (await rule({ on: "yes" })).status], [403, 400, 400]);
    await api(ann, "PATCH", "", { childDone: true, childDoneInstruction: "" });
    const owned = await make("owned", { personId: bob.id });
    const piece = await make("piece", { parentId: owned.id });
    const notices = async (): Promise<number> => (await api(bob, "GET", "/inbox")).body.rows.filter((row: any) => row.taskId === owned.id && JSON.stringify(row).includes("subtasks_done")).length;
    await put(piece.id, { status: "done" });
    check("a person has a notice instead", await until(async () => (await notices()) === 1), true);
    await drain();
  }

  // Labels.
  const label = async (name: string, color = "red", who = ann): Promise<any> => api(who, "POST", "/labels", { name, color });
  const [bug, wish] = [(await label("bug")).body, (await label("a wish", "blue", bob)).body];
  check("a name is used once, however written", code(await label("BUG")), [409, "label_exists"]);
  check("a colour not in the list, and a guest, are refused", [(await label("c", "puce")).status, (await label("d", "red", gus)).status], [400, 403]);
  check("a task's labels are by name", (await put(two.id, { labelIds: [bug.id, wish.id, bug.id] })).body.labelIds, [wish.id, bug.id]);
  check("one from nowhere is not there", (await put(two.id, { labelIds: ["l_nope"] })).status, 404);
  check("taken away, it is off its tasks", [(await api(ann, "DELETE", `/labels/${wish.id}`)).status, (await read(two.id)).labelIds], [204, [bug.id]]);

  // Search.
  const found = async (who: Person, q: string, more = ""): Promise<any[]> => (await api(who, "GET", `/search?q=${encodeURIComponent(q)}${more}`)).body.tasks ?? [];
  const ids = async (who: Person, q: string, more = ""): Promise<string[]> => (await found(who, q, more)).map((hit) => hit.task.id);
  const night = await make("Ночной сбор 100%_done", { description: "nothing" });
  const talk = await make("other", { description: "about zebras and more" });
  await api(ann, "POST", `/tasks/${talk.id}/comments`, { text: "the heron flew at dawn" });
  const lost = await make("zebra vault", { projectId: secret });
  check("a title in any case", await ids(ann, "ночной СБОР"), [night.id]);
  check("signs are only signs", [await ids(ann, "100%_"), await ids(ann, "1%d"), await ids(ann, "100__")], [[night.id], [], []]);
  check("a comment, with what is around it", (await found(ann, "heron")).map((hit) => [hit.task.id, hit.where, hit.excerpt.includes("heron flew")]), [[talk.id, "comment", true]]);
  check("words far apart", await ids(ann, "zebras dawn"), [talk.id]);
  check("a title before a description", await ids(ann, "zebra"), [lost.id, talk.id]);
  check("only what one sees", [await ids(bob, "zebra"), await ids(gus, "zebra")], [[talk.id], []]);
  check("a key finds its task alone", await ids(ann, night.key.toLowerCase()), [night.id]);
  await put(night.id, { status: "done" });
  check("closed ones when asked for", [await ids(ann, "ночной"), await ids(ann, "ночной", "&closed=1")], [[], [night.id]]);
  check("nothing asked is a mistake", (await api(ann, "GET", "/search?q=%20")).status, 400);

  // Deleting.
  const [tapeOfBob, tapeOfAnn] = [await feed(bob), await feed(ann)];
  const mine = await make("bob's", {}, bob);
  check("another's is not a member's to delete", [(await api(bob, "DELETE", `/tasks/${two.id}`)).status, (await api(bob, "DELETE", `/tasks/${mine.id}`)).status], [403, 204]);
  const doomed = await make("doomed", { agentId: ada, projectId: null });
  const orphan = await make("orphan", { parentId: doomed.id, stage: 1 });
  const freedBy = await make("freed", { agentId: ada, blockedBy: [doomed.id] });
  const [live] = await claim();
  await start(live as Held);
  await api(ann, "POST", `/tasks/${doomed.id}/comments`, { text: "words" });
  check("a task at work can go", (await api(ann, "DELETE", `/tasks/${doomed.id}`)).status, 204);
  check("its machine is told", (await tape.wait((message) => message.type === "cancel" && message.run === live?.run)) !== null, true);
  check("twice is not there", (await api(ann, "DELETE", `/tasks/${doomed.id}`)).status, 404);
  check("its child stands alone", await read(orphan.id).then((task) => [task.parentId, task.stage]), [null, null]);
  check("who waited for it goes on", (await until(async () => ((await read(freedBy.id)).runs.length === 1 ? "one run" : null))) ?? "none", "one run");
  const stale = await ask({ type: "run_finished", run: live?.run, attempt: live?.attempt, outcome: "succeeded", text: "late", error: null, handover: null });
  check("a late word about it is answered, not a fault", typeof stale?.type, "string");
  check("everybody who saw it hears", (await tapeOfBob.wait((message) => message.kind === "task.deleted" && message.data?.id === doomed.id)) !== null, true);
  await api(ann, "DELETE", `/tasks/${lost.id}`);
  await tapeOfAnn.wait((message) => message.kind === "task.deleted" && message.data?.id === lost.id);
  const next = await make("next");
  check("a number is not given twice", next.number > doomed.number + 2, true);
  await tapeOfBob.wait((message) => message.data?.id === next.id);
  const told = JSON.stringify(tapeOfBob.got);
  check("the feed never named what one may not see", [lost.id, root.id, hidden.id].filter((id) => told.includes(id)), []);
  for (const one of [tapeOfBob, tapeOfAnn, tape]) one.close();
}
