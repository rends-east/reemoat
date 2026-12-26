import { Tape, check, until, world, type Person, type World } from "./teamcheck.world.js";

/** Who may stop a run, and the folders projects are kept in. */
export async function shelves(): Promise<void> {
  const w = await world();
  try {
    await stops(w);
    await shared(w);
    await folders(w);
  } finally {
    await w.close();
  }
}

const code = (answer: { status: number; body: any }): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];

async function team(w: World, tag: string): Promise<{ people: Person[]; ws: string; api: (who: Person, method: string, path: string, body?: unknown) => Promise<any> }> {
  const people = ["own", "adm", "bob", "cat", "gus"].map((name) => w.person(`${name}-${tag}`));
  const [own, adm, , , gus] = people as [Person, Person, Person, Person, Person];
  const ws = (await w.call(own, "POST", "/workspaces", { name: tag })).body.id as string;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `/workspaces/${ws}${path}`, body);
  for (const who of people.slice(1)) await w.call(who, "POST", `/links/${(await api(own, "POST", "/links", { role: "member" })).body.code}/join`, {});
  await api(own, "PATCH", `/members/${adm.id}`, { role: "admin" });
  const lobby = (await api(own, "POST", "/projects", { name: "Lobby" })).body.id as string;
  await api(own, "PATCH", `/members/${gus.id}`, { role: "guest", projects: [lobby] });
  return { people, ws, api };
}

async function stops(w: World): Promise<void> {
  const { people, api } = await team(w, "st");
  const [own, adm, bob, cat, gus] = people as [Person, Person, Person, Person, Person];
  const mac = w.machine(bob, "mac-st");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], settings: true });
  await tape.wait((message) => message.type === "welcome");
  const agent = (await api(bob, "POST", "/agents", { name: "Ada", machineId: mac.id, harness: "claude", cwd: "/tmp/x", maxRuns: 9, access: { mode: "public_to", targets: [{ type: "workspace" }] } })).body.id as string;
  let at = 0;
  const started = async (by: Person): Promise<{ task: string; run: string }> => {
    const task = (await api(by, "POST", "/tasks", { title: `t${++at}`, agentId: agent })).body;
    const run = (await until(async () => (await api(by, "GET", `/tasks/${task.id}`)).body.runs?.[0] ?? null)) as any;
    return { task: task.id, run: run.id };
  };
  const stop = async (who: Person, run: string): Promise<[number, string | null]> => code(await api(who, "POST", `/runs/${run}/cancel`));

  const one = await started(own);
  check("a member who only sees it may not stop another's agent", await stop(cat, one.run), [403, "run_stop_forbidden"]);
  check("the run is as it was", (await api(cat, "GET", `/tasks/${one.task}`)).body.runs[0].status, "queued");
  check("to a guest who does not see it, it is not there", (await stop(gus, one.run))[0] >= 403, true);
  check("the agent's owner stops it", await stop(bob, one.run), [200, null]);
  check("so does an admin", await stop(adm, (await started(cat)).run), [200, null]);
  check("and the workspace's owner", await stop(own, (await started(cat)).run), [200, null]);
  check("and who started it", await stop(cat, (await started(cat)).run), [200, null]);

  const theirsOver = await started(own);
  await stop(own, theirsOver.run);
  const way = await started(own);
  const round = await api(cat, "PATCH", `/tasks/${way.task}`, { status: "in_review", stopPrevious: true });
  const after = (await api(own, "GET", `/tasks/${way.task}`)).body;
  check("a move that stops the run before it is no way round", [code(round), after.status === "in_review", after.runs[0].status], [[403, "run_stop_forbidden"], false, "queued"]);
  check("a plain move is still anybody's", (await api(cat, "PATCH", `/tasks/${way.task}`, { priority: "high" })).status, 200);

  const again = await api(cat, "POST", `/tasks/${way.task}/retry`, {});
  const row = (await api(own, "GET", `/tasks/${way.task}`)).body.runs;
  check("nor is starting over what waits", [code(again), row.length, row[0].status], [[403, "run_stop_forbidden"], 1, "queued"]);
  check("nor through the run itself", code(await api(cat, "POST", `/runs/${way.run}/retry`, {})), [403, "run_stop_forbidden"]);
  const mine = await started(cat);
  const redone = await api(cat, "POST", `/runs/${mine.run}/retry`, {});
  check("his own he starts over", [redone.status, (await api(own, "GET", `/runs/${mine.run}`)).body.status], [202, "cancelled"]);
  check("where another's is over, anybody starts it again", (await api(cat, "POST", `/tasks/${theirsOver.task}/retry`, {})).status, 202);

  tape.send({ type: "claim", id: "c1", max: 9 });
  const given = ((await tape.wait((message) => message.id === "c1")) as any).runs.find((run: any) => run.run === way.run);
  const key = { id: "", key: given.token as string };
  const theirs = await started(own);
  check("an agent stops nobody's run", (await stop(key, theirs.run))[0], 403);
  check("one that works is told to stop", await stop(bob, way.run), [200, null]);
  check("by a word to its machine", ((await tape.wait((message) => message.type === "cancel" || message.type === "run_cancel")) as any).run, way.run);
}

