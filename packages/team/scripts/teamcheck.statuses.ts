import pg from "pg";
import { Tape, check, until, type Person, type World } from "./teamcheck.world.js";

/** A workspace's own statuses: who makes them, what each category does to a task, and that none is lost from under one. */
export async function statuses(w: World): Promise<void> {
  const [ann, bob, eve] = ["ann-st", "bob-st", "eve-st"].map((name) => w.person(name)) as [Person, Person, Person];
  const mac = w.machine(ann, "mac");
  const dial = async (more: Record<string, unknown>): Promise<Tape> => {
    const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
    tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, extensions: true, ...more });
    await tape.wait((message) => message.type === "welcome");
    return tape;
  };
  let tape = await dial({});
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => { const id = `st${++asked}`; tape.send({ ...message, id }); return tape.wait((answer) => answer.id === id); };
  const claim = async (): Promise<any[]> => (await ask({ type: "claim", max: 20 })).runs;
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "statuses" })).body.id as string;
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: any): unknown => [answer.status, answer.body?.error?.code ?? null];
  for (const who of [bob, eve]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const project = (await api(ann, "POST", "/projects", { name: "p" })).body.id as string;
  await api(ann, "PATCH", `/members/${eve.id}`, { role: "guest", projects: [project] });
  const agent = (await api(ann, "POST", "/agents", { name: "Ada", machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp/x", maxRuns: 9 })).body.id as string;
  const list = async (who = ann): Promise<any[]> => (await api(who, "GET", "/statuses")).body.statuses;
  const make = (body: Record<string, unknown>, who = ann): Promise<any> => api(who, "POST", "/statuses", body);
  const task = async (more: Record<string, unknown> = {}): Promise<any> => (await api(ann, "POST", "/tasks", { title: "t", ...more })).body;
  const move = (id: string, status: string): Promise<any> => api(ann, "PATCH", `/tasks/${id}`, { status });

  // Making them.
  const seven = ["backlog", "todo", "in_progress", "in_review", "blocked", "done", "cancelled"];
  check("every workspace has the seven, a guest reads them too", [(await list()).map((one) => one.key), (await list(eve)).length], [seven, 7]);
  check("a plain member makes none", [code(await make({ name: "x", category: "started" }, bob)), code(await make({ name: "x", category: "started" }, eve))], [[403, "forbidden"], [403, "forbidden"]]);
  const qa = await make({ name: "QA: Review", category: "started", color: "blue" });
  check("a key comes of the name", [qa.status, qa.body.key, qa.body.category, qa.body.parking], [201, "qa_review", "started", false]);
  check("or of the category where the name has no Latin letter", [(await make({ name: "Проверка", category: "started" })).body.key, (await make({ name: "发布", category: "done" })).body.key], ["started_1", "done_1"]);
  check("no name twice, in any case, a built-in one's neither", [code(await make({ name: "qa: review", category: "done" })), code(await make({ name: "DONE", category: "done" })), code(await make({ name: "Other", key: "todo", category: "started" })), code(await make({ name: "проверка", category: "started" }))], Array(4).fill([409, "status_taken"]));
  check("nonsense is refused", (await Promise.all([{ name: "", category: "started" }, { name: "a", category: "later" }, { name: "a", key: "A B", category: "started" }, { name: "a".repeat(65), category: "started" }, { name: "a", category: "done", parking: true }, { name: "a", category: "started", color: "url(x)" }, { name: "a" }].map((one) => make(one)))).map((one) => one.status), Array(7).fill(400));
  check("the seven are not touched", [code(await api(ann, "PATCH", "/statuses/done", { name: "Finished" })), code(await api(ann, "DELETE", "/statuses/todo"))], [[403, "forbidden"], [403, "forbidden"]]);
  const icebox = (await make({ name: "Icebox", category: "unstarted", parking: true })).body.key as string;
  const shipped = "done_1";
  await make({ name: "Rejected", category: "closed" });
  await api(ann, "PATCH", "/statuses/started_1", { position: 0 });
  check("they stand by category, then as put", (await list()).map((one) => one.key), ["backlog", "todo", icebox, "started_1", "in_progress", "in_review", "blocked", "qa_review", "done", shipped, "cancelled", "rejected"]);

  // What a category does.
  const parked = await task({ agentId: agent, status: icebox });
  check("in a parking one nothing starts", [parked.category, parked.run ?? null, await claim()], ["unstarted", null, []]);
  await move(parked.id, "todo");
  const plain = await claim();
  check("a machine that knows no own statuses is given no such work, and it is said why", [plain, (await api(ann, "GET", `/agents/${agent}/runs`)).body.runs[0]?.error?.code], [[], "machine_outdated"]);
  tape.close();
  await until(() => tape.closed);
  tape = await dial({ processes: true });
  const [parent, first] = [await task(), await task()];
  const second = await task({ agentId: agent, blockedBy: [first.id] });
  check("what waits for a task waits while it is only started", [(await move(first.id, "started_1")).body.status, await claim()], ["started_1", []]);
  await api(ann, "PATCH", `/tasks/${first.id}`, { parentId: parent.id });
  await move(first.id, shipped);
  check("an own done one is done, wherever it is counted", [(await api(ann, "GET", `/tasks/${first.id}`)).body.category, JSON.stringify((await api(ann, "GET", `/tasks/${parent.id}`)).body).includes('"children":{"total":1,"closed":1}')], ["done", true]);
  const freed = await claim();
  check("and frees what waited for it", freed.map((one) => one.task.id), [second.id]);
  await ask({ type: "run_started", run: freed[0].run, attempt: 1, session: "f" });
  await ask({ type: "run_finished", run: freed[0].run, attempt: 1, outcome: "succeeded", text: "ok", error: null, handover: null });
  const live = await task({ agentId: agent });
  const [run] = await claim();
  check("to one that knows, the work goes, with the names", [run?.run, run?.prompt.includes("qa_review"), run?.prompt.includes(icebox)], [live.run?.id, true, true]);
  await ask({ type: "run_started", run: run.run, attempt: run.attempt, session: "s" });
  const as = { id: "", key: run.token as string };
  check("its agent reads them and moves its task into one", [(await w.call(as, "GET", `${at}/statuses`)).status, (await w.call(as, "PATCH", `${at}/tasks/${live.id}`, { status: "qa_review" })).body.status, (await w.call(as, "POST", `${at}/statuses`, { name: "mine", category: "started" })).status], [200, "qa_review", 403]);
  await ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome: "succeeded", text: "ok", error: null, handover: null });
  check("a status nobody has is refused with those there are", [(await move(live.id, "nowhere")).status, String((await move(live.id, "nowhere")).body.error?.message).includes("qa_review")], [400, true]);

  // Archiving.
  const used = await api(ann, "DELETE", "/statuses/qa_review");
  check("one in use stays", [code(used), used.body.error.detail?.count], [[409, "status_in_use"], 1]);
  check("changing its parking moves its tasks along", [(await api(ann, "PATCH", "/statuses/qa_review", { parking: true })).status, (await api(ann, "GET", `/tasks/${live.id}`)).body.status], [200, "qa_review"]);
  await move(live.id, "todo");
  check("empty it goes, twice the same, and its key is spent", [(await api(ann, "DELETE", "/statuses/qa_review")).status, (await api(ann, "DELETE", "/statuses/qa_review")).status, (await move(live.id, "qa_review")).status, code(await make({ name: "New", key: "qa_review", category: "started" })), (await make({ name: "QA: Review", category: "started" })).body.key], [204, 204, 400, [409, "status_taken"], "qa_review_2"]);
  check("history still names it", (await list()).find((one) => one.key === "qa_review")?.archived, true);
  const races = await Promise.all(Array.from({ length: 8 }, async (_each, i) => {
    const { key } = (await make({ name: `race ${i}`, category: "started" })).body;
    const one = await task();
    const [moved, gone] = await Promise.all([move(one.id, key), api(ann, "DELETE", `/statuses/${key}`)]);
    return (moved.status === 200) !== (gone.status === 204);
  }));
  check("a move into one and its archiving never both pass", races.every(Boolean), true);
  for (let i = (await list()).filter((one) => !one.archived).length - 7; i < 40; i += 1) await make({ name: `more ${i}`, category: "started" });
  check("forty and no more", code(await make({ name: "one too many", category: "started" })), [409, "too_many_statuses"]);

  // The database keeps its own word.
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  check("a status that is not there cannot be written at all", await db.query("UPDATE tasks SET status = 'nowhere' WHERE id = $1", [live.id]).then(() => "written", () => "refused"), "refused");
  check("every task's category is its status's", (await db.query("SELECT 1 FROM tasks t JOIN statuses s ON s.workspace_id = t.workspace_id AND s.key = t.status WHERE t.category <> s.category OR t.parked <> s.parking")).rowCount, 0);
  await db.end();
  tape.close();
}
