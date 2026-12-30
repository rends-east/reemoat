import { Tape, check, until, type Machine, type Person, type World } from "./teamcheck.world.js";

/** Where a run works: the project's folder on the machine, the agent's own, or one the machine makes for the task. */
export async function places(w: World): Promise<void> {
  const [ann, bob, eve] = ["ann-place", "bob-place", "eve-place"].map((name) => w.person(name)) as [Person, Person, Person];
  const [mac, old, his] = [w.machine(ann, "mac"), w.machine(ann, "old"), w.machine(bob, "his")] as [Machine, Machine, Machine];
  const link = async (machine: Machine, more: Record<string, unknown>): Promise<Tape> => {
    const tape = await Tape.open(`${w.url}/team/v1/machine/link`, machine.key);
    tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, processes: true, ...more });
    await tape.wait((message) => message.type === "welcome");
    return tape;
  };
  const tape = await link(mac, { places: true });
  const behind = await link(old, {});
  const theirs = await link(his, { places: true });
  const { w: ws, agent: ada } = await w.desk(ann, mac, "/srv/ada");
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: any): unknown => [answer.status, answer.body?.error?.code ?? null];
  for (const one of [bob, eve]) await w.call(one, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  await api(ann, "PATCH", "", { repos: [{ url: "https://github.com/acme/site", description: `The site. ${"x".repeat(400)}` }, { url: "https://github.com/acme/shop" }] });

  // An agent needs no folder.
  const made = await api(ann, "POST", "/agents", { name: "Bare", machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] } });
  check("an agent is made with a machine and a runtime alone", [made.status, made.body.cwd], [201, null]);
  const bare = made.body.id as string;
  await api(ann, "PATCH", `/agents/${bare}`, { cwd: "/srv/x", mode: "worktree" });
  const back = await api(ann, "PATCH", `/agents/${bare}`, { cwd: null });
  check("a folder is given to it and taken away", [back.status, back.body.cwd], [200, null]);
  for (const id of [ada, bare]) await api(ann, "PATCH", `/agents/${id}`, { maxRuns: 9 });

  // A project's folders.
  const project = async (name: string, more: Record<string, unknown> = {}): Promise<any> => api(ann, "POST", "/projects", { name, ...more });
  const shop = (await project("shop", { repos: [{ url: "https://github.com/acme/shop", ref: "release/2.x" }] })).body.id as string;
  const local = await project("local", { places: [{ machineId: mac.id, path: "/srv/local", mode: "worktree" }] });
  const its = (id: string): string => `/projects/${id}/places`;
  const seen = async (who: Person): Promise<any[]> => (await api(who, "GET", its(local.body.id))).body.places;
  check("a project is made with a folder, named by itself", [local.status, (await seen(ann)).map((one) => [one.machineId, one.label, one.path, one.mode])], [201, [[mac.id, "local", "/srv/local", "worktree"]]]);
  check("others see its name, not where it is", (await seen(eve)).map((one) => [one.label, one.path]), [["local", null]]);
  check("nobody puts another's folder there", code(await api(eve, "POST", its(local.body.id), { machineId: his.id, path: "/x/y" })), [403, "machine_not_yours"]);
  check("their own they do", (await api(bob, "POST", its(local.body.id), { machineId: his.id, path: "/home/bob/local", label: "Bob's" })).status, 201);
  const two = await Promise.all([1, 2].map((n) => api(ann, "POST", its(shop), { machineId: old.id, path: `/srv/${n}` })));
  check("one a machine, two at once too", two.map((one) => one.status).sort(), [201, 409]);
  await api(ann, "DELETE", `${its(shop)}/${two.find((one) => one.status === 201)!.body.id}`);
  const wrong = [];
  for (const path of ["", "srv", "~/x", "../x", 7, `/${"x".repeat(5_000)}`, "/a\nb"]) wrong.push((await api(ann, "POST", its(shop), { machineId: mac.id, path })).status);
  check("a path that is no whole path is refused", wrong, Array(7).fill(400));
  const half = await project("half", { places: [{ machineId: mac.id, path: "/srv/a" }, { machineId: his.id, path: "/srv/b" }] });
  check("one wrong folder and no project is made", [half.status, (await api(ann, "GET", "/projects")).body.projects.some((one: any) => one.name === "half")], [403, false]);
  const bobs = (await seen(bob)).find((one) => one.machineId === his.id);
  check("another's is not changed", code(await api(ann, "PATCH", `${its(local.body.id)}/${bobs.id}`, { label: "Mine" })), [403, "forbidden"]);
  check("but taken off by anybody of the project", (await api(eve, "DELETE", `${its(local.body.id)}/${bobs.id}`)).status, 204);

  // Where a run goes.
  let asked = 0;
  const held = new Map<string, any>();
  const claimed = (on: Tape, task: string): Promise<any> =>
    until(async () => {
      const id = `c${++asked}`;
      on.send({ type: "claim", max: 20, id });
      for (const run of (await on.wait((answer) => answer.id === id)).runs as any[]) held.set(run.task?.id, run);
      return held.get(task) ?? null;
    });
  const task = async (agent: string, more: Record<string, unknown> = {}): Promise<string> =>
    (await api(ann, "POST", "/tasks", { title: "t", status: "todo", agentId: agent, ...more })).body.id;
  const place = (run: any): unknown => [run?.cwd, (run?.repositories ?? []).map((one: any) => [one.url.split("/").at(-1), one.ref ?? null, one.told ?? false])];
  const plain = await task(bare);
  const plainRun = await claimed(tape, plain);
  check("with no folder anywhere the machine makes one, and any repository of the workspace may be taken", place(plainRun), [null, [["site", null, true], ["shop", null, true]]]);
  check("what a repository is for goes with it, not at any length", [plainRun.repositories[0].about.startsWith("The site."), [...plainRun.repositories[0].about].length <= 200], [true, true]);
  check("the prompt does not list them a second time", plainRun.prompt.includes("acme/site"), false);
  const shopRun = await claimed(tape, await task(ada, { projectId: shop }));
  check("a project with repositories goes before the agent's folder, its own named first", place(shopRun), [null, [["shop", "release/2.x", true], ["site", null, false]]]);
  const localRun = await claimed(tape, await task(ada, { projectId: local.body.id }));
  check("a project's folder on the machine goes before all", [localRun?.cwd, localRun?.mode], ["/srv/local", "worktree"]);
  await api(ann, "PATCH", "", { repos: [] });
  check("else the agent's own", place(await claimed(tape, await task(ada))), ["/srv/ada", []]);

  // A machine that knows nothing of it.
  const slow = (await api(ann, "POST", "/agents", { name: "Slow", machineId: old.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] } })).body.id as string;
  const late = await task(slow);
  const failed = (await until(async () => {
    behind.send({ type: "claim", max: 5, id: `b${++asked}` });
    return (await api(ann, "GET", `/tasks/${late}`)).body.runs.find((one: any) => one.status === "failed") ?? null;
  })) as any;
  check("one not updated says so in place of working in a wrong folder", failed?.error?.code, "machine_outdated");

  // What the machine says at the end.
  const finish = async (run: any, repositories: unknown): Promise<any> => {
    const id = `f${++asked}`;
    tape.send({ type: "run_started", id: `${id}s`, run: run.run, attempt: run.attempt, session: "s" });
    await tape.wait((answer) => answer.id === `${id}s`);
    tape.send({ type: "run_finished", id, run: run.run, attempt: run.attempt, outcome: "succeeded", text: "done", error: null, handover: null, repositories });
    return tape.wait((answer) => answer.id === id);
  };
  const stood = [{ repository: "github.com/acme/site", branch: "agent/bare/1", commits: 2, pushed: false, uncommitted: true }];
  await finish(plainRun, stood);
  const told = (await api(eve, "GET", `/tasks/${plain}`)).body.runs.find((one: any) => one.id === plainRun.run);
  check("what stood in the folder is kept with the run", [told.repositories, told.handover], [stood, null]);

  // What the machine asks before it cleans.
  const ask = async (on: Tape, ids: unknown[]): Promise<any> => {
    const id = `p${++asked}`;
    on.send({ type: "places", id, ids });
    return on.wait((answer) => answer.id === id);
  };
  const of = (id: string, agent = bare, kind = "task"): unknown => ({ agent, kind, id });
  const closed = await task(bare);
  const dropped = await task(bare);
  const before = Date.now() - 1_000;
  await api(ann, "PATCH", `/tasks/${closed}`, { status: "done" });
  check("the task to be dropped is deleted", (await api(ann, "DELETE", `/tasks/${dropped}`)).status, 204);
  const answered = (await ask(tape, [of(closed), of(plain), of(dropped), of(plain, "a_unknown"), of(plain, slow)])).places;
  check("each is answered in its place: closed, open, gone", [answered[0]?.open, answered[0]?.since >= before, answered[1], answered[2]?.gone], [false, true, { open: true, since: null, gone: false }, true]);
  check("an agent that is nowhere is gone, one that never ran here is not spoken of", [answered[3]?.gone, answered[4]], [true, null]);
  check("nor to another machine", (await ask(theirs, [of(closed), of(dropped)])).places, [null, null]);
  const other = await w.desk(bob, his);
  const foreign = (await w.call(bob, "POST", `/workspaces/${other.w}/tasks`, { title: "x" })).body.id as string;
  check("a task of another workspace is not told of as here", (await ask(tape, [of(foreign)])).places[0]?.open, false);

  // A closed task's folder that only loose files hold.
  const notice = async (on: Tape, task: string, run: string, more: object = {}): Promise<any> => {
    const id = `n${++asked}`;
    on.send({ type: "folder_notice", id, agent: bare, task, run, files: [{ name: "big`\u202e.bin", bytes: 3 * 1024 * 1024 }, { name: "a.csv", bytes: 12 }], count: 4, bytes: 5 * 1024 * 1024, ...more });
    const { stands, gone } = await on.wait((answer) => answer.id === id);
    return gone === true ? "gone" : stands;
  };
  const lines = async (task: string): Promise<any[]> => ((await api(ann, "GET", `/tasks/${task}/comments`)).body.comments as any[]).filter((one) => one.system?.code === "folder_notice");
  check("an open task is told of nothing", [await notice(tape, plain, plainRun.run), (await lines(plain)).length], [false, 0]);
  await api(ann, "PATCH", `/tasks/${plain}`, { status: "done" });
  const kept = (await api(ann, "GET", `/tasks/${plain}`)).body;
  const quietly = [await notice(tape, plain, "r_nobody"), await notice(theirs, plain, plainRun.run), await notice(tape, closed, plainRun.run), await notice(tape, dropped, plainRun.run), await notice(tape, plain, plainRun.run, { agent: "a_unknown" })];
  check("only the machine that ran it speaks of a run's folder; what is not there is gone", [quietly, (await lines(plain)).length], [[false, false, false, "gone", "gone"], 0]);
  const both = await Promise.all([notice(tape, plain, plainRun.run), notice(tape, plain, plainRun.run)]);
  const day = new Date(Date.now() + 14 * 24 * 60 * 60_000).toISOString().slice(0, 10);
  check("asked twice, one line: what is there, where, and the day it goes", [both, (await lines(plain)).map((one) => [one.author.type, one.system.detail.message])], [
    [true, true],
    [["system", `This task's folder on mac has files that are in no repository: big.bin (3.0 MB), a.csv (12 B) and 2 more; 5.0 MB in all. The folder is removed on ${day}. Copy out what you want to keep, or reopen the task, before then.`]],
  ]);
  const since = (await api(ann, "GET", `/tasks/${plain}`)).body;
  check("it starts nobody and moves nothing", [since.status, since.updatedAt, since.runs.length], [kept.status, kept.updatedAt, kept.runs.length]);
  for (const status of ["todo", "done"]) await api(ann, "PATCH", `/tasks/${plain}`, { status });
  check("closed anew, it is told anew", [await notice(tape, plain, plainRun.run), (await lines(plain)).length], [true, 2]);
  await api(ann, "PATCH", `/tasks/${plain}`, { status: "todo" });
  const third = w.machine(ann, "third");
  const next = await link(third, { places: true });
  check("an agent is moved to another machine", (await api(ann, "PATCH", `/agents/${bare}`, { machineId: third.id, harness: "claude" })).status, 200);
  check("the machine it left still learns what became of its tasks", (await ask(tape, [of(closed), of(plain), of(dropped)])).places.map((one: any) => one && [one.open, one.gone]), [[false, false], [true, false], [false, true]]);
  for (const one of [tape, behind, theirs, next]) one.close();
}
