import { Tape, check, until, world, type Person, type World } from "./teamcheck.world.js";

/** Who may stop a run, and the folders projects are kept in. */
export async function shelves(): Promise<void> {
  const w = await world();
  try {
    await stops(w);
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