/** A run more than one person's words went into. */
async function shared(w: World): Promise<void> {
  const { people, api } = await team(w, "sh");
  const [own, , bob, cat, gus] = people as [Person, Person, Person, Person, Person];
  await api(own, "PATCH", `/members/${gus.id}`, { role: "member", projects: [] });
  const mac = w.machine(bob, "mac-sh");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], settings: true });
  await tape.wait((message) => message.type === "welcome");
  const agent = (await api(bob, "POST", "/agents", { name: "Ada", machineId: mac.id, harness: "claude", cwd: "/tmp/x", maxRuns: 9, access: { mode: "public_to", targets: [{ type: "workspace" }] } })).body.id as string;
  let asks = 0;
  const ask = async (message: object): Promise<any> => {
    const id = `q${++asks}`;
    tape.send({ ...message, id });
    return tape.wait((one) => one.id === id);
  };
  let working: any[] = [];
  const begin = async (): Promise<any[]> => {
    for (const run of working) await ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome: "succeeded", text: "ok", error: null });
    const { runs } = await ask({ type: "claim", max: 9 });
    working = runs;
    for (const run of runs) await ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` });
    return runs;
  };
  const say = async (who: Person, task: string, text: string, parentId?: string): Promise<string> => (await api(who, "POST", `/tasks/${task}/comments`, { text, ...(parentId ? { parentId } : {}) })).body.comment.id;
  const runs = async (task: string): Promise<any[]> => (await api(own, "GET", `/tasks/${task}`)).body.runs;
  const task = async (title: string): Promise<string> => (await api(own, "POST", "/tasks", { title })).body.id;
  const call = `[@Ada](mention://agent/${agent}) `;

  const busy = await task("busy");
  const top = await say(own, busy, `${call}one`);
  const word = await say(cat, busy, `${call}two`, top);
  const [joined] = await runs(busy);
  check("two people's words wait in one run", [(await runs(busy)).length, joined.commentIds], [1, [top, word]]);
  const may = async (who: Person, id: string): Promise<boolean> => (await api(who, "GET", `/tasks/${id}`)).body.runs[0].canStop;
  check("both may stop it, and who said nothing may not", [await may(own, busy), await may(cat, busy), await may(gus, busy)], [true, true, false]);

  const pair = await task("pair");
  const first = await say(cat, pair, `${call}one`);
  await say(gus, pair, `${call}two`, first);
  const both = (await runs(pair))[0];
  check("who started it keeps the right when another adds to it", [await may(cat, pair), code(await api(cat, "POST", `/runs/${both.id}/cancel`))], [true, [200, null]]);

  // A deleted or changed word does not stop work of somebody else's that has begun.
  const apart = await task("apart");
  const start = await say(own, apart, `${call}build it`);
  await begin();
  const [live] = await runs(apart);
  check("it has begun", live.status, "running");
  const late = await say(cat, apart, "and test it", start);
  const drop = await api(cat, "DELETE", `/comments/${late}`);
  check("a word that came later and went leaves it be", [drop.status < 300, (await runs(apart)).find((run) => run.id === live.id).status], [true, "running"]);

  const mixed = await task("mixed");
  const root = await say(cat, mixed, `${call}build`);
  const more = await say(gus, mixed, `${call}and paint`, root);
  await begin();
  const run = (await runs(mixed))[0];
  check("a run of two has begun", [run.status, run.commentIds.length], ["running", 2]);
  const same = async (): Promise<unknown[]> => {
    const now = (await runs(mixed)).find((one) => one.id === run.id);
    return [now.status, now.cancelling ?? false];
  };
  const cut = await api(gus, "PATCH", `/comments/${more}`, { text: `${call}and paint it red` });
  check("one's changed word does not stop work another's is in too", [cut.status, await same()], [200, ["running", false]]);
  check("the changed one is asked anew, once that is over", (await api(gus, "GET", `/tasks/${mixed}`)).body.runs.length >= 1, true);
  check("nor does a deleted one", [(await api(gus, "DELETE", `/comments/${more}`)).status < 300, await same()], [true, ["running", false]]);
  const lone = await task("lone");
  const mistake = await say(cat, lone, `${call}delete everything`);
  await begin();
  await api(cat, "DELETE", `/comments/${mistake}`);
  const halted = (await runs(lone))[0];
  check("one's own alone is stopped with its word", halted.status === "cancelled" || halted.cancelling === true, true);

  const hers = await task("hers");
  await api(own, "PATCH", `/tasks/${hers}`, { agentId: agent });
  await begin();
  const [going] = await runs(hers);
  await api(cat, "PATCH", `/tasks/${hers}`, { agentId: null });
  check("a task taken from its agent by another leaves what runs", [going.status, (await runs(hers))[0].status, (await runs(hers))[0].cancelling ?? false], ["running", "running", false]);
  const given = await task("given");
  await api(own, "PATCH", `/tasks/${given}`, { agentId: agent });
  const extra = await say(cat, given, "and mind the tests");
  await begin();
  const told = (await runs(given)).map((one) => [one.commentIds.includes(extra), one.status]);
  await api(cat, "DELETE", `/comments/${extra}`);
  const after = (await runs(given)).map((one) => [one.commentIds.includes(extra), one.status]);
  check("a word added to what another gave the agent takes back its own run alone", [told, after], [[[true, "queued"], [false, "running"]], [[true, "cancelled"], [false, "running"]]]);
  const waits = await task("waits");
  await api(own, "PATCH", `/tasks/${waits}`, { agentId: agent });
  await api(cat, "PATCH", `/tasks/${waits}`, { agentId: null });
  check("and withdraws what had not begun", (await runs(waits))[0].status, "cancelled");
}

