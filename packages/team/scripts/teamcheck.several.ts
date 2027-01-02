import { Tape, check, type Person, type World } from "./teamcheck.world.js";

export async function several(w: World): Promise<void> {
  const [ann, bob, cat, dan] = ["ann-s", "bob-s", "cat-s", "dan-s"].map((name) => w.person(name)) as [Person, Person, Person, Person];
  const mac = w.machine(ann, "mac");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [] });
  await tape.wait((message) => message.type === "welcome");
  const { w: ws, agent: ada } = await w.desk(ann, mac);
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: { status: number; body: any }): unknown => [answer.status, answer.body?.error?.code ?? null];
  const link = (await api(ann, "POST", "/links", { role: "member" })).body.code as string;
  for (const who of [bob, cat, dan]) await w.call(who, "POST", `/links/${link}/join`, {});
  const make = async (title: string, more: Record<string, unknown> = {}): Promise<any> => (await api(ann, "POST", "/tasks", { title, ...more })).body;
  const put = (id: string, change: unknown): Promise<any> => api(ann, "PATCH", `/tasks/${id}`, change);
  const heard = async (who: Person, id: string): Promise<boolean> => (await api(who, "GET", "/inbox")).body.rows.some((row: any) => row.taskId === id);
  const given = (answer: any): unknown => [answer.body.personId, answer.body.agentId, "personIds" in answer.body];

  const pair = await api(ann, "POST", "/tasks", { title: "two", personIds: [bob.id, cat.id] });
  check("a task is not given to two", code(pair), [422, "one_person"]);
  const one0 = await make("one of them", { personId: bob.id });
  check("it is given to one, who hears of it", [one0.personId, "personIds" in one0, await heard(bob, one0.id), await heard(cat, one0.id)], [bob.id, false, true, false]);
  check("another takes the place of the first", [given(await put(one0.id, { personId: cat.id })), await heard(cat, one0.id)], [[cat.id, null, false], true]);
  check("two at once are refused and nothing moves", [code(await put(one0.id, { personIds: [bob.id, dan.id] })), given(await api(ann, "GET", `/tasks/${one0.id}`))], [[422, "one_person"], [cat.id, null, false]]);
  check("a page open from before still gives it to one, and to nobody", [given(await put(one0.id, { personIds: [dan.id] })), given(await put(one0.id, { personIds: [] }))], [[dan.id, null, false], [null, null, false]]);
  await put(one0.id, { personId: cat.id });
  check("an agent takes the place of the person, a person of the agent", [given(await put(one0.id, { agentId: ada, start: false })), given(await put(one0.id, { personId: bob.id }))], [[null, ada, false], [bob.id, null, false]]);
  check("a person and an agent at once are a mistake", (await put(one0.id, { personId: bob.id, agentId: ada })).status, 400);
  check("a stranger is not there", (await put(one0.id, { personId: w.person("nobody-s").id })).status, 404);

  const other = await make("other", { personId: cat.id });
  const batch = (body: unknown): Promise<any> => api(ann, "POST", "/tasks/batch", { ids: [one0.id, other.id], ...(body as object) });
  const held = async (): Promise<unknown> => Promise.all([one0.id, other.id].map(async (id) => (await api(ann, "GET", `/tasks/${id}`)).body.personId));
  check("many tasks are given to one", [(await batch({ change: { personId: dan.id } })).status, await held()], [200, [dan.id, dan.id]]);
  check("the old way of adding one gives them to that one", [(await batch({ addPersonIds: [cat.id] })).status, await held()], [200, [cat.id, cat.id]]);
  check("and two are refused", [code(await batch({ addPersonIds: [bob.id, dan.id] })), await held()], [[422, "one_person"], [cat.id, cat.id]]);
  check("who leaves has none of them", [(await api(ann, "DELETE", `/members/${cat.id}`)).status < 300, await held()], [true, [null, null]]);

  const root = await make("root");
  const [one, two, three, late] = [await make("one", { parentId: root.id }), await make("two", { parentId: root.id }), await make("three", { parentId: root.id }), await make("late", { parentId: root.id, stage: 2 })];
  const order = (id: string, above: string | null, below: string | null, more: object = {}): Promise<any> => api(ann, "POST", `/tasks/${id}/order`, { above, below, ...more });
  const stand = async (): Promise<unknown> =>
    (await Promise.all([one, two, three, late].map(async (kid) => (await api(ann, "GET", `/tasks/${kid.id}`)).body)))
      .sort((a: any, b: any) => (a.subPosition ?? a.number) - (b.subPosition ?? b.number))
      .map((kid: any) => kid.title);
  check("subtasks stand as they were made", await stand(), ["one", "two", "three", "late"]);
  check("the last is put first and it is kept", [(await order(three.id, null, one.id)).status, await stand()], [200, ["three", "one", "two", "late"]]);
  check("and between two", [(await order(three.id, one.id, two.id)).status, await stand()], [200, ["one", "three", "two", "late"]]);
  check("neighbours the wrong way round are refused", code(await order(three.id, two.id, one.id)), [409, "order_changed"]);
  check("so is a neighbour of another stage", code(await order(three.id, late.id, null)), [409, "order_changed"]);
  check("unless the stage comes with it", await order(three.id, late.id, null, { stage: 2 }).then((answer) => [answer.status, answer.body.stage]), [200, 2]);
  check("itself, or one twice, is a mistake", [(await order(one.id, one.id, null)).status, (await order(one.id, two.id, two.id)).status], [400, 400]);
  check("who has no parent has no place among subtasks", (await order(root.id, null, null)).status, 400);
}
