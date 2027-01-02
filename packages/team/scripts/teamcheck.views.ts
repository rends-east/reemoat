import { addDays, applyView, countValues, dayIn, DEFAULT_DEFINITION, readDefinition, shownTasks, type ViewContext, type ViewDefinition, type ViewFilter, type ViewTask } from "@reemoat/protocol";
import { Tape, check, type Person, type World } from "./teamcheck.world.js";

const task = (id: string, more: Partial<ViewTask> = {}): ViewTask => ({
  id, number: Number(id.slice(1)), title: `t ${id}`, status: "todo", priority: "none", agentId: null, personId: null, projectId: null, parentId: null, createdBy: "me", createdAt: 1, updatedAt: 1,
  startOn: null, dueOn: null, position: Number(id.slice(1)), labelIds: [], waiting: false, run: null, ...more,
});

export async function views(w: World): Promise<void> {
  const today = "2026-12-26";
  const context: ViewContext = { me: "me", myAgents: ["g1"], projects: [{ id: "p1", status: "planned" }, { id: "p2", status: "completed" }], subscribed: ["t3"], unread: ["t4"], today, tz: "Asia/Tbilisi" };
  const define = (filter: ViewFilter, more: Partial<ViewDefinition> = {}): ViewDefinition => ({ ...DEFAULT_DEFINITION, layout: "list", group: "none", sort: { key: "createdAt", dir: "asc" }, ...more, filter });
  const all = [
    task("t1", { status: "done", priority: "high", labelIds: ["l1"], dueOn: "2026-12-25", createdAt: 1 }),
    task("t2", { priority: "urgent", agentId: "g1", projectId: "p1", dueOn: "2026-12-25", createdAt: 2 }),
    task("t3", { personId: "me", projectId: "p2", labelIds: ["l1", "l2"], dueOn: today, createdAt: 3, createdBy: "you" }),
    task("t4", { waiting: true, dueOn: "2027-01-01", createdAt: 4, createdBy: "you", run: { status: "running" } }),
    task("t5", { status: "cancelled", createdAt: 5 }),
  ];
  const kept = (filter: ViewFilter): string => applyView(all, define(filter), context).tasks.map((one) => one.id).join(" ");
  const only = (field: string, values: unknown[], not = false): ViewFilter => ({ match: "all", rules: [{ field, values, ...(not && { not: true }) }] }) as ViewFilter;
  check("one condition is any of its values", [kept(only("priority", ["high", "urgent"])), kept(only("label", ["l1", "l2"])), kept(only("project", ["none"]))], ["t1 t2", "t1 t3", "t1 t4 t5"]);
  check("or none of them", [kept(only("label", ["l1"], true)), kept(only("status", ["todo"], true))], ["t2 t4 t5", "t1 t5"]);
  check("what is mine, followed, waiting", [kept(only("relation", ["assigned"])), kept(only("relation", ["my_agents"])), kept(only("relation", ["subscribed"])), kept(only("relation", ["blocked"])), kept(only("projectStatus", ["completed"]))], ["t3", "t2", "t3", "t4", "t3"]);
  check("overdue is not said of what is closed", [kept(only("due", ["overdue"])), kept(only("due", ["today"])), kept(only("due", ["none"]))], ["t2", "t3", "t5"]);
  check("conditions are joined, and a group is one of them", [
    kept({ match: "all", rules: [{ field: "label", values: ["l1"] }, { field: "priority", values: ["high"] }] }),
    kept({ match: "all", rules: [{ match: "any", rules: [{ field: "priority", values: ["high"] }, { field: "relation", values: ["assigned"] }] }, { field: "label", values: ["l2"] }] }),
    kept({ match: "any", rules: [{ field: "priority", values: ["high"] }, { field: "relation", values: ["blocked"] }] }),
  ], ["t1", "t3", "t1 t4"]);
  const given = [task("t1", { personId: "me" }), task("t2", { agentId: "g1" }), task("t3", { agentId: "g1", squadId: "q1" }), task("t4")];
  const falls = (field: string, values: string[], not = false): string => applyView(given, define(only(field, values, not)), context).tasks.map((one) => one.id).join(" ");
  check("what kind of assignee, a squad's own even where an agent answers for it", [falls("assigneeType", ["people"]), falls("assigneeType", ["agents"]), falls("assigneeType", ["squads"]), falls("assigneeType", ["agents", "squads"], true)], ["t1", "t2", "t3", "t1 t4"]);
  check("a squad is an assignee too", [falls("assignee", ["q1"]), falls("assignee", ["none"])], ["t3", "t4"]);
  check("the kind is read and written, an unknown one refused", [readDefinition(define(only("assigneeType", ["people"]))).ok, readDefinition(define(only("assigneeType", ["robots"]))).ok], [true, false]);
  const counted = countValues(all, { match: "all", rules: [{ field: "label", values: ["l1"] }, { field: "priority", values: ["urgent"] }] } as ViewFilter, context, [{ field: "priority", values: ["high", "urgent", "none"] }, { field: "status", values: ["todo", "done"] }]);
  check("a value is counted under the other fields' filters, never its own", [Object.fromEntries(counted.get("priority")!), Object.fromEntries(counted.get("status")!)], [{ high: 1, none: 1 }, {}]);
  check("what stands in hidden columns is not among the shown", [shownTasks(all, DEFAULT_DEFINITION).map((one) => one.id).includes("t5"), shownTasks(all, { ...DEFAULT_DEFINITION, layout: "list", group: "none" }).length], [false, 5]);
  check("what is not known is passed over", kept({ match: "all", rules: [{ field: "colour", values: ["red"] }] } as unknown as ViewFilter), "t1 t2 t3 t4 t5");
  const sorted = (key: string, dir: string): string => applyView(all, define({ match: "all", rules: [] }, { sort: { key, dir } as ViewDefinition["sort"] }), context).tasks.map((one) => one.id).join(" ");
  check("those without a date come last either way", [sorted("dueOn", "asc").endsWith("t5"), sorted("dueOn", "desc").endsWith("t5"), sorted("dueOn", "desc").startsWith("t4")], [true, true, true]);
  const grouped = applyView(all, { ...DEFAULT_DEFINITION }, context).groups;
  check("a hidden column is hidden, not filtered", [grouped.find((one) => one.key === "cancelled")?.hidden, grouped.find((one) => one.key === "cancelled")?.tasks.length], [true, 1]);
  const late = Date.parse("2026-12-25T21:30:00Z");
  check("a day is the reader's own", [dayIn("Asia/Tbilisi", late), dayIn("UTC", late), dayIn("nowhere/none", late), addDays("2026-12-31", 1)], ["2026-12-26", "2026-12-25", "2026-12-25", "2027-01-01"]);
  const spring = Date.parse("2026-03-29T00:30:00Z");
  const born = applyView([task("t1", { createdAt: Date.parse("2026-03-28T22:59:00Z") }), task("t2", { createdAt: Date.parse("2026-03-28T23:01:00Z") }), task("t3", { createdAt: Date.parse("2026-03-29T21:59:00Z") })], define(only("created", ["today"])), { ...context, tz: "Europe/Berlin", today: dayIn("Europe/Berlin", spring) });
  check("a day an hour short begins and ends where it does there", born.tasks.map((one) => one.id), ["t2", "t3"]);
  const many = Array.from({ length: 5_000 }, (_, i) => task(`t${i}`, { priority: i % 3 ? "low" : "high", title: `task ${(i * 7919) % 5000}`, labelIds: i % 5 ? [] : ["l1"] }));
  const heavy = define({ match: "all", rules: [{ field: "priority", values: ["high", "low"] }, { field: "label", values: ["l2"], not: true }, { field: "due", values: ["none"] }] }, { sort: { key: "title", dir: "asc" } });
  applyView(many, heavy, context);
  const began = performance.now();
  for (let i = 0; i < 5; i += 1) applyView(many, heavy, context);
  check("five thousand are gone through at once", (performance.now() - began) / 5 < 60, true);

  const [ann, bob, cat] = ["ann-v", "bob-v", "cat-v"].map((name) => w.person(name)) as [Person, Person, Person];
  const { w: ws } = await w.desk(ann, w.machine(ann, "mac"));
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: { status: number; body: any }): unknown => [answer.status, answer.body?.error?.code ?? null];
  for (const who of [bob, cat]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const feed = await Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await w.call(ann, "POST", `${at}/tickets`, {})).body.ticket}`);
  const definition = define(only("priority", ["high"]));
  const mine = (await api(bob, "POST", "/views", { name: "SECRETVIEW", scope: "workspace", definition })).body;
  const shared = (await api(bob, "POST", "/views", { name: "Shared", scope: "workspace", visibility: "workspace", definition })).body;
  const names = async (who: Person): Promise<string[]> => (await api(who, "GET", "/views")).body.views?.map((one: any) => one.name).toSorted();
  check("a view is its maker's unless shared", [mine.visibility, await names(bob), await names(ann)], ["private", ["SECRETVIEW", "Shared"], ["Shared"]]);
  check("another's private one is not there, to the owner either", [(await api(ann, "GET", `/views/${mine.id}`)).status, (await api(ann, "PATCH", `/views/${mine.id}`, { expectedRevision: 1, name: "x" })).status, (await api(ann, "DELETE", `/views/${mine.id}`)).status, (await api(ann, "GET", `/views/${mine.id}/tasks`)).status], [404, 404, 404, 404]);
  check("a shared one is changed by its maker and an admin", [(await api(cat, "PATCH", `/views/${shared.id}`, { expectedRevision: 1, name: "x" })).status, (await api(ann, "PATCH", `/views/${shared.id}`, { expectedRevision: 1, name: "Shared 2" })).body.revision], [403, 2]);
  check("from an older one it is refused", [code(await api(bob, "PATCH", `/views/${shared.id}`, { expectedRevision: 1, name: "y" })), (await api(bob, "PATCH", `/views/${shared.id}`, { name: "y" })).status], [[409, "revision_conflict"], 400]);
  check("a definition that is none is refused", [(await api(bob, "POST", "/views", { name: "x", scope: "workspace", definition: { ...definition, layout: "cake" } })).status, (await api(bob, "POST", "/views", { name: "x", scope: "workspace", definition: define(only("colour", ["red"])) })).status, (await api(bob, "POST", "/views", { name: "x", scope: "my", qualifier: "any", visibility: "workspace", definition })).status], [400, 400, 400]);
  const closed = (await api(bob, "POST", "/projects", { name: "closed", access: "private" })).body.id;
  const inClosed = (await api(bob, "POST", "/views", { name: "INCLOSED", scope: "project", projectId: closed, visibility: "workspace", definition })).body;
  check("a hidden project's view is seen by who sees the project", [await names(ann), (await api(ann, "GET", `/views/${inClosed.id}`)).status, (await api(ann, "POST", "/pins", { type: "view", id: inClosed.id })).status], [["Shared 2"], 404, 404]);

  const open = (await api(bob, "POST", "/tasks", { title: "open high", priority: "high" })).body;
  const hid = (await api(bob, "POST", "/tasks", { title: "HIDDENTASK", priority: "high", projectId: closed })).body;
  await api(bob, "POST", "/tasks", { title: "low", priority: "low" });
  const through = async (who: Person): Promise<string[]> => (await api(who, "GET", `/views/${shared.id}/tasks?today=${today}&tz=UTC`)).body.tasks.map((one: any) => one.id);
  check("through one view each sees their own", [(await through(bob)).toSorted(), await through(ann)], [[hid.id, open.id].toSorted(), [open.id]]);
  const first = (await api(bob, "GET", `/views/${shared.id}/tasks?limit=1`)).body;
  check("the whole count comes with a part", first.total > 1 && first.tasks.length === 1, true);
  const second = (await api(bob, "GET", `/views/${shared.id}/tasks?limit=1&cursor=${encodeURIComponent(first.next)}`)).body;
  check("page after page, nothing twice", [first.tasks.length, second.tasks.length, first.tasks[0].id !== second.tasks[0].id, second.next], [1, 1, true, null]);

  const pins = async (who: Person): Promise<string[]> => (await api(who, "GET", "/pins")).body.pins.map((one: any) => one.id);
  check("a pin is one's own, once", [(await api(bob, "POST", "/pins", { type: "task", id: hid.id })).status, code(await api(bob, "POST", "/pins", { type: "task", id: hid.id })), (await api(bob, "POST", "/pins", { type: "task", id: open.id })).status, await pins(ann)], [201, [409, "already_pinned"], 201, []]);
  check("what is not seen is not pinned", (await api(ann, "POST", "/pins", { type: "task", id: hid.id })).status, 404);
  await api(bob, "PUT", "/pins/order", { pins: [{ type: "task", id: open.id }, { type: "task", id: hid.id }] });
  check("they are put in order, and off", [await pins(bob), (await api(bob, "DELETE", `/pins/task/${open.id}`)).status, (await api(bob, "DELETE", `/pins/task/${open.id}`)).status, await pins(bob)], [[open.id, hid.id], 204, 204, [hid.id]]);
  await api(bob, "PUT", "/view-preferences", { order: ["mine", shared.id, "nonsense"], hidden: ["working"] });
  check("the order of one's views is kept, the unknown dropped", [(await api(bob, "GET", "/view-preferences")).body, (await api(ann, "GET", "/view-preferences")).body.hidden], [{ order: ["mine", shared.id], hidden: ["working"], projects: [] }, []]);
  const plain = (await api(bob, "POST", "/projects", { name: "plain" })).body.id;
  const order = async (who: Person): Promise<unknown> => (await api(who, "GET", "/view-preferences")).body.projects;
  await api(bob, "PUT", "/view-preferences", { order: ["mine"], hidden: [], projects: [closed, plain, "nonsense"] });
  await api(ann, "PUT", "/view-preferences", { order: [], hidden: [], projects: [closed, plain] });
  check("projects stand in one's own order, the unseen dropped", [await order(bob), await order(ann), await order(cat)], [[closed, plain], [plain], []]);
  await api(bob, "PUT", "/view-preferences", { order: ["working"], hidden: [] });
  check("a page that knows nothing of projects leaves their order", (await api(bob, "GET", "/view-preferences")).body, { order: ["working"], hidden: [], projects: [closed, plain] });
  check("an order that is no list is refused", (await api(bob, "PUT", "/view-preferences", { order: [], hidden: [], projects: "x" })).status, 400);

  const comment = (await api(bob, "POST", `/tasks/${open.id}/comments`, { text: "keep this" })).body.comment.id;
  await api(cat, "POST", `/comments/${comment}/pin`);
  const held = async (): Promise<unknown> => (await api(ann, "GET", `/tasks/${open.id}/comments`)).body.comments.find((one: any) => one.id === comment)?.pinned?.by ?? null;
  check("any member holds a comment up, and lets it go", [await held(), (await api(ann, "DELETE", `/comments/${comment}/pin`)).status, await held()], [cat.id, 200, null]);

  await api(bob, "DELETE", `/projects/${closed}?tasks=delete`);
  check("a deleted project takes its views along", (await api(bob, "GET", `/views/${inClosed.id}`)).status, 404);
  const last = (await api(ann, "POST", "/tasks", { title: "last-v" })).body.id as string;
  await feed.wait((message) => message.data?.id === last);
  const told = JSON.stringify(feed.got);
  check("her feed has the shared one and no word of the rest", [told.includes(shared.id), told.includes(mine.id), told.includes(inClosed.id), told.includes("SECRETVIEW"), told.includes("pins.changed")], [true, false, false, false, false]);
  await api(ann, "PATCH", `/members/${cat.id}`, { role: "guest", projects: [(await api(ann, "POST", "/projects", { name: "for guests" })).body.id] });
  const listed = (await api(ann, "GET", "/projects")).body.projects.map((one: any) => one.id) as string[];
  await api(cat, "PUT", "/view-preferences", { order: ["mine", shared.id], hidden: [], projects: listed });
  check("a guest's own order holds what a guest sees", [(await api(cat, "GET", "/view-preferences")).body.order, (await api(cat, "GET", "/view-preferences")).body.projects.length], [["mine"], 1]);
  check("a guest has no views and makes none", [(await api(cat, "GET", "/views")).body.views, (await api(cat, "POST", "/views", { name: "x", scope: "workspace", definition })).status], [[], 403]);
  await api(ann, "DELETE", `/members/${bob.id}`);
  check("one who leaves leaves the shared ones", await names(ann), ["Shared 2"]);
  feed.close();
}
