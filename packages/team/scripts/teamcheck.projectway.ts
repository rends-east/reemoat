import { Tape, check, until, type Person, type World } from "./teamcheck.world.js";

/** A project made whole in one press, who sees it changed in one, and what an agent is told of it. */
export async function projectway(w: World): Promise<void> {
  const [ann, bob, eve] = ["ann-pw", "bob-pw", "eve-pw"].map((name) => w.person(name)) as [Person, Person, Person];
  const mac = w.machine(ann, "mac");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, automations: true });
  await tape.wait((message) => message.type === "welcome");
  const { w: ws, agent: ada } = await w.desk(ann, mac);
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  for (const one of [bob, eve]) await w.call(one, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  await api(ann, "PATCH", `/agents/${ada}`, { maxRuns: 9 });
  const names = async (who = ann): Promise<string[]> => (await api(who, "GET", "/projects")).body.projects.map((one: any) => one.name).sort();
  const listed = async (id: string, who = ann): Promise<string[]> => ((await api(who, "GET", `/projects/${id}/people`)).body.people ?? []).map((one: any) => one.userId).sort();
  const urls = async (id: string): Promise<string[]> => ((await api(ann, "GET", `/projects/${id}/resources`)).body.resources ?? []).map((one: any) => one.url);

  // Made whole.
  const folder = (await api(ann, "POST", "/project-folders", { name: "Shelf" })).body.id as string;
  const whole = await api(ann, "POST", "/projects", {
    name: "whole", description: "Sells boats.", access: "private", people: [bob.id], folderId: folder,
    repos: [{ url: "https://github.com/acme/shop" }, { url: "git@github.com:acme/api.git", folders: ["src"] }],
  });
  check("a project is made with its code, folder and people in one", [whole.status, whole.body.folderId, (await urls(whole.body.id)).length, await listed(whole.body.id)], [201, folder, 2, [ann.id, bob.id].sort()]);
  check("who is in it sees it and nobody else", [(await names(bob)).includes("whole"), (await names(eve)).includes("whole")], [true, false]);
  const before = await names();
  const wrong = [
    { repos: [{ url: "not a repo" }] },
    { repos: [{ url: "https://github.com/acme/a" }, { url: "git@github.com:Acme/A.git" }] },
    { repos: [{ url: "https://u:secret@github.com/acme/a" }] },
    { folderId: "f_none" },
    { processId: "pr_none" },
    { access: "private", people: ["u_none"] },
  ];
  const answers = [];
  for (const more of wrong) answers.push(await api(ann, "POST", "/projects", { name: "broken", ...more }));
  check("one part refused, nothing is made", [answers.every((one) => one.status >= 400 && one.status < 500), await names()], [true, before]);
  check("and it says which repository", answers[1]?.body?.error?.detail?.at ?? answers[1]?.body?.error?.at, 1);
  check("the password in a refused address is not said back", JSON.stringify(answers[2]).includes("secret"), false);

  // Its icon.
  const family = "👩‍👩‍👧";
  const drawn = await api(ann, "POST", "/projects", { name: "drawn", icon: "⛵" });
  const iconOf = async (who = ann): Promise<unknown> => (await api(who, "GET", "/projects")).body.projects.find((one: any) => one.name === "drawn")?.icon;
  check("a project carries one emoji, else none", [drawn.body.icon, await iconOf(bob), whole.body.icon], ["⛵", "⛵", null]);
  check("any member changes it, and a joined one is one", [(await api(bob, "PATCH", `/projects/${drawn.body.id}`, { icon: family })).status, await iconOf()], [200, family]);
  const odd = [];
  for (const icon of ["⛵⛵", "a", "", "<b>", 7]) odd.push((await api(ann, "PATCH", `/projects/${drawn.body.id}`, { icon })).status);
  check("nothing else is one", [odd, await iconOf()], [[400, 400, 400, 400, 400], family]);
  await api(ann, "PATCH", `/projects/${drawn.body.id}`, { name: "drawn", status: "paused" });
  check("another change leaves it", await iconOf(), family);
  await api(ann, "PATCH", `/projects/${drawn.body.id}`, { icon: null });
  check("and it is taken away", await iconOf(), null);

  // Who sees it, in one press.
  const open = (await api(ann, "POST", "/projects", { name: "open", leadType: "person", leadId: bob.id })).body;
  const shut = await api(ann, "PATCH", `/projects/${open.id}`, { access: "private" });
  check("closed, its lead stays inside", [shut.status, await listed(open.id), (await names(bob)).includes("open")], [200, [ann.id, bob.id].sort(), true]);
  const swap = await api(ann, "PATCH", `/projects/${whole.body.id}`, { access: "private", people: [eve.id], dropPeople: [bob.id] });
  check("one let in and one out in one write", [swap.status, await listed(whole.body.id), (await names(bob)).includes("whole"), (await names(eve)).includes("whole")], [200, [ann.id, eve.id].sort(), false, true]);
  const strange = await api(eve, "PATCH", `/projects/${whole.body.id}`, { people: [bob.id], dropPeople: [ann.id] });
  check("who does not manage it changes nobody", [strange.status, await listed(whole.body.id)], [403, [ann.id, eve.id].sort()]);

  // What an agent is told.
  let asked = 0;
  const claim = async (body: Record<string, unknown>): Promise<string> => {
    await api(ann, "POST", "/tasks", { agentId: ada, ...body });
    const run = (await until(async () => {
      const id = `a${++asked}`;
      tape.send({ type: "claim", max: 20, id });
      const got = (await tape.wait((answer) => answer.id === id)).runs as any[];
      return got.length > 0 ? got[0] : null;
    })) as any;
    for (const message of [{ type: "run_started", session: `s_${run.run}` }, { type: "run_finished", outcome: "succeeded", text: "ok", error: null, handover: null }]) {
      const id = `a${++asked}`;
      tape.send({ ...message, id, run: run.run, attempt: run.attempt });
      await tape.wait((answer) => answer.id === id);
    }
    return run.prompt as string;
  };
  const told = await claim({ title: "Paint the hull", projectId: whole.body.id });
  check("an agent is told the task's project and what it is", [told.includes('"whole"'), told.includes("Sells boats."), told.indexOf("Sells boats.") < told.indexOf("Paint the hull")], [true, true, true]);
  const bare = (await api(ann, "POST", "/projects", { name: "bare" })).body.id as string;
  const less = await claim({ title: "x", projectId: bare });
  check("one with no words says its name alone", [less.includes('"bare"'), /About the project/i.test(less)], [true, false]);
  check("a task in none is told of none", /About the project|of the project/i.test(await claim({ title: "x" })), false);
  await api(ann, "PATCH", `/projects/${bare}`, { description: `START${"a".repeat(9_000)}END` });
  const long = await claim({ title: "x", projectId: bare });
  check("very long words are cut", [long.includes("START"), long.includes("END"), long.length < 13_000], [true, false, true]);
  tape.close();
}
