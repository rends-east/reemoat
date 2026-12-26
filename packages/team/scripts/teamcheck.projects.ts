import { Tape, check, type Person, type World } from "./teamcheck.world.js";

/** Projects through their life, duplicates, and many tasks at once. */
export async function projects(w: World): Promise<void> {
  const [ann, bob] = ["ann-pj", "bob-pj"].map((name) => w.person(name)) as [Person, Person];
  const mac = w.machine(ann, "mac");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [] });
  await tape.wait((message) => message.type === "welcome");
  const { w: ws, agent: ada } = await w.desk(ann, mac);
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: { status: number; body: any }): unknown => [answer.status, answer.body?.error?.code ?? null];
  await w.call(bob, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const project = async (name: string, more: Record<string, unknown> = {}, who = ann): Promise<any> => (await api(who, "POST", "/projects", { name, ...more })).body;
  const shown = async (id: string, who = ann): Promise<any> => (await api(who, "GET", "/projects")).body.projects.find((one: any) => one.id === id) ?? null;
  const make = async (title: string, more: Record<string, unknown> = {}, who = ann): Promise<any> => (await api(who, "POST", "/tasks", { title, ...more })).body;
  const read = async (id: string, who = ann): Promise<any> => (await api(who, "GET", `/tasks/${id}`)).body;
  const put = (id: string, change: unknown, who = ann): Promise<any> => api(who, "PATCH", `/tasks/${id}`, change);

  // Fields.
  const one = await project("one", { description: "why", dueOn: "2026-05-01" });
  check("a project has its fields from the start", ["description", "status", "priority", "leadId", "dueOn", "archived", "createdBy"].map((key) => one[key]), ["why", "planned", "none", null, "2026-05-01", false, ann.id]);
  const led = await api(bob, "PATCH", `/projects/${one.id}`, { status: "paused", leadType: "agent", leadId: ada });
  check("any member changes an open one", [led.status, led.body.status, led.body.leadId, led.body.description], [200, "paused", ada, "why"]);
  check("a lead must be there, a status known", [(await api(ann, "PATCH", `/projects/${one.id}`, { leadType: "person", leadId: "u_nobody" })).status, (await api(ann, "PATCH", `/projects/${one.id}`, { status: "asleep" })).status], [404, 400]);
  const [a, b, c] = [await make("a", { projectId: one.id }), await make("b", { projectId: one.id }), await make("c", { projectId: one.id })];
  await put(a.id, { status: "done" });
  await put(b.id, { status: "cancelled" });
  check("it knows how far it is", (await shown(one.id)).progress, { total: 3, done: 1, cancelled: 1 });

  // Private leads.
  const room = await project("room", { access: "private" });
  await api(ann, "PATCH", `/projects/${room.id}`, { leadType: "person", leadId: bob.id });
  check("whoever leads a private one is let in", (await shown(room.id, bob))?.leadId, bob.id);

  // Archive.
  check("archived, and once", [(await api(bob, "POST", `/projects/${one.id}/archive`, {})).status, code(await api(ann, "POST", `/projects/${one.id}/archive`, {})), (await shown(one.id))?.archived], [200, [409, "project_archived"], true]);
  const outside = await make("outside");
  check("nothing new goes in, by any way", [code(await api(ann, "POST", "/tasks", { title: "x", projectId: one.id })), code(await api(ann, "POST", "/tasks", { title: "x", parentId: c.id })), code(await put(outside.id, { projectId: one.id }))], [[409, "project_archived"], [409, "project_archived"], [409, "project_archived"]]);
  check("what is there goes on", (await put(c.id, { title: "c two", status: "in_progress" })).status, 200);
  check("and it comes back, once", [(await api(ann, "POST", `/projects/${one.id}/restore`, {})).status, code(await api(ann, "POST", `/projects/${one.id}/restore`, {}))], [200, [409, "project_not_archived"]]);

  // Deleting.
  const feed = await Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await w.call(bob, "POST", `${at}/tickets`, {})).body.ticket}`);
  check("not every member deletes one", (await api(bob, "DELETE", `/projects/${one.id}?tasks=keep`)).status, 403);
  check("kept, its tasks are in none", [(await api(ann, "DELETE", `/projects/${one.id}?tasks=keep`)).status, (await read(c.id)).projectId, await shown(one.id)], [204, null, null]);
  check("who saw it hears", (await feed.wait((message) => message.kind === "project.gone" && message.data?.id === one.id)) !== null, true);
  const vault = await project("vault", { access: "private" });
  const secret = await make("SECRETWORDS", { projectId: vault.id });
  const refused = await api(ann, "DELETE", `/projects/${vault.id}`);
  check("a private one with tasks asks what becomes of them", [code(refused), refused.body.error.detail?.count, (await read(secret.id)).projectId], [[409, "private_tasks"], 1, vault.id]);
  check("deleted with them, nobody sees them ever", [(await api(ann, "DELETE", `/projects/${vault.id}?tasks=delete`)).status, (await api(ann, "GET", `/tasks/${secret.id}`)).status, (await api(bob, "GET", `/tasks/${secret.id}`)).status], [204, 404, 404]);
  const mixed = await project("mixed", {}, bob);
  await make("ann's", { projectId: mixed.id });
  check("its maker does not delete others' tasks with it", [(await api(bob, "DELETE", `/projects/${mixed.id}?tasks=delete`)).status, (await shown(mixed.id))?.id], [403, mixed.id]);

  // Duplicates.
  const [first, again, third] = [await make("first"), await make("again"), await make("third")];
  const marked = await put(again.id, { duplicateOf: first.id });
  check("a duplicate is cancelled and says of what", [marked.status, marked.body.status, marked.body.duplicateOf], [200, "cancelled", first.id]);
  check("no chains, no rings, not itself", [code(await put(third.id, { duplicateOf: again.id })), code(await put(first.id, { duplicateOf: third.id })), (await put(third.id, { duplicateOf: third.id })).status, (await put(again.id, { duplicateOf: null })).status], [[409, "duplicate_target_is_duplicate"], [409, "task_has_duplicates"], 400, 400]);
  check("opened again, it is none", await put(again.id, { status: "todo" }).then((answer) => [answer.body.status, answer.body.duplicateOf]), ["todo", null]);
  const both = await Promise.all([put(again.id, { duplicateOf: third.id }), put(third.id, { duplicateOf: again.id })]);
  check("two at once make one", both.map((answer) => answer.status).sort(), [200, 409]);
  const hidden = await make("hidden", { projectId: room.id });
  await api(ann, "DELETE", `/projects/${room.id}/people/${bob.id}`);
  const open = await make("open");
  await put(open.id, { duplicateOf: hidden.id });
  check("of one not seen, nothing is said", [(await read(open.id, bob)).duplicateOf, JSON.stringify((await api(bob, "GET", `/tasks/${open.id}/timeline`)).body).includes(hidden.id)], [null, false]);
  await api(ann, "DELETE", `/tasks/${hidden.id}`);
  check("the original gone, the mark goes and the status stays", await read(open.id).then((task) => [task.duplicateOf, task.status]), [null, "cancelled"]);

  // Many.
  const many = await Promise.all([1, 2, 3].map((n) => make(`m${n}`, { status: "backlog" })));
  const ids = many.map((task) => task.id as string);
  const tag = (await api(ann, "POST", "/labels", { name: "tag", color: "red" })).body.id as string;
  const batch = (body: unknown, who = ann): Promise<any> => api(who, "POST", "/tasks/batch", body);
  const results = (answer: any): unknown => answer.body.results?.map((each: any) => [each.result, each.reason ?? null]);
  const dry = await batch({ ids, change: { priority: "high" }, dryRun: true });
  check("tried out, nothing is written", [results(dry), (await read(ids[0]!)).priority], [[["changed", null], ["changed", null], ["changed", null]], "none"]);
  const done = await batch({ ids: [ids[0], "t_nothere", ids[1], ids[0]], change: { priority: "high" }, addLabelIds: [tag] });
  check("each is answered for, and one that is not there stops nobody", [results(done), (await read(ids[1]!)).labelIds], [[["changed", null], ["skipped", "not_found"], ["changed", null]], [tag]]);
  check("done already is the same", results(await batch({ ids: [ids[0]], change: { priority: "high" } })), [["same", null]]);
  check("what is wrong for all stops all", [(await batch({ ids, change: { priority: "loud", status: "done" } })).status, (await batch({ ids, change: { projectId: "p_nothere" } })).status, (await read(ids[2]!)).status], [400, 404, "backlog"]);
  const given = await batch({ ids, change: { agentId: ada, status: "todo" } });
  check("each starts its own", [given.body.started, (await Promise.all(ids.map((id) => read(id)))).map((task) => task.runs.length)], [3, [1, 1, 1]]);
  const places = (await Promise.all(ids.map((id) => read(id)))).map((task) => task.position as number);
  check("and they stand in the order given", places[0]! < places[1]! && places[1]! < places[2]!, true);
  const his = await make("his", {}, bob);
  check("one not one's own to delete stops all", [(await api(bob, "POST", "/tasks/batch-delete", { ids: [his.id, ids[0]] })).status, (await read(his.id)).id, (await read(ids[0]!)).runs[0].status], [403, his.id, "queued"]);
  check("else they go together", [(await api(ann, "POST", "/tasks/batch-delete", { ids: [his.id, "t_nothere", ...ids] })).body.deleted?.length, (await api(ann, "GET", `/tasks/${ids[2]}`)).status], [4, 404]);
  check("bob's feed never said the secret", JSON.stringify(feed.got).includes("SECRETWORDS"), false);
  for (const socket of [feed, tape]) socket.close();
}
