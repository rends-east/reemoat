import { Tape, check, until, type Person, type World } from "./teamcheck.world.js";

/** Pages of a workspace: nobody's words are lost to a stale save, a private one shows by no way, and agents answer in the discussions. */
export async function docs(w: World): Promise<void> {
  const [ann, bob, cat] = ["ann-d", "bob-d", "cat-d"].map((name) => w.person(name)) as [Person, Person, Person];
  const mac = w.machine(ann, "mac");
  const dial = async (more: Record<string, unknown> = { chats: true, docs: true }): Promise<Tape> => {
    const line = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
    line.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], ...more });
    await line.wait((message) => message.type === "welcome");
    return line;
  };
  let tape = await dial();
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => {
    const id = `d${++asked}`;
    tape.send({ ...message, id });
    return tape.wait((answer) => answer.id === id);
  };
  const claim = async (): Promise<any[]> => (await ask({ type: "claim", max: 20 })).runs;
  const start = (run: any, session = `s_${run.run}`): Promise<any> => ask({ type: "run_started", run: run.run, attempt: run.attempt, session });
  const finish = (run: any, outcome: string, text: string, code: string | null = null): Promise<any> =>
    ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome, text, error: code === null ? null : { code, message: "no luck" }, handover: null });
  const { w: ws, agent: ada } = await w.desk(ann, mac);
  const at = `/workspaces/${ws}`;
  const api = (who: Person | { id: string; key: string }, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: { status: number; body: any }): unknown => [answer.status, answer.body?.error?.code ?? null];
  for (const who of [bob, cat]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const ben = (await api(ann, "POST", "/agents", { name: "Ben", machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp/x" })).body.id as string;
  const call = (id: string, name = "a"): string => `[@${name}](mention://agent/${id})`;
  const make = async (who: Person, body: Record<string, unknown>): Promise<any> => (await api(who, "POST", "/docs", body)).body;
  const read = async (who: Person, id: string): Promise<any> => (await api(who, "GET", `/docs/${id}`)).body;
  const ids = (list: any[]): string[] => (list ?? []).map((one) => one.id);
  const follow = async (who: Person): Promise<Tape> => Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await w.call(who, "POST", `${at}/tickets`, {})).body.ticket}`);

  // Saving.
  const made = await api(bob, "POST", "/docs", { title: " Plan ", content: "one\ntwo\n" });
  const plan = made.body;
  check("a page is made open to the workspace", [made.status, plan.title, plan.content, plan.revision, plan.visibility, plan.createdBy, "ownerId" in plan && plan.ownerId !== null], [201, "Plan", "one\ntwo\n", 1, "workspace", { type: "person", id: bob.id }, false]);
  check("everybody but guests sees it", [(await read(ann, plan.id)).content, ids((await api(cat, "GET", "/docs")).body.docs)], ["one\ntwo\n", [plan.id]]);
  check("the list carries no text", JSON.stringify((await api(cat, "GET", "/docs")).body).includes("two"), false);
  const saved = await api(ann, "PATCH", `/docs/${plan.id}`, { baseRevision: 1, content: "one\nTWO\n" });
  check("a save makes the next revision", [saved.status, saved.body.revision, saved.body.updatedBy.id], [200, 2, ann.id]);
  const stale = await api(bob, "PATCH", `/docs/${plan.id}`, { baseRevision: 1, content: "mine" });
  check("one from an older text is refused, with the text as it is", [code(stale), stale.body.error.detail?.current?.revision, stale.body.error.detail?.current?.content], [[409, "revision_conflict"], 2, "one\nTWO\n"]);
  check("nothing of it was written", [(await read(ann, plan.id)).content, (await read(ann, plan.id)).revision], ["one\nTWO\n", 2]);
  check("one that says no revision is refused", (await api(bob, "PATCH", `/docs/${plan.id}`, { content: "x" })).status, 400);
  const same = await api(bob, "PATCH", `/docs/${plan.id}`, { baseRevision: 2, content: "one\nTWO\n" });
  check("the same text again changes nothing", [same.status, same.body.revision], [200, 2]);
  const race = await Promise.all([ann, bob, cat].map((who, i) => api(who, "PATCH", `/docs/${plan.id}`, { baseRevision: 2, content: `race ${i}` })));
  const won = race.findIndex((one) => one.status === 200);
  check("of three at once one is kept and the rest are told", [race.map((one) => one.status).toSorted(), (await read(ann, plan.id)).content], [[200, 409, 409], `race ${won}`]);
  check("too long is refused", code(await api(ann, "PATCH", `/docs/${plan.id}`, { baseRevision: 3, content: "x".repeat(262_145) })), [413, "field_too_long"]);
  check("just long enough is not", (await api(ann, "PATCH", `/docs/${plan.id}`, { baseRevision: 3, content: "я".repeat(262_144) })).status, 200);
  await api(bob, "PATCH", `/docs/${plan.id}`, { baseRevision: 4, title: "Plan B" });

  // Small changes.
  const note = await make(ann, { title: "Edits", content: "red green blue green" });
  const edit = (edits: unknown[], who: any = ann): Promise<any> => api(who, "POST", `/docs/${note.id}/edits`, { edits });
  const several = await edit([{ old: "red", new: "RED" }, { old: "RED green", new: "pink" }]);
  check("small changes are made in turn, each on the last", [several.status, several.body.content], [200, "pink blue green"]);
  const none = await edit([{ old: "pink", new: "x" }, { old: "absent", new: "y" }]);
  check("one that fails fails all", [code(none), none.body.error.detail?.failure?.reason, none.body.error.detail?.failure?.index, (await read(ann, note.id)).content], [[409, "doc_edit_failed"], "not_found", 1, "pink blue green"]);
  check("a place that is not one place is asked again", (await edit([{ old: "e", new: "E" }])).body.error.detail?.failure?.reason, "ambiguous");
  check("unless all are meant", (await edit([{ old: "green", new: "$& $1 green", all: true }])).body.content, "pink blue $& $1 green");

  // History.
  const versions = async (id: string): Promise<any[]> => (await api(ann, "GET", `/docs/${id}/versions`)).body.versions;
  const listed = await versions(plan.id);
  check("saves close together are one version, with all who had a hand", [listed.length, listed[0].action, listed[0].contributors.some((one: any) => one.id === bob.id), "content" in listed[0]], [2, "edit", true, false]);
  await api(ann, "PATCH", `/docs/${plan.id}`, { baseRevision: 5, content: "said", message: "with a word" });
  check("one with a message stands by itself", (await versions(plan.id)).slice(0, 1).map((one) => [one.message, one.action]), [["with a word", "edit"]]);
  const back = await api(cat, "PATCH", `/docs/${plan.id}`, { baseRevision: 6, restore: 1 });
  check("an old one comes back as a new one", [back.body.content, back.body.revision, (await versions(plan.id))[0].action, (await versions(plan.id))[0].from], ["one\ntwo\n", 7, "restore", 1]);
  check("one that never was does not", code(await api(cat, "PATCH", `/docs/${plan.id}`, { baseRevision: 7, restore: 99 })), [400, "no_such_version"]);

  // Folders.
  const folder = async (who: Person, body: Record<string, unknown>): Promise<any> => (await api(who, "POST", "/doc-folders", body)).body;
  const top = await folder(bob, { name: "Top" });
  const under = await folder(bob, { name: "Under", parentId: top.id });
  check("a folder is not put inside itself", code(await api(bob, "POST", `/doc-folders/${top.id}/move`, { parentId: under.id })), [400, "folder_cycle"]);
  const [left, right] = [await folder(bob, { name: "L" }), await folder(bob, { name: "R" })];
  const crossed = await Promise.all([api(bob, "POST", `/doc-folders/${left.id}/move`, { parentId: right.id }), api(ann, "POST", `/doc-folders/${right.id}/move`, { parentId: left.id })]);
  check("nor two in each other at once", crossed.map((one) => one.status).toSorted(), [200, 400]);
  await api(bob, "POST", `/docs/${note.id}/move`, { folderId: under.id });
  check("one with something in it is not deleted", [code(await api(w.signedIn(bob), "DELETE", `/doc-folders/${under.id}`)), (await read(bob, note.id)).folderId, (await read(bob, note.id)).revision], [[409, "folder_not_empty"], under.id, 3]);
  check("a folder that is not there takes nothing", code(await api(bob, "POST", "/docs", { title: "x", folderId: "fld_none" })), [400, "folder_not_found"]);

  // Private.
  const feedBob = await follow(bob);
  const feedAnn = await follow(ann);
  const secret = await make(bob, { title: "HIDDENTITLE", content: "HIDDENTEXT", visibility: "private" });
  const hidden = await folder(bob, { name: "HIDDENFOLDER", visibility: "private" });
  check("a private one is its owner's", [secret.visibility, secret.ownerId, (await read(bob, secret.id)).content], ["private", bob.id, "HIDDENTEXT"]);
  const tries = [
    await api(ann, "GET", `/docs/${secret.id}`), await api(ann, "PATCH", `/docs/${secret.id}`, { baseRevision: 1, content: "x" }), await api(ann, "DELETE", `/docs/${secret.id}`),
    await api(ann, "GET", `/docs/${secret.id}/versions`), await api(ann, "GET", `/docs/${secret.id}/comments`), await api(ann, "GET", `/docs/${secret.id}/runs`),
    await api(ann, "POST", `/docs/${secret.id}/comments`, { text: "x" }), await api(ann, "POST", `/docs/${secret.id}/move`, { folderId: null, visibility: "workspace" }), await api(ann, "POST", `/docs/${secret.id}/edits`, { edits: [{ old: "a", new: "b" }] }),
    await api(ann, "PATCH", `/doc-folders/${hidden.id}`, { name: "x" }), await api(ann, "DELETE", `/doc-folders/${hidden.id}`),
  ];
  check("to the workspace's owner too it is not there, whatever is asked", [...new Set(tries.map((one) => one.status))], [404]);
  const inside = await api(ann, "POST", "/docs", { title: "x", folderId: hidden.id });
  check("nor its folder", code(inside), [400, "folder_not_found"]);
  const lists = [await api(ann, "GET", "/docs"), await api(ann, "GET", "/docs?scope=private"), await api(ann, "GET", "/docs/search?q=HIDDEN"), await api(ann, "GET", "/docs/search?q=HIDDENTEXT&scope=all")];
  check("no list and no search tells of it", lists.map((one) => JSON.stringify(one.body).includes("HIDDEN")), [false, false, false, false]);
  check("its owner finds it, by name and by text", [ids((await api(bob, "GET", "/docs/search?q=hiddentitle")).body.docs), (await api(bob, "GET", "/docs/search?q=HIDDENTEXT")).body.docs?.[0]?.where], [[secret.id], "content"]);
  check("signs in a search are letters", (await api(bob, "GET", `/docs/search?q=${encodeURIComponent("%_")}`)).body.docs, []);
  check("only who may takes a shared one for themselves", [(await read(cat, plan.id)).may.take, (await api(cat, "POST", `/docs/${plan.id}/move`, { folderId: null, visibility: "private" })).status, (await read(ann, plan.id)).may.take], [false, 403, true]);
  const shown = await make(bob, { title: "Soon", content: "soon", visibility: "private" });
  check("its owner opens one to all", [(await api(bob, "POST", `/docs/${shown.id}/move`, { folderId: null, visibility: "workspace" })).status, (await read(cat, shown.id)).content], [200, "soon"]);
  check("a move into another's sight must say so", code(await api(bob, "POST", `/docs/${secret.id}/move`, { folderId: top.id })), [400, "visibility_change_required"]);

  // An agent asked in a discussion.
  const say = (who: any, id: string, body: Record<string, unknown>): Promise<any> => api(who, "POST", `/docs/${id}/comments`, body);
  const talk = async (who: Person, id: string): Promise<any[]> => (await api(who, "GET", `/docs/${id}/comments`)).body.comments;
  const first = await say(cat, plan.id, { text: `look ${call(ada)}`, quote: "two" });
  check("a remark on a phrase is kept", [first.status, first.body.comment.quote, first.body.comment.parentId], [201, "two", null]);
  await say(cat, plan.id, { text: `and this ${call(ada)}`, parentId: first.body.comment.id });
  const [turn, ...more] = await claim();
  check("the agent is started once, with both", [turn?.task, turn?.doc?.id, more.length, turn?.prompt.includes("look"), turn?.prompt.includes("and this"), turn?.prompt.includes("two")], [null, plan.id, 0, true, true, true]);
  await start(turn);
  const as = { id: "", key: turn.token as string };
  check("it reads the page and the talk", [(await api(as, "GET", `/docs/${plan.id}`)).body.content, (await api(as, "GET", `/docs/${plan.id}/comments`)).status], ["one\ntwo\n", 200]);
  const changed = await api(as, "POST", `/docs/${plan.id}/edits`, { edits: [{ old: "two", new: "three" }] });
  check("and changes it in its own name", [changed.status, changed.body.updatedBy], [200, { type: "agent", id: ada }]);
  check("the version says from which run", (await versions(plan.id))[0].runId, turn.run);
  check("it may not delete, open or close, nor begin a talk", [(await api(as, "DELETE", `/docs/${plan.id}`)).status, (await api(as, "POST", `/docs/${plan.id}/move`, { folderId: null, visibility: "private" })).status, (await say(as, plan.id, { text: "new" })).status, (await api(as, "POST", `/docs/${plan.id}/comments/${first.body.comment.id}/resolve`)).status], [403, 403, 403, 403]);
  check("a private one is not there for it", [(await api(as, "GET", `/docs/${secret.id}`)).status, JSON.stringify((await api(as, "GET", "/docs?scope=all")).body).includes("HIDDEN"), JSON.stringify((await api(as, "GET", "/docs/search?q=HIDDEN&scope=all")).body).includes("HIDDEN")], [404, false, false]);
  await finish(turn, "succeeded", "changed as asked ghp_a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6");
  const answers = (await talk(cat, plan.id)).filter((one) => one.by.type === "agent");
  check("its answer is in the same talk, once, its keys masked", [answers.length, answers[0]?.parentId, answers[0]?.text.startsWith("changed as asked"), answers[0]?.text.includes("a1b2c3d4e5f6")], [1, first.body.comment.id, true, false]);
  await finish(turn, "succeeded", "changed as asked");
  check("told twice, said once", (await talk(cat, plan.id)).filter((one) => one.by.type === "agent").length, 1);
  await say(cat, plan.id, { text: "thanks, once more", parentId: first.body.comment.id, replyTo: answers[0]?.id });
  const [next] = await claim();
  check("a reply to it starts it again, in the same session", [next?.doc?.id, next?.resume], [plan.id, `s_${turn.run}`]);
  await start(next);
  const reply = await say({ id: "", key: next.token }, plan.id, { text: `ask ${call(ben, "Ben")}`, parentId: first.body.comment.id });
  check("an agent brings in another by name", [reply.status, (await claim()).map((one) => one.agent.id)], [201, [ben]]);
  await finish(next, "succeeded", "said already");
  check("having spoken itself, it is not spoken for", (await talk(cat, plan.id)).some((one) => one.text === "said already"), false);
  await api(ann, "PATCH", `/docs/${plan.id}`, { baseRevision: 8, content: `hey ${call(ada)}` });
  check("a name in the page's text starts nobody", (await claim()).length, 0);

  // Private and an agent; a page that goes while it is worked on.
  await say(bob, secret.id, { text: `help ${call(ada)}` });
  check("on another's machine a private page starts nobody", await claim(), []);
  const mine = await make(ann, { title: "Mine", content: "my own", visibility: "private" });
  await say(ann, mine.id, { text: `help ${call(ada)}` });
  const [own] = await claim();
  check("on one's own machine it does", own?.doc?.id, mine.id);
  await start(own);
  check("and then reads it", (await api({ id: "", key: own.token }, "GET", `/docs/${mine.id}`)).body.content, "my own");
  check("nobody else sees that run", [(await api(bob, "GET", `/runs/${own.run}`)).status, (await api(ann, "GET", `/runs/${own.run}`)).status], [404, 200]);
  check("a key deletes no page; its person, signed in, does, while it is worked on", [code(await api(ann, "DELETE", `/docs/${mine.id}`)), (await api(w.signedIn(ann), "DELETE", `/docs/${mine.id}`)).status], [[403, "session_required"], 204]);
  check("the machine is told", (await tape.wait((message) => message.type === "cancel" && message.run === own.run)) !== null, true);
  check("its token is worth nothing after, its last word is answered, a second time is not there", [(await api({ id: "", key: own.token }, "GET", "/docs")).status, typeof (await finish(own, "succeeded", "late"))?.type, (await api(w.signedIn(ann), "DELETE", `/docs/${mine.id}`)).status], [401, "string", 404]);

  // Taken private while another's run is on it.
  const taken = await make(ann, { title: "Taken", content: "t" });
  await say(cat, taken.id, { text: `go ${call(ada)}` });
  const [going] = await claim();
  await start(going);
  check("taken for oneself, another's run on it ends", [(await api(ann, "POST", `/docs/${taken.id}/move`, { folderId: null, visibility: "private" })).status, (await tape.wait((message) => message.type === "cancel" && message.run === going.run)) !== null, (await api(cat, "GET", `/docs/${taken.id}`)).status], [200, true, 404]);
  await finish(going, "cancelled", "");

  // Failure, and an old machine.
  const shaky = await make(ann, { title: "Shaky", content: "s" });
  await say(cat, shaky.id, { text: `go ${call(ada)}` });
  const [weak] = await claim();
  await start(weak);
  await finish(weak, "failed", "", "agent_error");
  const failed = (await api(cat, "GET", `/docs/${shaky.id}/runs`)).body.runs;
  check("a failure is seen on the page, and no remark is made of it", [failed?.[0]?.status, (await talk(cat, shaky.id)).length], ["failed", 1]);
  tape.close();
  await until(() => tape.closed);
  tape = await dial({ chats: true });
  await say(cat, shaky.id, { text: `again ${call(ada)}` });
  check("a machine that knows no pages is never sent one, and it is said", [await claim(), (await api(cat, "GET", `/docs/${shaky.id}/runs`)).body.runs?.[0]?.error?.code], [[], "machine_outdated"]);

  // Being told.
  const boxOf = async (who: Person): Promise<any[]> => (await api(who, "GET", "/inbox")).body.rows;
  await say(ann, shaky.id, { text: `see [@bob](mention://member/${bob.id})` });
  const told = await until(async () => (await boxOf(bob)).find((row) => row.docId === shaky.id));
  check("one mentioned is told, with the page and not a task", [told?.kind, told?.taskId ?? null, told?.title], ["doc_mentioned", null, "Shaky"]);

  // A guest, and one who leaves.
  const open = (await api(ann, "POST", "/projects", { name: "open" })).body.id;
  await api(ann, "PATCH", `/members/${cat.id}`, { role: "guest", projects: [open] });
  const shut = await Promise.all([api(cat, "GET", "/docs"), api(cat, "GET", `/docs/${plan.id}`), api(cat, "POST", "/docs", { title: "x" }), api(cat, "GET", "/docs/search?q=plan"), api(cat, "GET", "/docs/doc_none")]);
  check("a guest has no pages, and cannot tell which there are", shut.map((one) => code(one)), Array(5).fill([403, "forbidden"]));
  await api(ann, "DELETE", `/members/${bob.id}`);
  await w.call(bob, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  check("one who leaves takes their private pages along, the shared stay", [(await api(bob, "GET", `/docs/${secret.id}`)).status, (await read(bob, plan.id)).id], [404, plan.id]);

  // What the feeds told.
  const last = (await api(ann, "POST", "/tasks", { title: "last-d" })).body.id as string;
  await feedAnn.wait((message) => message.data?.id === last);
  const hers = JSON.stringify(feedAnn.got);
  check("her feed tells of shared pages, and of another's private ones not a word", [hers.includes(plan.id), hers.includes(secret.id), hers.includes(hidden.id), hers.includes("HIDDEN")], [true, false, false, false]);
  check("no page's words are in any feed", [JSON.stringify(feedBob.got).includes("HIDDENTEXT"), hers.includes("three")], [false, false]);
  check("his tells him of his own", JSON.stringify(feedBob.got).includes(secret.id), true);
  for (const socket of [feedAnn, feedBob, tape]) socket.close();
}
