import pg from "pg";
import { Tape, check, sleep, until, type Person, type World } from "./teamcheck.world.js";

/** What a person says of themselves: theirs alone to read, in the brief of what they start, gone with the account. */
export async function about(w: World): Promise<void> {
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  const [ann, bob, gus] = ["ann-ab", "bob-ab", "gus-ab"].map((name) => w.person(name)) as [Person, Person, Person];
  const mac = w.machine(ann, "mac-ab");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true });
  await tape.wait((message) => message.type === "welcome");
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "about" })).body.id as string;
  const at = `/workspaces/${ws}`;
  await w.call(bob, "POST", `/links/${(await w.call(ann, "POST", `${at}/links`, { role: "member" })).body.code}/join`, {});
  const shown = (await w.call(ann, "POST", `${at}/projects`, { name: "shown" })).body.id as string;
  await w.call(gus, "POST", `/links/${(await w.call(ann, "POST", `${at}/links`, { role: "member" })).body.code}/join`, {});
  await w.call(ann, "PATCH", `${at}/members/${gus.id}`, { role: "guest", projects: [shown] });
  const agent = (await w.call(ann, "POST", `${at}/agents`, { name: "Ada", machineId: mac.id, harness: "claude", cwd: "/tmp/x", access: { mode: "public_to", targets: [{ type: "workspace" }] } })).body.id as string;
  const own = async (who: Person): Promise<unknown> => (await w.call(who, "GET", "/me/about")).body.about;
  const say = (who: Person, text: unknown): Promise<{ status: number; body: any }> => w.call(who, "PUT", "/me/about", { about: text });
  let claims = 0;
  // Asked until the last one's end has been taken in.
  const claim = async (): Promise<any> => {
    const run = await until(async () => {
      const id = `ab${++claims}`;
      tape.send({ type: "claim", id, max: 1 });
      return (await tape.wait((message) => message.id === id)).runs[0] ?? (await sleep(50));
    });
    return run;
  };
  const end = async (run: any): Promise<void> => {
    for (const [id, message] of [[`${run.run}s`, { type: "run_started", session: `s_${run.run}` }], [`${run.run}f`, { type: "run_finished", outcome: "succeeded", text: "done", error: null, handover: null }]] as const) {
      tape.send({ id, run: run.run, attempt: run.attempt, ...message });
      await tape.wait((answer) => answer.id === id);
    }
  };
  const HEAD = "What the person who started this says about themselves";

  check("nothing said at first", await own(ann), "");
  check("kept as written", [(await say(ann, "I write Go.\nShort answers.")).status, await own(ann)], [200, "I write Go.\nShort answers."]);
  check("each reads their own only", await own(bob), "");
  check("a guest too", [(await say(gus, "A visitor.")).status, await own(gus)], [200, "A visitor."]);
  check("too long or not a string is refused", [(await say(ann, "x".repeat(2_001))).status, (await say(ann, 7)).status, (await say(ann, "y".repeat(2_000))).status], [400, 400, 200]);
  await say(ann, "I write Go.\n# Not a heading of the brief");

  await w.call(ann, "POST", `${at}/tasks`, { title: "first", agentId: agent });
  const first = await claim();
  check("in the brief of a run they start, quoted", [first.prompt.includes(HEAD), first.prompt.includes("> I write Go.\n> # Not a heading of the brief")], [true, true]);
  check("its token does not open it", (await fetch(`${w.url}/team/v1/me/about`, { headers: { authorization: `Bearer ${first.token}` } })).status >= 400, true);
  await end(first);

  await w.call(bob, "POST", `${at}/tasks`, { title: "second", agentId: agent });
  const second = await claim();
  check("another's run says nothing of them", [second.prompt.includes(HEAD), second.prompt.includes("I write Go.")], [false, false]);
  await end(second);

  const chat = (await w.call(ann, "POST", `${at}/chats`, { agentId: agent })).body.id as string;
  await w.call(ann, "POST", `${at}/chats/${chat}/messages`, { text: "hello" });
  const turn = await claim();
  check("in a chat turn too", [turn.prompt.includes(HEAD), turn.prompt.includes("hello")], [true, true]);
  await end(turn);

  const CONTEXT = "About this workspace, for every agent in it:";
  check("a workspace with no context says none", turn.prompt.includes(CONTEXT), false);
  await w.call(ann, "PATCH", at, { context: "We ship on Fridays.\n" });
  await w.call(bob, "POST", `${at}/tasks`, { title: "third", agentId: agent });
  const third = await claim();
  check("the workspace's context is in the brief of a task", [third.prompt.startsWith(`${CONTEXT}\nWe ship on Fridays.\n\n`), third.prompt.includes("third")], [true, true]);
  await end(third);
  await w.call(ann, "POST", `${at}/chats/${chat}/messages`, { text: "again" });
  const later = await claim();
  check("and of a chat turn", [later.prompt.includes("We ship on Fridays."), later.prompt.includes("again")], [true, true]);
  await end(later);

  await say(ann, "   ");
  check("cleared", [await own(ann), (await db.query("SELECT count(*)::int AS n FROM person_about WHERE user_id = $1", [ann.id])).rows[0].n], ["", 0]);

  check("gus's account is deleted", (await fetch(`${w.url}/v1/me/delete`, { method: "POST", headers: { authorization: `Bearer ${gus.key}`, "content-type": "application/json" }, body: "{}" })).status < 300, true);
  check("what they said went with it", (await db.query("SELECT count(*)::int AS n FROM person_about WHERE user_id = $1", [gus.id])).rows[0].n, 0);
  tape.close();
  await db.end();
}
