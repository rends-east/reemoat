import { makeZip, zipEntries } from "../src/zip.js";
import { Tape, check, type Person, type World } from "./teamcheck.world.js";

/** A squad made whole, taken out as a package, brought in as a task, and the one right that task's run has. */
export async function squadmove(w: World): Promise<void> {
  const [ann, bob, cat, dan] = ["ann-sm", "bob-sm", "cat-sm", "dan-sm"].map((name) => w.person(name)) as [Person, Person, Person, Person];
  const mac = w.machine(ann, "mac");
  const theirs = w.machine(bob, "bobs");
  const dial = async (key: string): Promise<Tape> => {
    const tape = await Tape.open(`${w.url}/team/v1/machine/link`, key);
    tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, extensions: true, processes: true, places: true });
    await tape.wait((message) => message.type === "welcome");
    return tape;
  };
  const [tape, other] = [await dial(mac.key), await dial(theirs.key)];
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => {
    const id = `m${++asked}`;
    tape.send({ ...message, id });
    return tape.wait((answer) => answer.id === id);
  };
  const claim = async (): Promise<any[]> => (await ask({ type: "claim", max: 20 })).runs;
  const start = (run: any): Promise<any> => ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` });
  const finish = (run: any): Promise<any> => ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome: "succeeded", text: "", error: null, handover: null });

  const { w: ws, agent: lea } = await w.desk(ann, mac);
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: { status: number; body: any }): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];
  const agent = async (name: string, more: Record<string, unknown> = {}): Promise<string> => (await api(ann, "POST", "/agents", { name, machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, maxRuns: 9, ...more })).body.id;
  for (const who of [bob, cat, dan]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  await api(ann, "PATCH", `/members/${dan.id}`, { role: "guest", projects: [(await api(ann, "POST", "/projects", { name: "shown" })).body.id] });
  const skill = (await api(ann, "POST", "/skills", { name: "Careful review", description: "How we read a change", text: "Read all of it." })).body;
  const skillId = (skill.skill ?? skill).id as string;
  await api(ann, "PATCH", `/agents/${lea}`, { maxRuns: 9, name: "Lea", description: "Leads the releases.", instructions: `Ask [@Max](mention://agent/x) and mail ann.` });
  const [max, shy] = [await agent("Max", { description: "Writes the notes.", instructions: "WORDS-OF-MAX", skills: [skillId], env: { SECRET: "s3cret" } }), await agent("Shy", { description: "HIDDEN-SHY", access: { mode: "private" } })];

  // One write.
  const squads = async (): Promise<number> => (await api(ann, "GET", "/squads")).body.squads.length;
  const make = (who: Person, body: Record<string, unknown>): Promise<any> => api(who, "POST", "/squads", { name: "Crew", leaderId: lea, ...body });
  const made = await make(ann, { emoji: "🚀", instructions: "WORDS-OF-SQUAD", members: [{ type: "agent", id: max, role: "writes" }, { type: "agent", id: shy }, { type: "person", id: bob.id, role: "decides" }] });
  const crew = made.body;
  check("made with its members in one write", [made.status, crew.emoji, crew.members.map((one: any) => [one.type, one.role]), typeof crew.createdAt, crew.updatedAt >= crew.createdAt], [201, "🚀", [["agent", "leader"], ["agent", "writes"], ["agent", ""], ["person", "decides"]], "number", true]);
  const before = await squads();
  check("one bad member and nothing is made", [code(await make(bob, { members: [{ type: "agent", id: max }, { type: "agent", id: shy }] })), code(await make(ann, { members: [{ type: "agent", id: max }, { type: "agent", id: max }] })), code(await make(ann, { members: [{ type: "person", id: dan.id }] }))[0], (await make(ann, { members: Array.from({ length: 51 }, () => ({ type: "agent", id: max })) })).status, await squads()], [[403, "invocation_not_allowed"], [409, "already_member"], 400, 400, before]);
  const joined = await api(ann, "POST", "/agents", { name: "Joe", machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, squadId: crew.id });
  const agents = async (): Promise<number> => (await api(ann, "GET", "/agents")).body.agents.length;
  const had = await agents();
  check("an agent made into a squad is in it; into another's, none is made", [joined.status, (await api(ann, "GET", `/squads/${crew.id}`)).body.members.some((one: any) => one.id === joined.body.id), code(await api(bob, "POST", "/agents", { name: "Jim", machineId: theirs.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, squadId: crew.id })), await agents()], [201, true, [403, "forbidden"], had]);
  const briefs = (await api(ann, "GET", `/squads/${crew.id}/briefs`)).body.briefs;
  const told = (id: string): string => briefs.find((one: any) => one.agentId === id).text;
  check("the leader knows what each is for and its skills, a member does not need to", [told(lea).includes("Writes the notes."), told(lea).includes("Careful review"), told(max).includes("Careful review")], [true, true, false]);

  const heads = (await make(ann, { name: "Turn", members: [{ type: "agent", id: max }, { type: "agent", id: joined.body.id, role: "tests" }] })).body.id;
  const roles = async (leaderId: string): Promise<string[]> => (await api(ann, "PATCH", `/squads/${heads}`, { leaderId })).body.members.map((one: any) => one.role);
  check("the word leader goes with the lead, a role somebody wrote stays", [await roles(max), await roles(joined.body.id), await roles(lea)], [["", "leader", "tests"], ["", "", "tests"], ["leader", "", "tests"]]);
  await api(ann, "DELETE", `/squads/${heads}`);

  // Out.
  const raw = async (who: Person, method: string, path: string, body: string | Uint8Array<ArrayBuffer>, type: string): Promise<{ status: number; headers: Headers; bytes: Buffer; body: any }> => {
    const answer = await fetch(`${w.url}/team/v1${at}${path}`, { method, headers: { authorization: `Bearer ${who.key}`, "content-type": type }, body });
    const bytes = Buffer.from(await answer.arrayBuffer());
    return { status: answer.status, headers: answer.headers, bytes, body: answer.headers.get("content-type")?.includes("json") ? JSON.parse(bytes.toString()) : null };
  };
  const preview = (await api(bob, "GET", `/squads/${crew.id}/export-preview`)).body;
  check("one closed to the asker is told without its name", [preview.members.map((one: any) => [one.type, one.name, one.closed]), JSON.stringify(preview).includes("Shy")], [[["agent", "Lea", false], ["agent", "Max", false], ["agent", "", true], ["person", preview.members[3].name, false], ["agent", "Joe", false]], false]);
  const out = await raw(bob, "POST", `/squads/${crew.id}/export`, "{}", "application/json");
  const files = new Map((zipEntries(out.bytes, 100) ?? []).map((one) => [one.name, one.read(1 << 20).toString()]));
  const all = [...files].flat().join("\n");
  check("the package holds the squad, its agents and skills", [out.status, out.headers.get("content-disposition")?.includes("Crew.squad"), [...files.keys()].toSorted()], [200, true, ["SQUAD.md", "agents/joe.md", "agents/lea.md", "agents/max.md", "skills/careful-review/SKILL.md"]]);
  check("with their words, and roles for people", ["WORDS-OF-MAX", "WORDS-OF-SQUAD", "Read all of it.", "decides", "person: true"].map((one) => all.includes(one)), [true, true, true, true, true]);
  check("and no secret, id, person, machine or link of ours", ["s3cret", "SECRET", max, lea, ws, bob.id, preview.members[3].name, mac.id, "mention://", "HIDDEN-SHY", "Shy"].filter((one) => all.includes(one)), []);
  check("a closed one asked for, the leader left out, a guest and a run are refused", [
    code(await api(bob, "POST", `/squads/${crew.id}/export`, { members: [{ type: "agent", id: lea }, { type: "agent", id: shy }] })), (await api(ann, "POST", `/squads/${crew.id}/export`, { members: [{ type: "agent", id: max }] })).status, (await api(dan, "POST", `/squads/${crew.id}/export`, {})).status, (await api(dan, "GET", `/squads/${crew.id}/export-preview`)).status,
  ], [[403, "forbidden"], 400, 403, 403]);

  // In.
  const tasks = async (): Promise<number> => (await api(ann, "GET", "/tasks")).body.tasks.length;
  const bring = (who: Person, zip: Buffer, agentId = max, note = ""): Promise<any> => raw(who, "POST", `/squads/import?agentId=${agentId}&note=${encodeURIComponent(note)}`, new Uint8Array(zip), "application/zip");
  const none = await tasks();
  const pack = (list: [string, string][]): Buffer => makeZip(list.map(([name, text]) => ({ name, data: Buffer.from(text) })));
  check("what is no package makes no task", [
    (await bring(ann, pack([["notes.txt", "x"]]))).status, (await bring(ann, Buffer.from("not a zip"))).status, (await bring(ann, pack([["SQUAD.md", "x"], ["../../up.md", "x"]]))).status, (await bring(ann, pack([["SQUAD.md", "x"], ["big.md", "x".repeat((1 << 20) + 1)]]))).status,
    code(await api(ann, "POST", "/squads/import", { url: "http://169.254.169.254/x", agentId: max })), (await bring(dan, out.bytes)).status, (await bring(bob, out.bytes, shy)).status, await tasks(),
  ], [400, 400, 400, 413, [422, "bad_source"], 403, 403, none]);
  const brought = await bring(ann, out.bytes, max, "MY-OWN-WORDS");
  const task = (await api(ann, "GET", `/tasks/${brought.body.taskId}`)).body;
  check("a package becomes a task for the agent, with my words", [brought.status, task.title, task.agentId, task.description.includes("MY-OWN-WORDS"), task.files?.length ?? (await api(ann, "GET", `/tasks/${task.id}/files`)).body.files.length], [201, "Import squad: Crew", max, true, 1]);

  // The right.
  const as = (run: any): Person => ({ id: "", key: run.token });
  const born = (run: any, more: Record<string, unknown> = {}): Promise<any> => api(as(run), "POST", "/agents", { name: `New ${++asked}`, machineId: mac.id, harness: "claude", ...more });
  const [run] = (await claim()).filter((one) => one.task?.id === task.id);
  await start(run);
  const one = await born(run, { description: "d", instructions: "i", skillIds: [skillId] });
  check("its run may make an agent, the person's own, on their machine", [run.squadImport, one.status, (await api(ann, "GET", `/agents/${one.body.id}`)).body.machineId], [true, 201, mac.id]);
  const eager = await born(run, { effort: "high" });
  check("an agent brought in keeps its effort; one that does not exist is refused", [(await api(ann, "GET", `/agents/${eager.body.id}`)).body.effort, code(await born(run, { effort: "huge" }))[0]], ["high", 400]);
  check("and nothing more of an agent than the words", await Promise.all([{ env: { A: "b" } }, { args: ["x"] }, { cwd: "/" }, { access: { mode: "private" } }, { maxRuns: 9 }, { squadId: crew.id }, { skills: [skillId] }].map(async (more) => code(await born(run, more)))), Array(7).fill([403, "run_forbidden"]));
  check("not on another's machine, not changing one, not taking a squad out", [(await born(run, { machineId: theirs.id })).status >= 400, code(await api(as(run), "PATCH", `/agents/${max}`, { name: "x" })), code(await api(as(run), "POST", `/squads/${crew.id}/export`, {})), code(await api(as(run), "POST", "/squads/import", { url: "https://github.com/a/b", agentId: max }))], [true, [403, "run_forbidden"], [403, "run_forbidden"], [403, "run_forbidden"]]);
  const plain = (await api(ann, "POST", "/tasks", { title: "job", agentId: max, status: "todo" })).body;
  const [ordinary] = (await claim()).filter((each) => each.task?.id === plain.id);
  await start(ordinary);
  check("an ordinary run has no such right", [ordinary.squadImport ?? null, code(await born(ordinary))], [null, [403, "run_forbidden"]]);
  await finish(ordinary);
  await api(cat, "POST", `/tasks/${task.id}/comments`, { text: "make mine too" });
  check("once somebody else has written on the task it is gone", code(await born(run)), [403, "run_forbidden"]);
  await finish(run);
  check("and so is a finished run's word", (await born(run)).status, 401);

  // Between workspaces.
  const far = (await w.call(ann, "POST", "/workspaces", { name: "far-sm" })).body;
  const farAgent = (await w.call(ann, "POST", `/workspaces/${far.id}/agents`, { name: "Doer", machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] } })).body.id;
  const copy = (who: Person, body: Record<string, unknown> = {}): Promise<any> => w.call(who, "POST", `/workspaces/${far.id}/squads/import`, { squadId: crew.id, workspaceId: ws, agentId: farAgent, ...body });
  check("a copy goes where one may write, from where one may read", [(await copy(ann)).status, (await copy(bob)).status >= 403, (await w.call(cat, "POST", `${at}/squads/import`, { squadId: crew.id, workspaceId: far.id, agentId: max })).status >= 400], [201, true, true]);
  for (const socket of [tape, other]) socket.close();
}
