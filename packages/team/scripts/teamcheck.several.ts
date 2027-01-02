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
  const people = (answer: any): unknown => [answer.body.personId, answer.body.personIds];
  const heard = async (who: Person, id: string): Promise<boolean> => (await api(who, "GET", "/inbox")).body.rows.some((row: any) => row.taskId === id);

  const both = await make("both", { personIds: [bob.id, cat.id, bob.id] });
  check("a task is given to several, each once, the first of them in the old field", [both.personId, both.personIds], [bob.id, [bob.id, cat.id]]);
  check("each of them hears of it, and nobody else", [await heard(bob, both.id), await heard(cat, both.id), await heard(dan, both.id)], [true, true, false]);
  check("the first goes, the next is the first", people(await put(both.id, { personIds: [cat.id] })), [cat.id, [cat.id]]);
  check("one more is put after", people(await put(both.id, { personIds: [cat.id, dan.id] })), [cat.id, [cat.id, dan.id]]);
  check("who came with it hears", await heard(dan, both.id), true);
  check("another order is no change", people(await put(both.id, { personIds: [dan.id, cat.id] })), [cat.id, [cat.id, dan.id]]);
  check("the old field sets one, and nobody", [people(await put(both.id, { personId: bob.id })), people(await put(both.id, { personId: null }))], [[bob.id, [bob.id]], [null, []]]);
  check("both fields, or people and an agent, are a mistake", [(await put(both.id, { personId: bob.id, personIds: [cat.id] })).status, (await put(both.id, { personIds: [cat.id], agentId: ada })).status], [400, 400]);
  check("a stranger is not there, nor is anybody added with them", [(await put(both.id, { personIds: [bob.id, w.person("nobody-s").id] })).status, (await api(ann, "GET", `/tasks/${both.id}`)).body.personIds], [404, []]);
  check("eleven are too many", (await put(both.id, { personIds: Array.from({ length: 11 }, (_, at) => `u_${at}`) })).status, 400);

  await put(both.id, { personIds: [bob.id, cat.id] });
  const agented = await put(both.id, { agentId: ada, start: false });
  check("an agent takes the place of them all", [agented.body.agentId, agented.body.personIds], [ada, []]);
  check("no people is no word about the agent", await put(both.id, { personIds: [] }).then((one) => [one.body.agentId, one.body.personIds]), [ada, []]);
  check("and people take the place of the agent", await put(both.id, { personIds: [cat.id, dan.id] }).then((one) => [one.body.agentId, one.body.personIds]), [null, [cat.id, dan.id]]);

  const other = await make("other", { personId: bob.id });
  const batch = (body: unknown): Promise<any> => api(ann, "POST", "/tasks/batch", { ids: [both.id, other.id], ...(body as object) });
  const held = async (): Promise<unknown> => Promise.all([both.id, other.id].map(async (id) => (await api(ann, "GET", `/tasks/${id}`)).body.personIds));
  check("many tasks get one person more, each keeps its own", [(await batch({ addPersonIds: [dan.id] })).status, await held()], [200, [[cat.id, dan.id], [bob.id, dan.id]]]);
  check("and lose one", [(await batch({ removePersonIds: [dan.id] })).status, await held()], [200, [[cat.id], [bob.id]]]);
  check("adding and setting at once is a mistake", (await batch({ addPersonIds: [dan.id], change: { personId: cat.id } })).status, 400);

  await put(both.id, { personIds: [cat.id, dan.id, bob.id] });
  check("who leaves is taken off, the others stay", [(await api(ann, "DELETE", `/members/${cat.id}`)).status < 300, people(await api(ann, "GET", `/tasks/${both.id}`))], [true, [dan.id, [dan.id, bob.id]]]);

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
