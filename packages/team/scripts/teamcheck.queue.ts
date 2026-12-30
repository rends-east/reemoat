import { LOST_AFTER_MS, Tape, check, sleep, until, type Machine, type Person, type World } from "./teamcheck.world.js";

const hello = (holding: { run: string; attempt: number }[] = []): unknown => ({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding });

/** A machine spoken by hand, so what the real one would never send can be sent. */
async function link(w: World, machine: Machine, holding?: { run: string; attempt: number }[]): Promise<Tape> {
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, machine.key);
  tape.send(hello(holding));
  await tape.wait((message) => message.type === "welcome");
  return tape;
}

let asked = 0;
async function ask(tape: Tape, message: Record<string, unknown>): Promise<any> {
  asked += 1;
  const id = `q${asked}`;
  tape.send({ ...message, id });
  return tape.wait((answer) => answer.id === id);
}

export async function queue(w: World): Promise<void> {
  const ann = w.person("ann-q");
  const mac = w.machine(ann, "mac");
  const other = w.machine(ann, "other");
  const tape = await link(w, mac);
  check("the machine is told who it is", tape.got.filter((one) => one.type === "welcome").map((one) => [one.protocol, one.machine]), [[1, mac.id]]);
  const { w: ws, agent } = await w.desk(ann, mac);
  const task = (who: Person, body: Record<string, unknown>): Promise<any> => w.call(who, "POST", `/workspaces/${ws}/tasks`, body).then((answer) => answer.body);
  const runOf = (id: string): Promise<any> => w.call(ann, "GET", `/workspaces/${ws}/runs/${id}`).then((answer) => answer.body);
  const runsOf = (id: string): Promise<any[]> => w.call(ann, "GET", `/workspaces/${ws}/tasks/${id}`).then((answer) => answer.body.runs);

  // One assignment, one run.
  const plain = await task(ann, { title: "nobody's" });
  check("a task with no agent has no run", [plain.run, plain.status, plain.number >= 1], [null, "todo", true]);
  const first = await task(ann, { title: "one", agentId: agent });
  check("a task given to an agent has one run waiting", [first.run.status, first.run.attempt, (await runsOf(first.id)).length], ["queued", 1, 1]);
  check("the machine is told there is work", (await tape.wait((one) => one.type === "work"))?.type, "work");
  const patch = (id: string, body: unknown): Promise<any> => w.call(ann, "PATCH", `/workspaces/${ws}/tasks/${id}`, body);
  await patch(first.id, { agentId: agent });
  check("the same agent again queues nothing", (await runsOf(first.id)).length, 1);
  await Promise.all(Array.from({ length: 8 }, () => patch(plain.id, { agentId: agent })));
  check("eight assignments at once queue one run", (await runsOf(plain.id)).length, 1);
  check("an unknown status is refused", (await patch(first.id, { status: "nearly" })).status, 400);
  check("an empty title is refused", (await w.call(ann, "POST", `/workspaces/${ws}/tasks`, { title: "" })).status, 400);

  // A hundred runs, twenty claims at once, none twice.
  const twin = (await w.call(ann, "POST", `/workspaces/${ws}/agents`, { name: "twin", machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp/x" })).body.id;
  for (const one of [agent, twin]) await w.call(ann, "PATCH", `/workspaces/${ws}/agents/${one}`, { maxRuns: 50 });
  const many = await Promise.all(Array.from({ length: 98 }, (_, i) => task(ann, { title: `n${i}`, agentId: i < 48 ? agent : twin })));
  const numbers = [plain, first, ...many].map((one) => one.number as number).sort((a, b) => a - b);
  check("numbers made at once are each different and leave no gap", numbers, Array.from({ length: 100 }, (_, i) => i + 1));
  const second = await link(w, other);
  const [claims, stolen] = await Promise.all([Promise.all(Array.from({ length: 20 }, () => ask(tape, { type: "claim", max: 7 }))), ask(second, { type: "claim", max: 20 })]);
  const got = claims.flatMap((one) => one.runs as any[]);
  check("a hundred waiting runs are handed out once each", [got.length, new Set(got.map((one) => one.run)).size], [100, 100]);
  check("a machine is never handed another machine's runs", stolen.runs, []);
  const one = got.find((each) => each.run === first.run.id);
  check("a claim says what to do, where and with what", [one.attempt, one.harness, one.task.title, one.agent.name, typeof one.cwd, one.resume], [1, "claude", "one", "helper", "string", null]);
  check("and the prompt carries the task", one.prompt.includes("one") && one.prompt.includes(String(first.number)), true);
  check("nothing is left", (await ask(tape, { type: "claim", max: 20 })).runs, []);

  // Only the machine that holds a run, and only the attempt it holds, may speak for it.
  const r = first.run.id as string;
  const started = { type: "run_started", run: r, attempt: 1, session: "s_1" };
  check("a start is taken", (await ask(tape, started)).refused ?? null, null);
  check("and shows", [(await runOf(r)).status, (await runOf(r)).sessionId], ["running", "s_1"]);
  check("another machine's word about it is refused", (await ask(second, { type: "run_finished", run: r, attempt: 1, outcome: "succeeded", text: "ha", error: null })).refused, "not_yours");
  check("another attempt's word is refused", (await ask(tape, { type: "run_finished", run: r, attempt: 2, outcome: "succeeded", text: "ha", error: null })).refused, "stale");
  check("a run nobody made is refused", ["unknown_run", "not_yours"].includes((await ask(tape, { type: "run_started", run: "r_none", attempt: 1, session: "s" })).refused), true);
  check("and it still runs", (await runOf(r)).status, "running");

  // Events once each, in order.
  const event = (seq: number): unknown => ({ seq, at: Date.now(), kind: "text", data: { text: `e${seq}` } });
  const say = (...seqs: number[]): Promise<any> => ask(tape, { type: "run_events", run: r, attempt: 1, events: seqs.map(event) });
  check("events are taken", (await say(1, 2, 3)).refused ?? null, null);
  check("told again, they are taken again", (await say(2, 3, 4)).refused ?? null, null);
  const gap = await say(7);
  check("a gap is refused, naming the last one held", [gap.refused, gap.last], ["gap", 4]);
  const held = (await w.call(ann, "GET", `/workspaces/${ws}/runs/${r}/events`)).body;
  check("each is stored once and in order", [held.events.map((each: any) => each.seq), held.events.map((each: any) => each.data.text), held.last], [[1, 2, 3, 4], ["e1", "e2", "e3", "e4"], 4]);
  check("and can be read from a place", (await w.call(ann, "GET", `/workspaces/${ws}/runs/${r}/events?after=3`)).body.events.map((each: any) => each.seq), [4]);

  const finish = { type: "run_finished", run: r, attempt: 1, outcome: "succeeded", text: "done it", error: null };
  check("a finish is taken", (await ask(tape, finish)).refused ?? null, null);
  check("the same finish again is taken, not refused", (await ask(tape, finish)).refused ?? null, null);
  check("a different ending after the end is refused", (await ask(tape, { ...finish, outcome: "failed", error: { code: "x", message: "x" } })).refused, "stale");
  const ended = await runOf(r);
  check("the run keeps its answer", [ended.status, ended.text, ended.error, typeof ended.finishedAt], ["succeeded", "done it", null, "number"]);

  // The next run of the same pair picks up the conversation.
  await patch(first.id, { agentId: null });
  check("taking the agent off leaves the task with none", (await w.call(ann, "GET", `/workspaces/${ws}/tasks/${first.id}`)).body.agentId, null);
  await patch(first.id, { agentId: agent });
  const again = (await ask(tape, { type: "claim", max: 20 })).runs as any[];
  check("the agent's next run on the task resumes its session", again.map((each) => [each.task.id, each.resume]), [[first.id, "s_1"]]);

  // Cancel.
  const waiting = await task(ann, { title: "never mind", agentId: agent });
  const cancel = (id: string): Promise<any> => w.call(ann, "POST", `/workspaces/${ws}/runs/${id}/cancel`, {});
  check("a waiting run is cancelled at once", [(await cancel(waiting.run.id)).body.status, (await ask(tape, { type: "claim", max: 20 })).runs], ["cancelled", []]);
  const next = again[0].run as string;
  await ask(tape, { type: "run_started", run: next, attempt: 1, session: "s_1" });
  const pending = (await cancel(next)).body;
  check("a running one waits for its machine", [pending.status, pending.cancelling], ["running", true]);
  check("which is told", (await tape.wait((message) => message.type === "cancel"))?.run, next);
  await ask(tape, { type: "run_finished", run: next, attempt: 1, outcome: "cancelled", text: "", error: null });
  const over = await cancel(next);
  check("a finished one says so", [(await runOf(next)).status, over.status, over.body.error?.code], ["cancelled", 409, "run_finished"]);

  // Malformed and unknown messages.
  const odd = await link(w, w.machine(ann, "odd"));
  odd.send({ type: "from_the_future", id: "f" });
  check("a message of an unknown type is ignored", (await ask(odd, { type: "claim", max: 1 })).runs, []);
  odd.send({ type: "claim", id: "m", max: "many" });
  check("a malformed one closes the link", (await until(() => odd.closed)) ?? 0, 4400);
  const rude = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  rude.send({ type: "claim", id: "1", max: 1 });
  check("a link that does not say hello first is closed", (await until(() => rude.closed)) ?? 0, 4400);

  // One link per machine, and what a machine lost.
  const holding = got.filter((each) => each.run !== r).slice(0, 2).map((each) => ({ run: each.run as string, attempt: 1 }));
  for (const each of holding) await ask(tape, { type: "run_started", run: each.run, attempt: 1, session: "s" });
  const newer = await link(w, mac, [holding[0]!]);
  check("a newer link replaces the older", (await until(() => tape.closed)) ?? 0, 4409);
  check("the run the machine still holds goes on", (await runOf(holding[0]!.run)).status, "running");
  const lost = await until(async () => ((await runOf(holding[1]!.run)).status === "failed" ? runOf(holding[1]!.run) : null));
  check("the one it forgot is failed as lost", lost?.error?.code, "machine_lost");
  newer.close();
  await sleep(300);
  check("a short absence fails nothing", (await runOf(holding[0]!.run)).status, "running");
  const gone = await until(async () => ((await runOf(holding[0]!.run)).status === "failed" ? runOf(holding[0]!.run) : null), LOST_AFTER_MS * 4);
  check("a long one does", gone?.error?.code, "machine_lost");
  second.close();
}
