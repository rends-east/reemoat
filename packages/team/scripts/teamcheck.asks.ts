import pg from "pg";
import { Tape, check, until, world, type Person, type World } from "./teamcheck.world.js";

/** Texts saved over each other, tasks asked for in words, questions with buttons, reactions, a project followed, a run handed on. */
export async function asks(): Promise<void> {
  const w = await world({ tickMs: 50 });
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  try {
    await said(w, db);
  } finally {
    await db.end();
    await w.close();
  }
}

async function said(w: World, db: pg.Client): Promise<void> {
  const [ann, bob, cat, dan] = ["ann-as", "bob-as", "cat-as", "dan-as"].map((name) => w.person(name)) as [Person, Person, Person, Person];
  const mac = w.machine(bob, "mac");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, extensions: true });
  await tape.wait((message) => message.type === "welcome");
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => {
    const id = `a${++asked}`;
    tape.send({ ...message, id });
    return tape.wait((answer) => answer.id === id);
  };
  const claim = async (): Promise<any[]> => (await ask({ type: "claim", max: 20 })).runs;
  const start = (run: any): Promise<any> => ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` });
  const finish = (run: any, text = "ok", outcome = "succeeded", error: unknown = null): Promise<any> => ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome, text, error, handover: null });
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "asks" })).body.id as string;
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: { status: number; body: any }): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];
  for (const who of [bob, cat, dan]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const shown = (await api(ann, "POST", "/projects", { name: "shown" })).body.id as string;
  const shut = (await api(ann, "POST", "/projects", { name: "SHUTPROJECT", access: "private" })).body.id as string;
  await api(ann, "PATCH", `/members/${dan.id}`, { role: "guest", projects: [shown] });
  const agent = async (name: string, mode: object): Promise<string> => (await api(bob, "POST", "/agents", { name, machineId: mac.id, harness: "claude", cwd: "/tmp/x", maxRuns: 9, access: mode })).body.id;
  const all = { mode: "public_to", targets: [{ type: "workspace" }] };
  const [ada, zed, own] = [await agent("Ada", all), await agent("Zed", all), await agent("Own", { mode: "private" })];
  const inbox = async (who: Person): Promise<any[]> => (await api(who, "GET", "/inbox")).body.rows;
  const robot = (run: any): Person => ({ id: "", key: run.token });

  // Two people on one text.
  const task = (await api(ann, "POST", "/tasks", { title: "Text", description: "one", projectId: shown })).body;
  const mine = await api(ann, "PATCH", `/tasks/${task.id}`, { description: "ann's", textRevision: task.textRevision });
  const his = await api(bob, "PATCH", `/tasks/${task.id}`, { description: "bob's", textRevision: task.textRevision });
  check("a text over a newer one is refused with the newer", [mine.status, code(his), his.body.error.detail.description, his.body.error.detail.textRevision === mine.body.textRevision], [200, [409, "text_conflict"], "ann's", true]);
  const two = await Promise.all(["x", "y"].map((title) => api(ann, "PATCH", `/tasks/${task.id}`, { title, textRevision: mine.body.textRevision })));
  check("two at once: one is in", two.map((one) => one.status).sort(), [200, 409]);
  const now = (await api(ann, "GET", `/tasks/${task.id}`)).body;
  await api(ann, "PATCH", `/tasks/${task.id}`, { priority: "high" });
  check("what is no text does not count, and one with no number is as before", [(await api(ann, "GET", `/tasks/${task.id}`)).body.textRevision === now.textRevision, (await api(ann, "PATCH", `/tasks/${task.id}`, { description: "free" })).status], [true, 200]);

  // The same task twice.
  const again = (who: Person, title: string, more: object = {}): Promise<any> => api(who, "POST", "/tasks", { title, allowDuplicate: false, ...more });
  const first = (await again(ann, "Fix the Door")).body;
  const twin = await again(ann, " fix  the door ");
  check("the same open task by the same person is asked about", [code(twin), twin.body.error.detail.task.id], [[409, "active_duplicate"], first.id]);
  check("not by another, elsewhere, or when wanted", [(await again(bob, "Fix the Door")).status, (await again(ann, "Fix the Door", { projectId: shown })).status, (await api(ann, "POST", "/tasks", { title: "Fix the Door", allowDuplicate: true })).status], [201, 201, 201]);
  const pair = await Promise.all([1, 2].map(() => again(ann, "At once")));
  check("two at once make one", pair.map((one) => one.status).sort(), [201, 409]);

  // Asked for in words.
  const quick = await api(cat, "POST", "/quick-tasks", { text: "QUICKWORDS please", agentId: ada, projectId: shown });
  const [filing] = await claim();
  check("a task asked for in words is a run of no task", [quick.status, filing?.task, filing?.prompt.includes("QUICKWORDS")], [202, null, true]);
  await start(filing);
  const filed = await w.call(robot(filing), "POST", `${at}/tasks`, { title: "Filed", projectId: shown });
  await finish(filing);
  check("the agent files it in the asker's name, who hears of it", [filed.body.createdBy, (await until(async () => (await inbox(cat)).find((one) => one.kind === "quick_task_done")))?.taskId], [cat.id, filed.body.id]);
  await api(cat, "POST", "/quick-tasks", { text: "NOTHINGFILED", agentId: ada });
  const [idle] = await claim();
  await start(idle);
  await finish(idle, "I could not");
  const failedRow = await until(async () => (await inbox(cat)).find((one) => one.kind === "quick_task_failed"));
  check("one that filed nothing says so, with the words", [failedRow?.details?.asked, failedRow?.details?.words], ["NOTHINGFILED", "I could not"]);
  check("not by who may not start that agent, nor into what he does not see", [(await api(cat, "POST", "/quick-tasks", { text: "x", agentId: own })).status, (await api(dan, "POST", "/quick-tasks", { text: "x", agentId: ada })).status, (await api(cat, "POST", "/quick-tasks", { text: "x", agentId: ada, projectId: shut })).status].every((status) => status === 403 || status === 404), true);
  check("and nothing started by it", await claim(), []);

  // A question with buttons.
  const work = (await api(cat, "POST", "/tasks", { title: "work", projectId: shown, agentId: ada })).body;
  const [turn] = await claim();
  await start(turn);
  const put = (body: object, run = turn): Promise<any> => w.call(robot(run), "POST", `${at}/questions`, body);
  check("a question takes two to six choices and calls nobody", [(await put({ question: "Which?", options: ["one"] })).status, (await put({ question: "Which?", options: ["a", "a"] })).status, (await put({ question: `[@x](mention://person/${ann.id})`, options: ["a", "b"] })).status, (await api(cat, "POST", "/questions", { question: "Which?", options: ["a", "b"] })).status], [400, 400, 400, 403]);
  const question = (await put({ question: "Which way?", options: ["Left", "Right"], note: "it matters" })).body.commentId as string;
  await finish(turn, "");
  const answer = (who: Person, body: object, id = question): Promise<any> => api(who, "POST", `/comments/${id}/answer`, body);
  check("only its choices, one of them, from who may start that agent", [(await answer(cat, { answers: [{ questionId: "q1", optionIds: ["o9"] }] })).status, (await answer(cat, { answers: [{ questionId: "q1", optionIds: ["o1", "o2"] }] })).status, (await answer(dan, { note: "x" })).status], [400, 400, 403]);
  const race = await Promise.all([answer(cat, { note: "slowly Left" }), answer(bob, { answers: [{ questionId: "q1", optionIds: ["o2"] }] })]);
  check("the first answer counts", race.map((one) => code(one)).sort((a, b) => a[0] - b[0]), [[201, null], [409, "already_answered"]]);
  const [goes, ...more] = await claim();
  check("and it alone starts the agent, with the choice in words", [more.length, goes?.task?.id, /Left|Right/.test(goes?.prompt ?? "")], [0, work.id, true]);
  const kept = (await api(cat, "GET", `/tasks/${work.id}/comments`)).body;
  check("the question keeps who answered what", JSON.stringify(kept).includes('"already') ? "no" : (await db.query("SELECT question->'answer'->'answers' AS c FROM comments WHERE id = $1", [question])).rows[0].c.length < 2, true);
  await start(goes);

  // Reactions.
  const remark = (await api(cat, "POST", `/tasks/${work.id}/comments`, { text: "look" })).body.comment.id as string;
  const react = (who: Person, emoji: string, path = `/comments/${remark}`): Promise<any> => api(who, "POST", `${path}/reactions`, { emoji });
  check("one emoji and nothing else", [(await react(bob, "👍")).status, (await react(bob, "ok")).status, (await react(bob, "👍👍")).status, (await react(bob, "<b>")).status, (await react(bob, "👨‍👩‍👧")).status], [200, 400, 400, 400, 200]);
  await react(bob, "👍");
  await react(dan, "👍");
  await w.call(robot(goes), "POST", `${at}/comments/${remark}/reactions`, { emoji: "👀" });
  const seen = (await db.query("SELECT emoji, by_type FROM reactions WHERE comment_id = $1 ORDER BY ord", [remark])).rows;
  check("one of a kind a person, a guest and an agent too", seen.map((row) => row.by_type), ["person", "person", "person", "agent"]);
  check("its author hears once, nobody is started", [(await inbox(cat)).filter((one) => one.kind === "reaction").length, (await db.query("SELECT 1 FROM notices WHERE kind = 'reaction' AND user_id = $1", [cat.id])).rowCount, await claim()], [1, 1, []]);
  check("none on what one does not see", (await react(dan, "👍", `/tasks/${first.id}`)).status, 404);
  check("taken back", (await api(bob, "DELETE", `/comments/${remark}/reactions?emoji=${encodeURIComponent("👍")}`)).body.reactions?.find((one: any) => one.emoji === "👍")?.by.map((by: any) => by.id), [dan.id]);
  const many = ["😀", "😁", "😂", "😃", "😄", "😅", "😆", "😇", "😈", "😉", "😊", "😋", "😌", "😍", "😎", "😏", "😐", "😑", "😒", "😓"];
  const flood = [];
  for (const emoji of many) flood.push((await react(ann, emoji)).status);
  check("twenty kinds and no more", [flood.filter((status) => status < 300).length < 20, flood.at(-1)], [true, 409]);

  // Out of a thread.
  const sub = await api(cat, "POST", `/comments/${remark}/task`, { title: "Out of it" });
  check("a subtask is made out of a thread, and each knows the other", [sub.status, sub.body.parentId, sub.body.fromCommentId, sub.body.description.includes("look")], [201, work.id, remark, true]);

  // Handing on, and clearing.
  await api(bob, "PATCH", `/agents/${zed}`, { maxRuns: 1 });
  const long = (await api(cat, "POST", "/tasks", { title: "long", projectId: shown, agentId: zed })).body.run;
  const [busy] = await claim();
  await start(busy);
  check("a run under way is not handed on", [busy?.run === long.id, code(await api(cat, "POST", `/runs/${long.id}/reassign`, { agentId: ada }))], [true, [409, "run_not_queued"]]);
  const waits = (await api(cat, "POST", "/tasks", { title: "waits", projectId: shown, agentId: zed })).body;
  check("nor one waiting by who may not start the other", [(await api(cat, "POST", `/runs/${waits.run.id}/reassign`, { agentId: own })).status, (await api(dan, "POST", `/runs/${waits.run.id}/reassign`, { agentId: ada })).status], [403, 403]);
  const moved = await api(cat, "POST", `/runs/${waits.run.id}/reassign`, { agentId: ada });
  const old = (await api(cat, "GET", `/runs/${waits.run.id}`)).body;
  check("handed on it is the other's, and the old one says where it went", [moved.status, moved.body.agentId, old.status, old.movedTo?.runId ?? old.movedTo?.id ?? old.movedTo], [201, ada, "cancelled", moved.body.id]);
  await ask({ type: "run_events", run: busy.run, attempt: 1, events: [{ seq: 1, at: Date.now(), kind: "text", data: { text: "LOGWORD" } }] });
  check("a run's log is not cleared while it works", code(await api(cat, "DELETE", `/runs/${long.id}/events`)), [409, "run_not_finished"]);
  await finish(busy, "RESULTWORD");
  check("nor by who only sees the task", (await api(dan, "DELETE", `/runs/${long.id}/events`)).status, 403);
  await api(cat, "DELETE", `/runs/${long.id}/events`);
  const cleared = (await api(cat, "GET", `/runs/${long.id}`)).body;
  check("cleared, the words are gone, the result and who did it stay", [(await db.query("SELECT 1 FROM run_events WHERE run_id = $1", [long.id])).rowCount, cleared.text, cleared.logCleared?.by], [0, "RESULTWORD", cat.id]);

  // Following a project.
  check("a project one sees is followed, no other", [(await api(dan, "PUT", `/projects/${shown}/follow`)).status, (await api(cat, "PUT", `/projects/${shut}/follow`)).status, (await api(dan, "GET", "/projects")).body.projects.map((one: any) => one.following)], [204, 404, [true]]);
  const news = await api(dan, "GET", `/projects/${shown}/activity`);
  check("its news are its own", [news.status, news.body.entries.length > 0, JSON.stringify(news.body).includes("SHUTPROJECT"), (await api(cat, "GET", `/projects/${shut}/activity`)).status], [200, true, false, 404]);

  // A letter.
  const invited = await api(ann, "POST", "/invitations", { email: "far@example.com" });
  check("with no mail set up an invitation says that none was sent", [invited.status, invited.body.mailed], [201, false]);
  const letter = (key: string | null): Promise<Response> => fetch(`${w.identityUrl}/v1/internal/mail/invitation`, { method: "POST", headers: { "content-type": "application/json", ...(key === null ? {} : { authorization: `Bearer ${key}` }) }, body: JSON.stringify({ to: "a@b.c", workspace: "W", inviter: "x", url: "https://x.example" }) });
  check("and nobody but the server asks for a letter", [(await letter(null)).status, (await letter(ann.key)).status, (await fetch(`${w.url}/v1/internal/mail/invitation`, { method: "POST" })).status], [401, 401, 404]);
  tape.close();
}
