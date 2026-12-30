import { Tape, check, until, type World } from "./teamcheck.world.js";

export async function access(w: World): Promise<void> {
  const ann = w.person("ann");
  const bob = w.person("bob");
  const mac = w.machine(ann, "mac");

  check("health asks for nothing", (await w.call(null, "GET", "/health")).body.ok, true);
  check("no credential is refused", (await w.call(null, "GET", "/workspaces")).status, 401);
  check("a made-up credential is refused", (await w.call({ id: "x", key: "rk_nonsense" }, "GET", "/workspaces")).status, 401);
  check("a refusal has reemoat's shape", typeof (await w.call(null, "GET", "/workspaces")).body.error?.code, "string");
  check("a machine's key is not a person's", (await w.call({ id: "x", key: mac.key }, "GET", "/workspaces")).status, 401);

  check("a blank name is refused", (await w.call(ann, "POST", "/workspaces", { name: "   " })).status, 400);
  check("a body that is not an object is refused", (await w.call(ann, "POST", "/workspaces", [])).status, 400);
  const made = await w.call(ann, "POST", "/workspaces", { name: "  Ann's  " });
  check("a workspace is made for its maker, name trimmed", [made.status, made.body.name, made.body.role], [201, "Ann's", "owner"]);
  const ws = made.body.id as string;
  check("bob does not see it", (await w.call(bob, "GET", "/workspaces")).body.workspaces, []);

  const missing = await w.call(ann, "GET", "/workspaces/w_0000000000000000/tasks");
  const foreign = await w.call(bob, "GET", `/workspaces/${ws}/tasks`);
  check("somebody else's workspace answers as one that does not exist", [foreign.status, foreign.body.error], [404, missing.body.error]);

  check("a machine nobody has seen takes no agent", (await w.call(ann, "POST", `/workspaces/${ws}/agents`, { name: "a", machineId: "m_nope", harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp" })).status, 404);
  const daemon = await w.daemon(mac);
  const seen = (await w.call(ann, "GET", `/workspaces/${ws}/machines`)).body.machines as any[];
  check("the owner sees their machine online", seen.filter((one) => one.id === mac.id).map((one) => [one.online, one.mine, one.harnesses.length > 0]), [[true, true, true]]);

  const bobs = (await w.call(bob, "POST", "/workspaces", { name: "Bob's" })).body.id as string;
  check("bob does not see ann's machine", (await w.call(bob, "GET", `/workspaces/${bobs}/machines`)).body.machines, []);
  const taken = await w.call(bob, "POST", `/workspaces/${bobs}/agents`, { name: "a", machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp" });
  check("bob cannot place an agent on ann's machine", [taken.status, taken.body.error?.code], [403, "machine_not_yours"]);

  const { w: desk, agent } = await w.desk(ann, mac);
  const task = (await w.call(ann, "POST", `/workspaces/${desk}/tasks`, { title: "secret", agentId: agent })).body;
  const run = task.run.id as string;
  await w.finished(ann, desk, run);
  const doors: [string, string, unknown?][] = [
    ["GET", `/workspaces/${desk}/agents`],
    ["GET", `/workspaces/${desk}/machines`],
    ["GET", `/workspaces/${desk}/tasks/${task.id}`],
    ["PATCH", `/workspaces/${desk}/tasks/${task.id}`, { title: "mine now" }],
    ["GET", `/workspaces/${desk}/runs/${run}`],
    ["GET", `/workspaces/${desk}/runs/${run}/events`],
    ["POST", `/workspaces/${desk}/runs/${run}/cancel`, {}],
    ["POST", `/workspaces/${desk}/tickets`, {}],
    ["POST", `/machines/${mac.id}/tickets`, { machineToken: "x", path: "/x" }],
    ["GET", `/machines/${mac.id}/live/sessions`],
  ];
  for (const [method, path, body] of doors) {
    check(`bob is told nothing by ${method} ${path.replace(/[a-z]_[0-9a-f]+/g, "…")}`, (await w.call(bob, method, path, body)).status, 404);
  }
  // His own workspace in the path must not open somebody else's thing.
  for (const path of [`tasks/${task.id}`, `runs/${run}`, `runs/${run}/events`]) {
    check(`bob's own workspace does not open ann's ${path.split("/")[0]}`, (await w.call(bob, "GET", `/workspaces/${bobs}/${path}`)).status, 404);
  }
  check("nor take her agent", (await w.call(bob, "POST", `/workspaces/${bobs}/tasks`, { title: "x", agentId: agent })).status >= 400, true);
  check("ann's title stands", (await w.call(ann, "GET", `/workspaces/${desk}/tasks/${task.id}`)).body.title, "secret");

  const late = w.machine(ann, "late");
  const line = await Tape.open(`${w.url}/team/v1/machine/link`, late.key);
  const claude = { id: "claude", name: "Claude" };
  line.send({ type: "hello", protocol: 1, version: "0", harnesses: [claude], holding: [] });
  await line.wait((one) => one.type === "welcome");
  const offers = async (): Promise<string[]> => ((await w.call(ann, "GET", `/workspaces/${ws}/machines`)).body.machines as any[]).find((one) => one.id === late.id)?.harnesses.map((one: any) => one.id);
  check("a machine offers what it said as it linked", await offers(), ["claude"]);
  line.send({ type: "something_newer" });
  line.send({ type: "agents", harnesses: [claude, { id: "codex", name: "Codex" }] });
  check("what it says later takes its place, on the same link, a message nobody knows passed over", [await until(async () => (await offers()).length === 2), await offers(), line.closed], [true, ["claude", "codex"], null]);
  line.close();

  check("a person's key does not open a machine's link", (await Tape.open(`${w.url}/team/v1/machine/link`, ann.key)).status, 401);
  check("nor does no key", (await Tape.open(`${w.url}/team/v1/machine/link`)).status, 401);
  w.db.prepare("UPDATE users SET disabled_at = ? WHERE id = ?").run(Date.now(), bob.id);
  await new Promise((resolve) => setTimeout(resolve, 400));
  check("a disabled person is shut out once the short memory of them ends", (await w.call(bob, "GET", "/workspaces")).status >= 401, true);
  await daemon.close();
}
