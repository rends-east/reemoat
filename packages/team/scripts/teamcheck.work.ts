import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tmp } from "../../../scripts/tmp.js";
import { Tape, check, until, type World } from "./teamcheck.world.js";

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    // ESRCH: gone.
    return false;
  }
}

export async function work(w: World): Promise<void> {
  const ann = w.person("ann-w");
  const mac = w.machine(ann, "mac");
  const daemon = await w.daemon(mac, { slots: 4 });
  const { w: ws, agent } = await w.desk(ann, mac);
  const give = async (title: string, description = ""): Promise<{ task: string; run: string }> => {
    const made = (await w.call(ann, "POST", `/workspaces/${ws}/tasks`, { title, description, agentId: agent })).body;
    return { task: made.id, run: made.run.id };
  };
  const eventsOf = async (run: string): Promise<any[]> => (await w.call(ann, "GET", `/workspaces/${ws}/runs/${run}/events`)).body.events;

  const first = await give("fix the door", "it squeaks");
  const done = await w.finished(ann, ws, first.run);
  check("a task given to an agent comes back done", [done?.status, done?.error], ["succeeded", null]);
  check("the agent was told the task", ["heard: ", "fix the door", "it squeaks"].map((part) => String(done?.text).includes(part)), [true, true, true]);
  const told = await eventsOf(first.run);
  check("what it did is kept, numbered from one", [told.length > 0, told.every((one, i) => one.seq === i + 1), done?.lastEvent === told.length], [true, true, true]);
  check("the agent is free again", (await until(async () => ((await w.call(ann, "GET", `/workspaces/${ws}/agents`)).body.agents[0].busy === false ? "free" : null))) ?? "busy", "free");

  const crashed = await give("c", "fake:crash");
  const vanished = await give("v", "fake:vanish");
  for (const [name, one] of [["that crashed", crashed], ["that left with code 0 in the middle", vanished]] as const) {
    const ended = await w.finished(ann, ws, one.run);
    check(`an agent ${name} has failed, and says why`, [ended?.status, typeof ended?.error?.code, (ended?.error?.message ?? "").length > 0], ["failed", "string", true]);
    check(`and what it said before is kept, ${name}`, JSON.stringify(await eventsOf(one.run)).includes("partial"), true);
  }

  const running = async (run: string): Promise<boolean> => (await until(async () => (await w.call(ann, "GET", `/workspaces/${ws}/runs/${run}`)).body.status === "running")) !== null;
  const cancel = (run: string): Promise<unknown> => w.call(ann, "POST", `/workspaces/${ws}/runs/${run}/cancel`, {});
  const silent = await give("s", "fake:silent");
  check("a silent agent is running", await running(silent.run), true);
  await cancel(silent.run);
  check("and is cancelled when asked", (await w.finished(ann, ws, silent.run))?.status, "cancelled");

  const pids = join(tmp("team-pids-"), "pids");
  const stubborn = await give("p", `fake:stubborn:${pids}`);
  const born = await until(() => {
    try {
      const read = readFileSync(pids, "utf8").trim().split("\n").map(Number);
      return read.length === 2 ? read : null;
    } catch {
      // Not written yet.
      return null;
    }
  });
  check("a stubborn agent and its child are alive", born?.map(alive), [true, true]);
  await cancel(stubborn.run);
  check("it is cancelled all the same", (await w.finished(ann, ws, stubborn.run, 20_000))?.status, "cancelled");
  await until(() => born?.every((pid) => !alive(pid)));
  check("and neither it nor its child is left", born?.map(alive), [false, false]);

  // The wire goes while an agent talks: it goes on, and everything arrives once.
  const drip = await give("d", "fake:drip:100");
  await until(async () => (await eventsOf(drip.run)).length > 0);
  daemon.wire.cut();
  check("the machine notices the cut", (await until(() => !daemon.link.connected)) !== null, true);
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  daemon.wire.mend();
  const dripped = await w.finished(ann, ws, drip.run);
  const numbers = Array.from({ length: 100 }, (_, i) => String(i + 1)).join(" ");
  check("a run outlives a cut wire", [dripped?.status, String(dripped?.text).trim()], ["succeeded", numbers]);
  check("with no event lost or told twice", (await eventsOf(drip.run)).every((one, i) => one.seq === i + 1), true);

  // The finish itself falls into the gap.
  const late = await give("l", "fake:drip:40");
  await until(async () => (await eventsOf(late.run)).length > 0);
  daemon.wire.cut();
  await until(() => daemon.registry.list().every((one) => one.status !== "running"), 5_000);
  daemon.wire.mend();
  check("a finish reached while cut off is delivered after", (await w.finished(ann, ws, late.run))?.status, "succeeded");

  const steady = await give("r", "fake:drip:100");
  await until(async () => (await eventsOf(steady.run)).length > 0);
  await w.restartTeam();
  check("a run outlives a restart of the server", (await w.finished(ann, ws, steady.run))?.status, "succeeded");

  const burst = await Promise.all(Array.from({ length: 12 }, (_, i) => give(`burst ${i}`)));
  const ends = await Promise.all(burst.map((one) => w.finished(ann, ws, one.run, 30_000)));
  check("twelve at once through four slots all come back", ends.map((one) => one?.status), Array.from({ length: 12 }, () => "succeeded"));
  await daemon.close();
  await handedOver(w);
}

