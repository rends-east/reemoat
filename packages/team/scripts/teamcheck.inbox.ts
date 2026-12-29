import { Tape, check, until, type Person, type World } from "./teamcheck.world.js";

/** Who is told of what, once, and only of what they see. */
export async function inbox(w: World): Promise<void> {
  const [ann, bob, cat] = ["ann-i", "bob-i", "cat-i"].map((name) => w.person(name)) as [Person, Person, Person];
  const mac = w.machine(ann, "mac");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [] });
  await tape.wait((message) => message.type === "welcome");
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => {
    const id = `k${++asked}`;
    tape.send({ ...message, id });
    return tape.wait((answer) => answer.id === id);
  };
  const { w: ws, agent: ada } = await w.desk(ann, mac);
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const link = (await api(ann, "POST", "/links", { role: "member" })).body.code as string;
  for (const who of [bob, cat]) await w.call(who, "POST", `/links/${link}/join`, {});
  const rows = async (who: Person): Promise<any[]> => (await api(who, "GET", "/inbox")).body.rows;
  const row = async (who: Person, task: string): Promise<any> => (await rows(who)).find((one) => one.taskId === task) ?? null;
  const count = async (who: Person): Promise<number> => (await api(who, "GET", "/inbox/count")).body.unread;
  const make = async (title: string, more: Record<string, unknown> = {}, who = ann): Promise<any> => (await api(who, "POST", "/tasks", { title, ...more })).body;
  const put = (id: string, change: unknown, who = ann): Promise<any> => api(who, "PATCH", `/tasks/${id}`, change);
  const say = async (id: string, text: string, who = ann): Promise<any> => (await api(who, "POST", `/tasks/${id}/comments`, { text })).body.comment;
  const act = (who: Person, id: string, what: string, body: unknown = {}): Promise<any> => api(who, "POST", `/inbox/${id}/${what}`, body);
  const to = (who: Person): string => `[@x](mention://member/${who.id})`;

  // Given, taken, and never told of one's own doing.
  const given = await make("given", { personId: bob.id });
  check("whoever is given a task is told, unread", await row(bob, given.id).then((one) => [one?.kind, one?.unread, one?.title, one?.key]), ["assigned", true, "given", given.key]);
  check("who gave it is not", await row(ann, given.id), null);
  check("somebody else is not", await rows(cat), []);
  await put(given.id, { personId: null });
  check("taken away, they are told, in the same row", [(await rows(bob)).length, (await row(bob, given.id)).kind], [1, "unassigned"]);

  // Comments, mentions, and one notice for one occasion.
  const talk = await make("talk", { personId: bob.id });
  await act(bob, talk.id, "read");
  check("read is read", [(await row(bob, talk.id)).unread, await count(bob)], [false, 1]);
  const spoken = await say(talk.id, "a question about the plan");
  check("a comment tells who follows it, with its words", await row(bob, talk.id).then((one) => [one.kind, one.unread, one.commentId, one.excerpt]), ["new_comment", true, spoken.id, "a question about the plan"]);
  await say(talk.id, `look ${to(cat)}`);
  check("a mention tells whoever is named", (await row(cat, talk.id))?.kind, "mentioned");
  await act(bob, talk.id, "read");
  await say(talk.id, `and ${to(bob)}`);
  check("a mention to a follower is one notice, the mention", (await row(bob, talk.id)).kind, "mentioned");
  const hers1 = await say(talk.id, "over to you");
  await act(bob, talk.id, "read");
  await say(talk.id, "elsewhere", bob);
  check("who made a task that is another's is not told of every word", await row(ann, talk.id), null);
  await api(bob, "POST", `/tasks/${talk.id}/comments`, { text: "my own words", parentId: hers1.id });
  check("nobody is told of what they said", (await row(bob, talk.id)).unread, false);
  check("but is of an answer to them", (await row(ann, talk.id))?.kind, "new_comment");
  await api(ann, "DELETE", `/comments/${spoken.id}`);
  check("a deleted comment's words are nowhere", JSON.stringify([await rows(bob), await rows(ann), await rows(cat)]).includes("a question about the plan"), false);

  // States.
  check("archived is out of the list and the count", [(await act(bob, talk.id, "archive")).body.changed !== undefined, await row(bob, talk.id), (await api(bob, "GET", "/inbox/archived")).body.rows.map((one: any) => one.taskId)], [true, null, [talk.id]]);
  await say(talk.id, "back again");
  check("something new brings it back", (await row(bob, talk.id))?.unread, true);
  const soon = Date.now() + 1_500;
  await act(bob, talk.id, "snooze", { until: soon });
  await say(talk.id, "while asleep");
  check("asleep it gathers silently", [await row(bob, talk.id), (await api(bob, "GET", "/inbox/snoozed")).body.rows.length], [null, 1]);
  check("and comes back in its time", (await until(async () => row(bob, talk.id), 4_000))?.taskId, talk.id);
  await act(bob, talk.id, "snooze", { until: Date.now() + 3_600_000 });
  await say(talk.id, `wake ${to(bob)}`);
  check("named, it wakes at once", (await row(bob, talk.id))?.kind, "mentioned");
  check("the past and the far future are refused", [(await act(bob, talk.id, "snooze", { until: 5 })).status, (await act(bob, talk.id, "snooze", { until: Date.now() + 400 * 86_400_000 })).status], [400, 400]);
  await act(bob, talk.id, "snooze", { until: Date.now() + 3_600_000 });
  await api(bob, "POST", "/inbox/archive-all", {});
  check("archiving all leaves the sleeping", [await rows(bob), (await api(bob, "GET", "/inbox/snoozed")).body.rows.length], [[], 1]);

  // Following by hand.
  const quiet = await make("quiet");
  const follows = async (who: Person, id: string): Promise<unknown> => (await api(who, "GET", `/tasks/${id}/subscribers`)).body.subscribers.find((one: any) => one.userId === who.id)?.reason ?? null;
  check("who made it follows it", [await follows(ann, quiet.id), await follows(bob, quiet.id)], ["creator", null]);
  await api(bob, "POST", `/tasks/${quiet.id}/subscribe`, {});
  await say(quiet.id, "one");
  check("who chose to follow hears", (await row(bob, quiet.id))?.kind, "new_comment");
  await api(bob, "POST", `/tasks/${quiet.id}/unsubscribe`, {});
  await act(bob, quiet.id, "read");
  await say(quiet.id, "two");
  check("who left does not", (await row(bob, quiet.id)).unread, false);
  check("undone, they follow as before", [(await api(bob, "POST", `/tasks/${quiet.id}/unsubscribe/undo`, {})).status, await follows(bob, quiet.id), (await api(bob, "POST", `/tasks/${quiet.id}/unsubscribe/undo`, {})).body?.error?.code], [204, "manual", "nothing_to_undo"]);

  // An agent at work: its answer once, at the end; a failure as one.
  const claim = async (task: string): Promise<any> => (await ask({ type: "claim", max: 20 })).runs.find((run: any) => run.task.id === task);
  const start = (run: any): Promise<any> => ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` });
  const finish = (run: any, outcome: string, text: string, error: unknown = null): Promise<any> => ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome, text, error, handover: null });
  const job = await make("job", { agentId: ada });
  const run = await claim(job.id);
  await start(run);
  const as = { id: "", key: run.token as string };
  await w.call(as, "POST", `${at}/tasks/${job.id}/comments`, { text: "half way" });
  check("an agent's word in the middle tells nobody", await row(ann, job.id), null);
  await w.call(as, "POST", `${at}/tasks/${job.id}/comments`, { text: "all done" });
  await finish(run, "succeeded", "bye");
  check("its last word does, once it is through", await row(ann, job.id).then((one) => [one?.kind, one?.excerpt]), ["new_comment", "all done"]);
  check("and the task is unread for them", (await api(ann, "GET", "/unread")).body.taskIds.includes(job.id), true);
  await api(ann, "POST", `/tasks/${job.id}/read`, {});
  check("until it is read, with its row", [(await api(ann, "GET", "/unread")).body.taskIds.includes(job.id), (await row(ann, job.id)).unread], [false, false]);
  check("an agent has no inbox", (await w.call(as, "GET", `${at}/inbox`)).status >= 401, true);
  const bad = await make("bad", { agentId: ada });
  const broken = await claim(bad.id);
  await start(broken);
  await finish(broken, "failed", "", { code: "agent_error", message: "it broke" });
  check("a failure is told as one", [(await row(ann, bad.id))?.kind, (await row(ann, bad.id))?.runId], ["task_failed", broken.run]);
  await put(bad.id, { status: "done" }, bob);
  check("and is over when the task is", await row(ann, bad.id).then((one) => one?.kind ?? null) !== "task_failed", true);

  // Muting, and what one does oneself.
  await api(bob, "PATCH", "/preferences", { comments: "muted" });
  await api(bob, "POST", `/tasks/${quiet.id}/subscribe`, {});
  await act(bob, quiet.id, "read");
  await say(quiet.id, "three");
  check("muted, comments are silent and mentions are not", [(await row(bob, quiet.id)).unread, await say(quiet.id, to(bob)).then(async () => (await row(bob, quiet.id)).kind)], [false, "mentioned"]);
  check("a preference there is not is refused", (await api(bob, "PATCH", "/preferences", { nonsense: "all" })).status, 400);

  // What puts a row away is each person's own choice.
  const sent = await api(bob, "PATCH", "/preferences", { auto_archive_on_comment: true, auto_archive_completed: false });
  const answered = (await api(bob, "GET", "/preferences")).body;
  check("the switches are kept, the others as they were", [sent.status, answered.auto_archive_on_comment, answered.auto_archive_completed, answered.auto_archive_on_agent_trigger, answered.comments], [200, true, false, true, "muted"]);
  check("and are nobody else's", (await api(ann, "GET", "/preferences")).body.auto_archive_on_comment, false);
  await put(quiet.id, { status: "done" }, bob);
  const finished = (await row(bob, quiet.id)) !== null;
  await say(quiet.id, "mine", bob);
  check("finishing leaves the row now, a comment of one's own takes it", [finished, await row(bob, quiet.id)], [true, null]);
  await say(quiet.id, to(bob));
  check("a new word brings it back", (await row(bob, quiet.id))?.kind, "mentioned");
  await say(quiet.id, "hers", ann);
  check("somebody else's act puts nothing away", (await row(bob, quiet.id)) !== null, true);
  check("a switch that is no switch is refused", (await api(bob, "PATCH", "/preferences", { auto_archive_completed: "all" })).status, 400);

  // The archive narrowed as the page narrows its lists.
  await act(bob, quiet.id, "archive");
  const old = async (query: string): Promise<any> => (await api(bob, "GET", `/inbox/archived?limit=100${query}`)).body.rows?.map((one: any) => one.taskId);
  const every = (await old("")) as string[];
  const holds = async (query: string): Promise<boolean> => (await old(query)).includes(quiet.id);
  const both = async (query: string, name: string): Promise<boolean[]> => [await holds(query), await holds(`${query}&not=${name}`)];
  check("each field finds it, turned round none does", [await both("&kind=mentioned", "kind"), await both(`&actor=${ann.id}`, "actor"), await both("&since=1", "since"), await both("&status=done", "status"), await both("&projectId=none", "projectId"), await both("&working=0", "working"), await both("&due=none", "due")], Array(7).fill([true, false]));
  check("a field with its opposite is the whole", [...(await old("&status=done")), ...(await old("&status=done&not=status"))].sort(), [...every].sort());
  const status = async (query: string): Promise<number> => (await api(bob, "GET", `/inbox/archived?${query}`)).status;
  check("what there is not, and more than a hundred, is refused", [await status("kind=nope"), await status("status=nope"), await status("not=nope"), await status("due=someday"), await status(`labelId=${Array.from({ length: 101 }, (_, n) => `l${n}`).join(",")}`)], [400, 400, 400, 400, 400]);

  // Losing sight, and the feed.
  const room = (await api(ann, "POST", "/projects", { name: "room" })).body.id as string;
  const secret = await make("SECRETTITLE", { projectId: room, personId: bob.id });
  check("while it is open they see it", (await row(bob, secret.id))?.title, "SECRETTITLE");
  const before = await count(bob);
  await api(ann, "PATCH", `/projects/${room}`, { access: "private" });
  check("closed to them it is in no list, count or action", [await row(bob, secret.id), await count(bob), (await act(bob, secret.id, "read")).status], [null, before - 1, 404]);
  await say(secret.id, `${to(bob)} whisper`);
  await api(ann, "POST", `/projects/${room}/people`, { people: [bob.id] });
  check("let back in, the old is there and what was missed is not", await row(bob, secret.id).then((one) => one?.kind), "assigned");
  const feed = async (who: Person): Promise<Tape> => Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await w.call(who, "POST", `${at}/tickets`, {})).body.ticket}`);
  const [hers, his] = [await feed(ann), await feed(bob)];
  const last = await make("last", { personId: bob.id });
  check("his feed says his inbox changed", (await his.wait((message) => message.kind === "inbox.changed" && message.data?.taskId === last.id)) !== null, true);
  await hers.wait((message) => message.data?.id === last.id);
  check("hers, an owner's, never says so of his", hers.got.some((message) => message.kind === "inbox.changed" && message.data?.taskId === last.id), false);
  await api(ann, "DELETE", `/tasks/${last.id}`);
  check("a deleted task takes its rows", await row(bob, last.id), null);
  check("other workspaces are told by number", (await w.call(bob, "GET", "/inbox/summary")).body.workspaces.find((one: any) => one.id === ws)?.unread, await count(bob));
  for (const one of [hers, his, tape]) one.close();
}