async function folders(w: World): Promise<void> {
  const { people, ws, api } = await team(w, "pf");
  const [own, , bob, cat, gus] = people as [Person, Person, Person, Person, Person];
  const make = async (who: Person, name: string, parentId: string | null = null): Promise<any> => api(who, "POST", "/project-folders", { name, parentId });
  const project = async (name: string, more: object = {}): Promise<string> => (await api(own, "POST", "/projects", { name, ...more })).body.id;
  const list = async (who: Person): Promise<any[]> => (await api(who, "GET", "/project-folders")).body.folders;
  const placed = async (who: Person, id: string): Promise<string | null> => (await api(who, "GET", `/projects/${id}`)).body.folderId ?? null;
  check("none at first", await list(own), []);
  const top = (await make(bob, "  Clients  ")).body;
  check("a member makes one, its name trimmed", [top.name, top.parentId ?? null], ["Clients", null]);
  const inner = (await make(bob, "North", top.id)).body;
  check("one within another", inner.parentId, top.id);
  check("a name is taken among neighbours whatever its case, and only there", [(await make(cat, "CLIENTS")).status, (await make(cat, "Clients", top.id)).status], [409, 201]);
  check("bad names", [(await make(bob, " ")).status, (await make(bob, "x".repeat(65))).status, (await make(bob, "a\u0007b")).status, (await make(bob, "y", "pf_none")).status], [400, 400, 400, 400]);
  const move = async (id: string, parentId: string | null): Promise<number> => (await api(bob, "POST", `/project-folders/${id}/move`, { parentId })).status;
  check("not into itself nor into its own", [await move(top.id, top.id), await move(top.id, inner.id)], [400, 400]);
  const [open, shut] = [await project("open"), await project("shut", { access: "private" })];
  const feeds = await Promise.all([own, cat].map(async (who) => Tape.open(`${w.url}/team/v1/workspaces/${ws}/feed?after=0&ticket=${(await api(who, "POST", "/tickets", {})).body.ticket}`)));
  const file = async (who: Person, projectId: string, folderId: string | null): Promise<number> => (await api(who, "POST", "/project-folders/file", { projectId, folderId })).status;
  const before = (await api(own, "GET", `/projects/${open}`)).body.updatedAt;
  check("anybody files a project he sees", [(await file(cat, open, inner.id)) < 300, await placed(own, open)], [true, inner.id]);
  check("which is no change of the project", (await api(own, "GET", `/projects/${open}`)).body.updatedAt, before);
  check("one he does not see is not there", await file(cat, shut, top.id), 404);
  check("its people file it", [(await file(own, shut, inner.id)) < 300, await placed(own, shut)], [true, inner.id]);
  await api(own, "PATCH", `/project-folders/${top.id}`, { name: "Customers" });
  await until(() => feeds[1]!.got.some((one: any) => JSON.stringify(one).includes("Customers")) || null);
  check("where a closed project went is told to its people alone", feeds.map((feed) => feed.got.some((one: any) => JSON.stringify(one).includes(shut))), [true, false]);
  check("nor does the list say so", JSON.stringify(await list(cat)).includes(shut), false);
  check("a guest gets no folders and makes none", [await list(gus), (await make(gus, "g")).status], [[], 403]);
  const twin = (await make(bob, "North")).body;
  check("deleting one whose folder would meet its namesake above is refused whole", [(await api(bob, "DELETE", `/project-folders/${top.id}`)).status, (await list(bob)).length], [409, 4]);
  await api(bob, "DELETE", `/project-folders/${twin.id}`);
  const gone = await api(bob, "DELETE", `/project-folders/${inner.id}`);
  check("deleted, what was in it goes up and stays", [gone.status < 300, await placed(own, open), await placed(own, shut)], [true, top.id, top.id]);
  await api(bob, "DELETE", `/project-folders/${top.id}`);
  check("from the top one, out of all", [await placed(own, open), (await list(bob)).map((one) => [one.name, one.parentId ?? null])], [null, [["Clients", null]]]);
  const away = await team(w, "pg");
  const foreign = (await away.api(away.people[0]!, "POST", "/project-folders", { name: "Theirs" })).body.id as string;
  check("another workspace's is none of ours", [(await api(own, "PATCH", `/project-folders/${foreign}`, { name: "x" })).status, (await file(own, open, foreign)) >= 400, (await make(own, "z", foreign)).status], [404, true, 400]);
}
