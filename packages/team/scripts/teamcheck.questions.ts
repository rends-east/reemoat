import pg from "pg";
import { Tape, check, until, type Person, type World } from "./teamcheck.world.js";

/** An agent's questions: what one may hold, whom it waits for, the first answer, a dismissal, and what each does to the inbox. */
export async function questions(w: World): Promise<void> {
  const [ann, bob, cat] = ["ann-qu", "bob-qu", "cat-qu"].map((name) => w.person(name)) as [Person, Person, Person];
  const mac = w.machine(bob, "mac");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, extensions: true });
  await tape.wait((m) => m.type === "welcome");
  let n = 0;
  const tell = (m: Record<string, unknown>): Promise<any> => { const id = `a${++n}`; tape.send({ ...m, id }); return tape.wait((a) => a.id === id); };
  const claim = async (): Promise<any> => (await tell({ type: "claim", max: 20 })).runs[0];
  const start = (r: any) => tell({ type: "run_started", run: r.run, attempt: r.attempt, session: `s_${r.run}` });
  const finish = (r: any) => tell({ type: "run_finished", run: r.run, attempt: r.attempt, outcome: "succeeded", text: "", error: null, handover: null });
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "questions" })).body.id;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `/workspaces/${ws}${path}`, body);
  for (const who of [bob, cat]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const ada = (await api(bob, "POST", "/agents", { name: "Ada", machineId: mac.id, harness: "claude", cwd: "/tmp/x", maxRuns: 9, access: { mode: "public_to", targets: [{ type: "workspace" }] } })).body.id;
  const robot = (r: any): Person => ({ id: "", key: r.token });
  const inbox = async (who: Person) => (await api(who, "GET", "/inbox")).body.rows as any[];
  const rowOf = async (who: Person, id: string) => (await inbox(who)).find((r) => r.taskId === id);
  const brief = (r: any) => (r === undefined ? null : [r.kind, r.level, r.unread]);
  const code = (a: any) => [a.status, a.body?.error?.code ?? null];

  const turnOn = async (title: string) => {
    const task = (await api(cat, "POST", "/tasks", { title, agentId: ada })).body;
    const run = await claim();
    await start(run);
    return { task, run };
  };
  const put = (run: any, body: object) => w.call(robot(run), "POST", `/workspaces/${ws}/questions`, body);
  const options = [{ label: "Left", description: "west", recommended: true }, { label: "Right" }];

  const one = await turnOn("one");
  check("refusals of asking", [
    (await put(one.run, { questions: [] })).status,
    (await put(one.run, { questions: [{ title: "a", options: [{ label: "x" }] }] })).status,
    (await put(one.run, { questions: [{ title: "a", options: [{ label: "x", recommended: true }, { label: "y", recommended: true }] }] })).status,
    (await put(one.run, { questions: [{ id: "a", title: "a", options }, { id: "a", title: "b", options }] })).status,
    (await put(one.run, { questions: [{ title: "[@x](mention://member/1)", options }] })).status,
    (await put(one.run, { questions: Array(11).fill({ title: "a", options }) })).status,
  ], [400, 400, 400, 400, 400, 400]);
  const qid = (await put(one.run, { text: "Two things", questions: [{ title: "Which way?", options }, { id: "q1", type: "multiple", title: "Colours", options: ["red", "green"], allowOther: false }] })).body.commentId;
  await finish(one.run);
  const held = async (id: string) => (await api(cat, "GET", `/tasks/${id}/comments`)).body;
  const find = async (task: string, comment: string) => { const b = await held(task); return (b.comments ?? b).find((c: any) => c.id === comment); };
  const q = (await find(one.task.id, qid)).question;
  check("ids given, none twice", [q.state, q.items.map((i: any) => i.id), q.items[0].options.map((o: any) => o.id)], ["open", ["q2", "q1"], ["o1", "o2"]]);
  check("who asked is told", brief(await rowOf(cat, one.task.id)), ["agent_question", "action_required", true]);
  check("plain reply leaves it open", [(await api(ann, "POST", `/tasks/${one.task.id}/comments`, { text: "hm", parentId: qid })).status, (await find(one.task.id, qid)).question.state], [201, "open"]);
  const reply = await claim();
  if (reply) { await start(reply); await finish(reply); }
  const answer = (who: Person, body: object, id = qid) => api(who, "POST", `/comments/${id}/answer`, body);
  check("refusals of answering", [
    (await answer(cat, {})).status,
    (await answer(cat, { answers: [{ questionId: "q2", optionIds: ["o1", "o2"] }] })).status,
    (await answer(cat, { answers: [{ questionId: "q2", optionIds: ["o1"], other: "x" }] })).status,
    (await answer(cat, { answers: [{ questionId: "q1", optionIds: [], other: "x" }] })).status,
    (await answer(cat, { answers: [{ questionId: "q2", optionIds: ["o1"] }, { questionId: "q2", optionIds: ["o2"] }] })).status,
    (await answer(cat, { answers: [{ questionId: "no", optionIds: ["o1"] }] })).status,
  ], [400, 400, 400, 400, 400, 400]);
  const before = await rowOf(cat, one.task.id);
  const done = await answer(cat, { answers: [{ questionId: "q2", optionIds: [], other: `ask [@Bob](mention://member/${bob.id})\nplease` }], note: "n" });
  check("answered", [done.status, done.body.comment.text.split("\n\n").slice(1)], [201, ["**Which way?**", "> ask @Bob\n> please", "Not answered:", "- Colours", "n"]]);
  check("row was the question's", [brief(before)?.[0], brief(await rowOf(cat, one.task.id))], [before.kind, null]);
  const second = await answer(ann, { note: "late" });
  check("second", [code(second), second.body.error.detail?.question?.state], [[409, "already_answered"], "answered"]);
  const run2 = await claim();
  check("asker starts", run2?.task?.id, one.task.id);
  check("delete the answer opens it", [(await api(cat, "DELETE", `/comments/${done.body.comment.id}`)).status, (await find(one.task.id, qid)).question.state, brief(await rowOf(cat, one.task.id))?.[0]], [204, "open", "agent_question"]);

  const two = await turnOn("two");
  const q2 = (await put(two.run, { questions: [{ title: "Go?", options }] })).body.commentId;
  await finish(two.run);
  check("own row waits", brief(await rowOf(cat, two.task.id)), ["agent_question", "action_required", true]);
  await api(cat, "POST", `/comments/${qid}/dismiss`, {});
  const dis = await api(cat, "POST", `/comments/${q2}/dismiss`, {});
  check("dismissed: follow up, read for who dismissed", [dis.status, dis.body.question?.state, brief(await rowOf(cat, two.task.id))], [200, "dismissed", ["question_follow_up", "info", false]]);
  check("not twice, not answered after", [code(await api(cat, "POST", `/comments/${q2}/dismiss`, {})), code(await answer(cat, { note: "x" }, q2))], [[409, "already_dismissed"], [409, "already_dismissed"]]);
  check("no run by it", (await claim()) ?? null, null);

  const three = await turnOn("three");
  const q3 = (await put(three.run, { text: `[@Ann](mention://member/${ann.id}) look`, question: "Old?", options: ["a", "b"], note: "why" })).body.commentId;
  await finish(three.run);
  check("old shape read", (await find(three.task.id, q3)).question.items.map((i: any) => [i.title, i.description, i.allowOther]), [["Old?", "why", true]]);
  const q4 = (await (async () => { await api(cat, "POST", `/tasks/${three.task.id}/comments`, { text: "[@Ada](mention://agent/" + ada + ") again" }); const r = await claim(); await start(r); const x = await put(r, { text: `[@Ann](mention://member/${ann.id}) pick`, questions: [{ title: "P", options }] }); await finish(r); return x; })()).body.commentId;
  check("the mentioned one is asked, once", [brief(await rowOf(ann, three.task.id)), brief(await rowOf(cat, three.task.id))?.[0] === "agent_question"], [["agent_question", "action_required", true], false]);
  await answer(cat, { answers: [{ questionId: "q1", optionIds: ["o1"] }] }, q4);
  const annRow = await rowOf(ann, three.task.id);
  check("answered: the other person's row goes too", annRow ?? null, null);
  check("an open question keeps the row", brief(await rowOf(cat, three.task.id))?.[0] !== undefined, true);
  const r3 = await claim(); if (r3) { await start(r3); await finish(r3); }

  const four = await turnOn("four");
  await put(four.run, { questions: [{ title: "Z", options }] });
  await finish(four.run);
  const q5 = (await find(four.task.id, (await rowOf(cat, four.task.id)).commentId)).id;
  await answer(cat, { note: "ok" }, q5);
  const un = await api(cat, "POST", `/inbox/${four.task.id}/unarchive`, {});
  check("a closed question does not come back", [un.body?.changed, (await rowOf(cat, four.task.id)) ?? null], [0, null]);
  const r4 = await claim(); if (r4) { await start(r4); await finish(r4); }

  const chat = (await api(ann, "POST", "/chats", { agentId: ada })).body.id;
  const say = async (text: string) => { await api(ann, "POST", `/chats/${chat}/messages`, { text }); const r = await claim(); await start(r); return r; };
  const c1 = await say("hi");
  const m1 = (await put(c1, { text: "In a chat", questions: [{ title: "C", options }] })).body.messageId;
  await finish(c1);
  const sent = await api(ann, "POST", `/chats/${chat}/messages/${m1}/answer`, { answers: [{ questionId: "q1", optionIds: ["o2"] }] });
  check("chat answer", [sent.status, sent.body.message?.text], [202, "**C**\n\nRight"]);
  const c2 = await claim(); await start(c2);
  const m2 = (await put(c2, { questions: [{ title: "D", options }] })).body.messageId;
  await finish(c2);
  check("chat dismiss", [(await api(ann, "POST", `/chats/${chat}/messages/${m2}/dismiss`, {})).status, code(await api(ann, "POST", `/chats/${chat}/messages/${m2}/answer`, { note: "x" }))], [200, [409, "already_dismissed"]]);

  const five = await turnOn("five");
  const q6 = (await put(five.run, { questions: [{ title: "G", options }] })).body.commentId;
  await finish(five.run);
  await api(bob, "POST", `/agents/${ada}/archive`, {});
  check("agent gone: no answer, a member dismisses", [code(await answer(cat, { note: "x" }, q6))[0], (await api(ann, "POST", `/comments/${q6}/dismiss`, {})).status], [409, 200]);

  // What the person has set or put off does not hide a question.
  const back = (await api(bob, "POST", `/agents/${ada}/restore`, {})).status;
  check("the agent is back", back < 300, true);
  const six = await turnOn("six");
  await api(cat, "POST", `/tasks/${six.task.id}/comments`, { text: "keep going" });
  await api(cat, "PATCH", "/preferences", { auto_archive_completed: true });
  const q7 = (await put(six.run, { questions: [{ title: "H", options }] })).body.commentId;
  await finish(six.run);
  await until(async () => (await rowOf(cat, six.task.id))?.kind === "agent_question");
  await api(cat, "PATCH", `/tasks/${six.task.id}`, { status: "done" });
  check("a task finished by hand leaves its open question in the inbox", brief(await rowOf(cat, six.task.id))?.[0], "agent_question");
  const race = await Promise.all([answer(cat, { note: "now" }, q7), api(ann, "POST", `/comments/${q7}/dismiss`, {})]);
  check("of an answer and a dismissal at once one counts", race.map((one) => one.status < 300).filter(Boolean).length, 1);

  // A settled question does not stay open: the agent closes it, or asks anew.
  for (let left = await claim(); left !== undefined; left = await claim()) {
    await start(left);
    await finish(left);
  }
  const state = async (task: string, id: string): Promise<unknown> => (await find(task, id)).question.state;
  const close = (run: any, id: string) => w.call(robot(run), "POST", `/workspaces/${ws}/questions/${id}/close`, {});
  const line = (run: any): string[] => (run.prompt as string).split("\n").filter((one) => one.includes("team_ask_close"));
  const words = async (who: Person, task: string, parentId?: string): Promise<any> => {
    await api(who, "POST", `/tasks/${task}/comments`, { text: `[@Ada](mention://agent/${ada}) left it is`, ...(parentId === undefined ? {} : { parentId }) });
    const run = await claim();
    await start(run);
    return run;
  };
  const eight = await turnOn("eight");
  const long = "T".repeat(150);
  const a1 = (await put(eight.run, { questions: [{ title: long, options }] })).body.commentId;
  const a2 = (await put(eight.run, { questions: [{ title: "Beside", options }] })).body.commentId;
  await finish(eight.run);
  const elsewhere = await words(cat, eight.task.id);
  check("a run of another thread is told of no question", line(elsewhere), []);
  await finish(elsewhere);
  const r8 = await words(cat, eight.task.id, a1);
  check("a run answering in the thread is told what is still open there", [line(r8), await state(eight.task.id, a1)], [[`Your question ${a1} "${"T".repeat(120)}": still open; if it is settled by what they wrote, close it with team_ask_close, else leave it.`], "open"]);
  const nine = await turnOn("nine");
  check("closed by its own agent, from a run of its task, and by nobody else", [
    (await close(nine.run, a1)).status,
    (await w.call(cat, "POST", `/workspaces/${ws}/questions/${a1}/close`, {})).status,
    (await close(r8, "c_nothing")).status,
    await state(eight.task.id, a1),
  ], [404, 403, 404, "open"]);
  await finish(nine.run);
  const shut = await close(r8, a1);
  check("closed", [shut.status, shut.body.question?.state, shut.body.question?.closed?.by, "replacedBy" in (shut.body.question?.closed ?? {})], [200, "closed", ada, false]);
  check("not twice, nor answered or dismissed after", [code(await close(r8, a1)), code(await answer(cat, { note: "x" }, a1)), code(await api(cat, "POST", `/comments/${a1}/dismiss`, {}))], Array(3).fill([409, "already_closed"]));
  check("another open question keeps the row", brief(await rowOf(cat, eight.task.id))?.[0], "agent_question");
  await close(r8, a2);
  check("with none left it goes", (await rowOf(cat, eight.task.id))?.kind === "agent_question", false);
  await finish(r8);

  const ten = await turnOn("ten");
  const [b1, b2] = [(await put(ten.run, { questions: [{ title: "One", options }] })).body.commentId, (await put(ten.run, { questions: [{ title: "Two", options }] })).body.commentId];
  await finish(ten.run);
  check("two of one run both stand", [await state(ten.task.id, b1), await state(ten.task.id, b2)], ["open", "open"]);
  const r10 = await words(cat, ten.task.id, b1);
  const b3 = (await put(r10, { questions: [{ title: "Three", options }] })).body.commentId;
  const old = (await find(ten.task.id, b1)).question;
  check("a later run's question takes the older one's place in its thread, and only there", [old.state, old.closed?.replacedBy === b3, await state(ten.task.id, b2), await state(ten.task.id, b3)], ["closed", true, "open", "open"]);
  check("one row, of the newest", [(await inbox(cat)).filter((r) => r.taskId === ten.task.id).length, brief(await rowOf(cat, ten.task.id)), (await rowOf(cat, ten.task.id)).commentId], [1, ["agent_question", "action_required", true], b3]);
  await finish(r10);
  const said = (await answer(cat, { note: "ok" }, b3)).body.comment.id;
  const r11 = await claim();
  await start(r11);
  check("the card's own answer brings no such line", line(r11), []);
  const b4 = (await put(r11, { questions: [{ title: "Four", options }] })).body.commentId;
  await finish(r11);
  await api(cat, "DELETE", `/comments/${said}`);
  const back3 = (await find(ten.task.id, b3)).question;
  check("a deleted answer opens no question a newer one has replaced", [back3.state, back3.closed?.replacedBy === b4, await state(ten.task.id, b4)], ["closed", true, "open"]);

  const talk = (await api(ann, "POST", "/chats", { agentId: ada })).body.id;
  const turn = async (text: string): Promise<any> => { await api(ann, "POST", `/chats/${talk}/messages`, { text }); const r = await claim(); await start(r); return r; };
  const t1 = await turn("hi");
  const k1 = (await put(t1, { questions: [{ title: "K", options }] })).body.messageId;
  await finish(t1);
  const t2 = await turn("left");
  const k2 = (await put(t2, { questions: [{ title: "L", options }] })).body.messageId;
  await finish(t2);
  const t3 = await turn("right");
  const chatStates = async (): Promise<unknown[]> => ((await api(ann, "GET", `/chats/${talk}/messages`)).body.messages as any[]).filter((m) => m.question).map((m) => [m.id === k1 ? 1 : 2, m.question.state]).sort();
  check("in a chat the same", [line(t2).length, line(t3).length, line(t3)[0]?.includes(k2), await chatStates()], [1, 1, true, [[1, "closed"], [2, "open"]]]);
  check("closed there too", [(await close(t3, k2)).status, await chatStates()], [200, [[1, "closed"], [2, "closed"]]]);
  await finish(t3);

  for (let left = await claim(); left !== undefined; left = await claim()) {
    await start(left);
    await finish(left);
  }

  // A guest and the shape of before.
  const dan = w.person("dan-qu");
  await w.call(dan, "POST", `/links/${(await api(ann, "POST", "/links", { role: "guest" })).body.code}/join`, {});
  const seven = await turnOn("seven");
  const q8 = (await put(seven.run, { questions: [{ title: "I", options }] })).body.commentId;
  await finish(seven.run);
  check("a guest neither answers nor dismisses", [typeof q8, (await answer(dan, { note: "x" }, q8)).status >= 400, (await api(dan, "POST", `/comments/${q8}/dismiss`, {})).status >= 400], ["string", true, true]);
  const db = new pg.Pool({ connectionString: w.databaseUrl });
  await db.query("UPDATE comments SET question = $2 WHERE id = $1", [q8, JSON.stringify({ question: "Way?", options: ["Left", "Right"], multiple: false, note: null, agentId: ada, answer: null })]);
  check("a question kept in the old shape is read and answered", [(await find(seven.task.id, q8)).question.items[0].title, (await answer(cat, { answers: [{ questionId: "q1", optionIds: ["o2"] }] }, q8)).status, (await find(seven.task.id, q8)).question.answer.answers[0].optionIds], ["Way?", 201, ["o2"]]);
  await db.end();
  tape.close();
}
