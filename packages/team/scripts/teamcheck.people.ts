import { tmp } from "../../../scripts/tmp.js";
import { Tape, check, until, type Person, type World } from "./teamcheck.world.js";

export async function people(w: World): Promise<void> {
  const make = (name: string): Person => {
    const who = w.person(name);
    w.db.prepare("INSERT INTO user_emails (user_id, email, email_folded, verified_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(who.id, `${name}@example.com`, `${name}@example.com`, Date.now(), Date.now());
    return who;
  };
  const [ann, bob, cat, dan, eve, gus] = ["ann-p", "bob-p", "cat-p", "dan-p", "eve-p", "gus-p"].map(make) as [Person, Person, Person, Person, Person, Person];
  const code = (answer: { status: number; body: any }): unknown => [answer.status, answer.body?.error?.code ?? null];

  // The workspace's own address and prefix.
  const made = (await w.call(ann, "POST", "/workspaces", { name: "People & Co", slug: " People-Co ", prefix: "PPL" })).body;
  check("the address is trimmed and lowered", [made.slug, made.prefix, made.role], ["people-co", "PPL", "owner"]);
  const ws = made.id as string;
  const at = `/workspaces/${ws}`;
  check("an address already used is refused", code(await w.call(bob, "POST", "/workspaces", { name: "x", slug: "people-co" })), [409, "slug_taken"]);
  for (const slug of ["-a", "a--b", "a_b", "settings", "api", "ru"]) check(`the address ${slug} is refused`, code(await w.call(bob, "POST", "/workspaces", { name: "x", slug })), [400, "bad_slug"]);
  const twins = await Promise.all(Array.from({ length: 5 }, () => w.call(bob, "POST", "/workspaces", { name: "Twin Peaks" })));
  check("the same name five times at once gives five addresses", [twins.every((one) => one.status === 201), new Set(twins.map((one) => one.body.slug)).size], [true, 5]);
  check("the address opens it as the id does", (await w.call(ann, "GET", "/workspaces/people-co")).body.id, ws);
  check("a bad prefix is refused", code(await w.call(ann, "PATCH", at, { prefix: "lower case" })), [400, "bad_prefix"]);
  const task = (await w.call(ann, "POST", `${at}/tasks`, { title: "t" })).body;
  check("a task carries its key", task.key, `PPL-${task.number}`);

  // Invitations.
  const invite = (who: Person, email: string, role?: string, projects?: string[]): ReturnType<World["call"]> => w.call(who, "POST", `${at}/invitations`, { email, ...(role === undefined ? {} : { role }), ...(projects === undefined ? {} : { projects }) });
  check("nobody is invited as an owner", code(await invite(ann, "bob-p@example.com", "owner")), [400, "bad_role"]);
  const both = await Promise.all([invite(ann, "bob-p@example.com", "admin"), invite(ann, "BOB-P@example.com", "admin")]);
  check("two invitations at once to one address leave one", both.map((one) => one.status).sort(), [201, 409]);
  const forBob = both.find((one) => one.status === 201)!.body.id as string;
  check("it is seen by its addressee", (await w.call(bob, "GET", "/invitations")).body.invitations.map((one: any) => [one.id, one.workspace.name, one.role]), [[forBob, "People & Co", "admin"]]);
  check("and is nobody else's", [(await w.call(cat, "GET", `/invitations/${forBob}`)).status, (await w.call(cat, "POST", `/invitations/${forBob}/accept`, {})).status], [403, 403]);
  w.db.prepare("UPDATE user_emails SET verified_at = NULL WHERE user_id = ?").run(bob.id);
  await new Promise((resolve) => setTimeout(resolve, 300));
  check("an address nobody proved does not open it", (await w.call(bob, "POST", `/invitations/${forBob}/accept`, {})).status, 403);
  w.db.prepare("UPDATE user_emails SET verified_at = ? WHERE user_id = ?").run(Date.now(), bob.id);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const accepted = await Promise.all([1, 2].map(() => w.call(bob, "POST", `/invitations/${forBob}/accept`, {})));
  check("accepting twice at once works both times", accepted.map((one) => [one.status, one.body.role]), [[200, "admin"], [200, "admin"]]);
  check("a member is not invited again", code(await invite(ann, "bob-p@example.com")), [409, "already_member"]);
  const forCat = (await invite(bob, "cat-p@example.com")).body;
  check("an empty role means member", forCat.role, "member");
  await w.call(cat, "POST", `/invitations/${forCat.id}/accept`, {});
  const forDan = (await invite(bob, "dan-p@example.com")).body.id;
  check("a member may not invite, an admin may withdraw", [(await invite(cat, "x@example.com")).status, (await w.call(bob, "DELETE", `${at}/invitations/${forDan}`)).status], [403, 204]);
  check("a withdrawn one is gone", (await w.call(dan, "POST", `/invitations/${forDan}/accept`, {})).status, 404);
  const no = (await invite(bob, "dan-p@example.com")).body.id;
  check("declining can be said twice", [(await w.call(dan, "POST", `/invitations/${no}/decline`, {})).status, (await w.call(dan, "POST", `/invitations/${no}/decline`, {})).status], [204, 204]);
  check("and cannot be taken back", code(await w.call(dan, "POST", `/invitations/${no}/accept`, {})), [400, "not_pending"]);

  // A link.
  check("a link makes no owner and no guest", [(await w.call(ann, "POST", `${at}/links`, { role: "owner" })).status, (await w.call(ann, "POST", `${at}/links`, { role: "guest" })).status, (await w.call(cat, "POST", `${at}/links`, { role: "member" })).status], [400, 400, 403]);
  const old = (await w.call(ann, "POST", `${at}/links`, { role: "member" })).body.code as string;
  const link = (await w.call(ann, "POST", `${at}/links`, { role: "member", hours: 24, uses: 1 })).body.code as string;
  check("a new link ends the old", (await w.call(null, "GET", `/links/${old}`)).status, 404);
  const shown = (await w.call(null, "GET", `/links/${link}`)).body;
  check("anybody may see what it opens, and no more", [shown, JSON.stringify(shown).includes(ws)], [{ workspace: { name: "People & Co", slug: "people-co" }, createdBy: { name: "ann-p" }, role: "member" }, false]);
  check("a member spends no use", code(await w.call(cat, "POST", `/links/${link}/join`, {})), [409, "already_member"]);
  const race = await Promise.all([dan, eve].map((who) => w.call(who, "POST", `/links/${link}/join`, {})));
  check("the last use goes to one", race.map((one) => one.status).sort(), [200, 404]);
  const [inside, outside] = race[0]!.status === 200 ? [dan, eve] : [eve, dan];

  // Roles.
  const role = (who: Person, whom: Person, to: string, projects?: string[]): ReturnType<World["call"]> => w.call(who, "PATCH", `${at}/members/${whom.id}`, { role: to, ...(projects === undefined ? {} : { projects }) });
  check("an admin makes no owner and touches none", [(await role(bob, cat, "owner")).status, (await role(bob, ann, "member")).status, (await w.call(bob, "DELETE", `${at}/members/${ann.id}`)).status], [403, 403, 403]);
  check("a member changes nobody", [(await role(cat, inside, "admin")).status, (await w.call(cat, "PATCH", at, { name: "mine" })).status, (await w.call(cat, "DELETE", at, { name: "People & Co" })).status], [403, 403, 403]);
  check("the last owner stays one", [code(await role(ann, ann, "member")), code(await w.call(ann, "POST", `${at}/leave`, {}))], [[400, "last_owner"], [400, "last_owner"]]);
  check("an unknown role is refused", code(await role(ann, cat, "boss")), [400, "bad_role"]);
  await role(ann, bob, "owner");
  const leaving = await Promise.all([ann, bob].map((who) => w.call(who, "POST", `${at}/leave`, {})));
  check("two last owners leaving at once leave one behind", leaving.map((one) => one.status).sort(), [204, 400]);
  const [boss, gone] = leaving[0]!.status === 400 ? [ann, bob] : [bob, ann];
  check("the one who left is a stranger", (await w.call(gone, "GET", at)).status, 404);

  // Projects, private ones, and guests.
  const project = async (who: Person, name: string, access: string): Promise<string> => (await w.call(who, "POST", `${at}/projects`, { name, access })).body.id as string;
  const open = await project(boss, "open", "workspace");
  const shut = await project(cat, "shut", "private");
  const inOpen = (await w.call(boss, "POST", `${at}/tasks`, { title: "in the open", projectId: open })).body;
  const inShut = (await w.call(cat, "POST", `${at}/tasks`, { title: "kept quiet", projectId: shut })).body;
  const sees = async (who: Person): Promise<unknown> => [
    (await w.call(who, "GET", `${at}/projects`)).body.projects.map((one: any) => one.name).sort(),
    (await w.call(who, "GET", `${at}/tasks`)).body.tasks.map((one: any) => one.title).sort(),
    (await w.call(who, "GET", `${at}/tasks/${inShut.id}`)).status,
    (await w.call(who, "PATCH", `${at}/tasks/${inShut.id}`, { title: "found it" })).status,
    (await w.call(who, "GET", `${at}/projects/${shut}/people`)).status,
  ];
  check("a private project is there for its people", await sees(cat), [["open", "shut"], ["in the open", "kept quiet", "t"], 200, 200, 200]);
  await w.call(cat, "PATCH", `${at}/tasks/${inShut.id}`, { title: "kept quiet" });
  check("and does not exist for the owner outside it", await sees(boss), [["open"], ["in the open", "t"], 404, 404, 404]);
  check("nor can a task be slipped into it", (await w.call(boss, "PATCH", `${at}/tasks/${task.id}`, { projectId: shut })).status, 404);
  check("a guest needs projects", code(await invite(boss, "gus-p@example.com", "guest")), [400, "bad_projects"]);
  check("and only ones the inviter sees", code(await invite(boss, "gus-p@example.com", "guest", [shut])), [400, "bad_projects"]);
  const forGus = (await invite(boss, "gus-p@example.com", "guest", [open])).body.id;
  await w.call(gus, "POST", `/invitations/${forGus}/accept`, {});
  check("a guest sees their project and nothing else", await sees(gus), [["open"], ["in the open"], 404, 403, 404]);
  check("may not make or change a task, nor look at settings", [(await w.call(gus, "POST", `${at}/tasks`, { title: "g" })).status, (await w.call(gus, "PATCH", `${at}/tasks/${inOpen.id}`, { title: "g" })).status, Object.keys((await w.call(gus, "GET", at)).body).includes("context"), (await w.call(gus, "GET", `${at}/machines`)).body.machines, (await w.call(gus, "GET", `${at}/invitations`)).body.invitations], [403, 403, false, [], []]);

  // The feed tells nobody of what they may not see, and its numbers still run on.
  const feed = async (who: Person, after = 0): Promise<Tape> => {
    const ticket = (await w.call(who, "POST", `${at}/tickets`, {})).body.ticket as string;
    return Tape.open(`${w.url}/team/v1/workspaces/${ws}/feed?ticket=${ticket}&after=${after}`);
  };
  const tapes = { cat: await feed(cat), boss: await feed(boss), gus: await feed(gus) };
  await w.call(cat, "PATCH", `${at}/tasks/${inShut.id}`, { title: "kept very quiet" });
  await w.call(boss, "PATCH", `${at}/tasks/${inOpen.id}`, { title: "last word" });
  for (const tape of Object.values(tapes)) await tape.wait((one) => one.data?.title === "last word");
  const text = (tape: Tape): string => JSON.stringify(tape.got);
  check("a private project's news reaches its people alone", [text(tapes.cat).includes("kept very quiet"), text(tapes.boss).includes("quiet"), text(tapes.gus).includes("quiet")], [true, false, false]);
  check("a guest hears nothing of tasks outside their projects", [text(tapes.gus).includes('"title":"t"'), text(tapes.gus).includes("example.com")], [false, false]);
  for (const [name, tape] of Object.entries(tapes)) {
    const numbers = tape.got.filter((one) => one.type === "event").map((one) => one.seq);
    check(`${name}'s numbers have no gap`, numbers.every((seq, i) => seq === i + 1), true);
  }
  const from = tapes.gus.got.length;
  await w.call(boss, "PATCH", `${at}/tasks/${inOpen.id}`, { projectId: null });
  await until(() => tapes.gus.got.length > from);
  check("a task taken out of a guest's sight is gone for them", tapes.gus.got.slice(from).filter((one) => one.kind.startsWith("task.")).map((one) => [one.kind, one.data?.id]), [["task.gone", inOpen.id]]);

  // Somebody goes, and their machine, agents and runs go with them.
  const mac = w.machine(cat, "mac");
  const daemon = await w.daemon(mac);
  const agent = (await w.call(cat, "POST", `${at}/agents`, { name: "cat's", machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: tmp("team-cwd-") })).body.id;
  const run = (await w.call(boss, "POST", `${at}/tasks`, { title: "long", description: "fake:silent", agentId: agent })).body.run.id as string;
  const state = async (): Promise<any> => (await w.call(boss, "GET", `${at}/runs/${run}`)).body;
  await until(async () => (await state()).status === "running");
  check("a run says who started it", (await state()).startedBy, boss.id);
  check("removing somebody answers with nothing", (await w.call(boss, "DELETE", `${at}/members/${cat.id}`)).status, 204);
  check("their feed closes at once", (await until(() => tapes.cat.closed)) ?? 0, 4403);
  check("their agent's run is cancelled", (await until(async () => ((await state()).status === "cancelled" ? "cancelled" : null))) ?? (await state()).status, "cancelled");
  check("and its agent stops on the machine", (await until(() => daemon.registry.list().every((one) => one.status !== "running"))) !== null, true);
  check("their agents are put away", [(await w.call(boss, "GET", `${at}/agents`)).body.agents, (await w.call(boss, "GET", `${at}/agents?archived=1`)).body.agents.map((one: any) => [one.name, one.archived])], [[], [["cat's", true]]]);
  check("an archived agent takes no work", (await w.call(boss, "POST", `${at}/tasks`, { title: "x", agentId: agent })).status >= 400, true);
  check("they are a stranger, by every door", [(await w.call(cat, "GET", at)).status, (await w.call(cat, "GET", `${at}/tasks/${inShut.id}`)).status, (await w.call(cat, "GET", `${at}/runs/${run}`)).status], [404, 404, 404]);
  check("what they made keeps their name", (await w.call(boss, "GET", `${at}/projects/private`)).body.projects.map((one: any) => one.name), ["shut"]);
  await w.call(boss, "POST", `${at}/projects/${shut}/join`, {});
  check("the owner may step into a private project nobody is left in", (await w.call(boss, "GET", `${at}/tasks/${inShut.id}`)).body.createdBy, cat.id);
  await daemon.close();

  // The end of a workspace.
  check("its name must be said", code(await w.call(boss, "DELETE", at, { name: "people" })), [400, "name_mismatch"]);
  const last = await feed(boss);
  check("then it goes", (await w.call(boss, "DELETE", at, { name: "People & Co" })).status, 204);
  check("with its feed and everything in it", [(await until(() => last.closed)) ?? 0, (await w.call(boss, "GET", at)).status, (await w.call(boss, "GET", `${at}/tasks/${task.id}`)).status], [4404, 404, 404]);
  check("and its address is free again", (await w.call(outside, "POST", "/workspaces", { name: "x", slug: "people-co" })).status, 201);
}
