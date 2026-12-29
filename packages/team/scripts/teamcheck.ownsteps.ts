import { Tape, check, until, type Person, type World } from "./teamcheck.world.js";

/** A project's own way of working: its steps changed for it alone, a status's shape and meaning, a repository's branch. */
export async function ownsteps(w: World): Promise<void> {
  const [ann, bob, eve] = ["ann-os", "bob-os", "eve-os"].map((name) => w.person(name)) as [Person, Person, Person];
  const mac = w.machine(ann, "mac");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, settings: true, automations: true, processes: true });
  await tape.wait((message) => message.type === "welcome");
  const { w: ws, agent: ada } = await w.desk(ann, mac);
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: any): unknown => [answer.status, answer.body?.error?.code ?? null];
  for (const one of [bob, eve]) await w.call(one, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const project = async (name: string, more: Record<string, unknown> = {}): Promise<string> => (await api(ann, "POST", "/projects", { name, ...more })).body.id;
  const stepOf = async (id: string, status: string): Promise<any> => (await api(ann, "GET", `/processes/${id}`)).body.steps.find((one: any) => one.status === status);
  const processOf = async (id: string): Promise<string> => (await api(ann, "GET", "/projects")).body.projects.find((one: any) => one.id === id)?.processId;

  // Default, changed for one project.
  const [alone, beside] = [await project("alone", { leadType: "person", leadId: bob.id }), await project("beside")];
  const task = (await api(ann, "POST", "/tasks", { title: "t", projectId: alone, status: "in_review" })).body.id as string;
  const words = { handler: { type: "member", id: ann.id }, instructions: "Look twice." };
  check("a member who does not lead it does not", (await api(eve, "PUT", "/processes/default/steps/in_review", { ...words, copyForProjectId: alone })).status, 403);
  const own = await api(bob, "PUT", "/processes/default/steps/in_review", { ...words, copyForProjectId: alone });
  check("a project's lead changes a step of Default for it alone", [own.status, own.body.name, own.body.projectIds], [201, "Default (alone)", [alone]]);
  check("the project goes by it, the other does not", [await processOf(alone) === own.body.id, await processOf(beside) !== own.body.id], [true, true]);
  check("Default is as it was", [(await stepOf("default", "in_review")).instructions, (await stepOf("default", "in_review")).handler?.type ?? "none"], ["", "none"]);
  check("the new one has all of Default's steps", (await api(ann, "GET", `/processes/${own.body.id}`)).body.steps.map((one: any) => one.status), (await api(ann, "GET", "/processes/default")).body.steps.map((one: any) => one.status));
  check("and no task moved", (await api(ann, "GET", `/tasks/${task}`)).body.status, "in_review");
  check("asked twice it is not copied twice", (await api(bob, "PUT", "/processes/default/steps/in_review", { ...words, copyForProjectId: alone })).status, 409);
  const twins = await Promise.all(["todo", "done"].map((status) => api(ann, "PUT", `/processes/default/steps/${status === "done" ? "in_progress" : status}`, { ...words, copyForProjectId: beside })));
  check("two at once make one", twins.map((one) => one.status).sort(), [201, 409]);
  const named = await project("same");
  await api(ann, "POST", "/processes", { name: "Default (same)", steps: [{ status: "todo" }] });
  const second = await api(ann, "PUT", "/processes/default/steps/in_review", { ...words, copyForProjectId: named });
  check("a taken name does not stop it", [second.status, second.body.name !== "Default (same)"], [201, true]);

  // A status's shape and meaning.
  const shapes = ["dotted", "circle", "half", "quarter", "check", "slash", "cross"];
  const made = [];
  for (const icon of shapes) made.push(await api(ann, "POST", "/statuses", { name: `s ${icon}`, category: "started", icon }));
  check("each shape is taken", made.map((one) => [one.status, one.body.icon]), shapes.map((icon) => [201, icon]));
  const plain = await api(ann, "POST", "/statuses", { name: "plain", category: "started" });
  check("none is drawn by its category", [plain.status, plain.body.icon], [201, null]);
  const odd = [];
  for (const icon of ["star", "", 7, "<svg>"]) odd.push((await api(ann, "PATCH", `/statuses/${plain.body.key}`, { icon })).status);
  const kept = async (): Promise<unknown> => (await api(eve, "GET", "/statuses")).body.statuses.find((one: any) => one.key === plain.body.key)?.icon;
  check("nothing else is one", [odd, await kept()], [[400, 400, 400, 400], null]);
  await api(ann, "PATCH", `/statuses/${plain.body.key}`, { icon: "half" });
  await api(ann, "PATCH", `/statuses/${plain.body.key}`, { description: "Somebody reads it." });
  check("another change leaves it, everybody reads it", await kept(), "half");
  await api(ann, "PATCH", `/statuses/${plain.body.key}`, { icon: null });
  check("and it is taken off", await kept(), null);
  check("the seven keep theirs", code(await api(ann, "PATCH", "/statuses/done", { icon: "cross" })), [403, "forbidden"]);
  const inStep = await api(ann, "POST", "/processes", { name: "Shaped", steps: [{ status: "todo" }, { newStatus: { name: "Reading", category: "started", icon: "quarter", description: "D".repeat(250) }, handler: { type: "agent", id: ada }, instructions: "Read it." }] });
  const reading = (await api(ann, "GET", "/statuses")).body.statuses.find((one: any) => one.name === "Reading");
  check("one made with a process has its shape", [inStep.status, reading?.icon], [201, "quarter"]);

  // What the agent is told of the steps.
  await api(ann, "PATCH", `/agents/${ada}`, { maxRuns: 9 });
  const shaped = await project("shaped");
  await api(ann, "PUT", `/projects/${shaped}/process`, { processId: inStep.body.id });
  const move = (await api(ann, "POST", "/tasks", { title: "m", projectId: shaped })).body.id as string;
  await api(ann, "PATCH", `/tasks/${move}`, { status: reading.key });
  let asked = 0;
  const run = (await until(async () => {
    const id = `o${++asked}`;
    tape.send({ type: "claim", max: 20, id });
    return ((await tape.wait((answer) => answer.id === id)).runs as any[])[0] ?? null;
  })) as any;
  check("an agent is told what a status means, not at any length", [run.prompt.includes("D".repeat(150)), run.prompt.includes("D".repeat(201))], [true, false]);

  // A repository's branch, when the project is made.
  const code2 = await api(ann, "POST", "/projects", { name: "code", repos: [{ url: "https://github.com/acme/shop", ref: "release/2.x" }, { url: "https://github.com/acme/api" }] });
  const refs = (await api(ann, "GET", `/projects/${code2.body.id}/resources`)).body.resources.map((one: any) => one.ref ?? null);
  check("a branch is kept with its repository", [code2.status, refs], [201, ["release/2.x", null]]);
  const bad = [];
  for (const ref of ["-x", "a..b", "a b", "x".repeat(400), 7]) bad.push(await api(ann, "POST", "/projects", { name: "badref", repos: [{ url: "https://github.com/acme/a" }, { url: "https://github.com/acme/b", ref }] }));
  check("a wrong one is refused with which, and nothing is made", [bad.map((one) => one.status), bad.map((one) => one.body?.error?.detail?.at ?? one.body?.error?.at), (await api(ann, "GET", "/projects")).body.projects.some((one: any) => one.name === "badref")], [Array(5).fill(400), Array(5).fill(1), false]);
  tape.close();
}