/** What came of a task is written before the task is handed to a person. */
async function handedOver(w: World): Promise<void> {
  const ann = w.person("ann-handed");
  const mac = w.machine(ann, "mac");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [] });
  await tape.wait((message) => message.type === "welcome");
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => {
    const id = `h${++asked}`;
    tape.send({ ...message, id });
    return tape.wait((answer) => answer.id === id);
  };
  const { w: ws, agent } = await w.desk(ann, mac);
  const at = `/workspaces/${ws}`;
  const take = async (body: Record<string, unknown> = {}): Promise<any> => {
    await w.call(ann, "POST", `${at}/tasks`, { title: "t", agentId: agent, ...body });
    const [run] = (await ask({ type: "claim", max: 1 })).runs;
    await ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` });
    return run;
  };
  const as = (run: any, method: string, path: string, body?: unknown): Promise<any> => w.call({ id: "", key: run.token }, method, `${at}${path}`, body);
  const finish = (run: any, text = "done"): Promise<any> => ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome: "succeeded", text, error: null, handover: null });
  const code = (answer: any): unknown => [answer.status, answer.body?.error?.code ?? null];
  const read = async (id: string): Promise<any> => (await w.call(ann, "GET", `${at}/tasks/${id}`)).body;
  const talk = async (id: string): Promise<any[]> => (await w.call(ann, "GET", `${at}/tasks/${id}/comments`)).body.comments;

  const run = await take();
  const id = run.task.id as string;
  const order = [run.prompt.indexOf("team_comment"), run.prompt.lastIndexOf("in_review")];
  check("the agent is told to write the result first", [order[0]! > -1, order[0]! < order[1]!], [true, true]);
  check("the result is written", (await as(run, "POST", `/tasks/${id}/comments`, { text: "The door is mended." })).status, 201);
  check("then it is handed over", [code(await as(run, "PATCH", `/tasks/${id}`, { status: "in_review" })), (await read(id)).status], [[200, null], "in_review"]);
  await finish(run, "The door is mended, I said so there.");
  check("and the end of the run adds no second comment", (await talk(id)).filter((one) => one.author.type === "agent" && one.kind === "comment").map((one) => one.text), ["The door is mended."]);

  const quiet = await take({ title: "q" });
  await finish(quiet, "All is well.");
  check("one that wrote nothing has its last words posted for it", (await talk(quiet.task.id)).map((one) => one.text), ["All is well."]);
}
