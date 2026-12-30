import pg from "pg";
import { Tape, check, sleep, until, type Person, type World } from "./teamcheck.world.js";

/** What is left of each program's plan, as machines say it and people are shown it. */
export async function plans(w: World): Promise<void> {
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  const [ann, bob, dan, eve] = ["ann-pl", "bob-pl", "dan-pl", "eve-pl"].map((name) => w.person(name)) as [Person, Person, Person, Person];
  const [mac, box] = [w.machine(ann, "mac-pl"), w.machine(bob, "box-pl")];
  const link = async (key: string): Promise<Tape> => {
    const tape = await Tape.open(`${w.url}/team/v1/machine/link`, key);
    tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [] });
    await tape.wait((message) => message.type === "welcome");
    return tape;
  };
  const [a, b] = [await link(mac.key), await link(box.key)];
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "plans" })).body.id as string;
  const at = `/workspaces/${ws}`;
  for (const who of [bob, dan]) await w.call(who, "POST", `/links/${(await w.call(ann, "POST", `${at}/links`, { role: "member" })).body.code}/join`, {});
  const shown = (await w.call(ann, "POST", `${at}/projects`, { name: "shown" })).body.id as string;
  await w.call(ann, "PATCH", `${at}/members/${dan.id}`, { role: "guest", projects: [shown] });
  await w.call(ann, "POST", `${at}/agents`, { name: "Ada", machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp/x" });
  const feeds = await Promise.all([ann, bob, dan].map(async (who) => Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await w.call(who, "POST", `${at}/tickets`, {})).body.ticket}`)));
  const [annFeed, bobFeed, danFeed] = feeds as [Tape, Tape, Tape];
  const moved = (tape: Tape): string[] => tape.got.filter((one) => one.kind === "plan.changed").map((one) => one.data.machineId);

  const window = (kind: string, usedPercent: number | null, more: Record<string, unknown> = {}): Record<string, unknown> => ({ kind, model: null, usedPercent, minutes: 300, resetsAt: 2_000_000_000_000, status: "allowed", ...more });
  const snapshot = (observedAt: number, windows: unknown[], harness = "claude"): Record<string, unknown> => ({ harness, observedAt, plan: "max", windows, credits: null });
  let sent = 0;
  const say = (tape: Tape, ...snapshots: unknown[]): void => tape.send({ type: "plans", id: `p${++sent}`, snapshots });
  const read = async (who: Person): Promise<any[]> => (await w.call(who, "GET", `${at}/plans`)).body.plans;
  const held = async (who: Person, machine: string, harness = "claude"): Promise<any> => (await read(who)).find((one) => one.machineId === machine && one.harness === harness);
  const settled = async (ask: () => Promise<unknown>): Promise<boolean> => (await until(ask, 5_000)) !== null;

  check("nothing said, nothing shown", await read(ann), []);
  const t = Date.now() - 60_000;
  say(a, snapshot(t, [window("session", 10.5), window("yearly", 1), window("weekly", null, { model: "Fable", minutes: null, resetsAt: null, status: null })]));
  await settled(async () => held(ann, mac.id));
  check("kept as said, but for a window of an unknown kind", await held(ann, mac.id), {
    machineId: mac.id, harness: "claude", observedAt: t, plan: "max",
    windows: [window("session", 10.5), window("weekly", null, { model: "Fable", minutes: null, resetsAt: null, status: null })], credits: null,
  });
  say(a, snapshot(t - 1, [window("session", 99)]));
  say(a, snapshot(t, [window("session", 1_001)], "codex"), { harness: "codex" }, snapshot(t, [window("session", 1)], "x".repeat(101)), { ...snapshot(t, [window("session", 3, { model: "m".repeat(65) })], "codex") }, snapshot(t, Array(17).fill(window("session", 1)), "codex"), snapshot(t, [window("session", 20)], "grok"));
  await settled(async () => held(ann, mac.id, "grok"));
  check("an older one never replaces a newer", (await held(ann, mac.id)).windows[0].usedPercent, 10.5);
  check("a wrong one refuses nothing but itself", [(await read(ann)).map((one) => one.harness).sort(), a.closed], [["claude", "grok"], null]);
  say(a, snapshot(t + 1, [window("session", 30)]));
  await settled(async () => (await held(ann, mac.id)).windows[0].usedPercent === 30);
  check("a newer one does", (await held(ann, mac.id)).observedAt, t + 1);
  const before = Date.now();
  say(a, snapshot(before + 3_600_000, [window("session", 40)]));
  await settled(async () => (await held(ann, mac.id)).windows[0].usedPercent === 40);
  const stamped = (await held(ann, mac.id)).observedAt as number;
  check("one from well ahead gets the server's time", stamped >= before - 1_000 && stamped <= Date.now() + 1_000, true);

  say(b, snapshot(t, [window("weekly", 50)]));
  await settled(async () => held(bob, box.id));
  check("a machine with no agent here is its owner's alone", [(await read(ann)).some((one) => one.machineId === box.id), (await read(bob)).some((one) => one.machineId === box.id), (await read(bob)).some((one) => one.machineId === mac.id)], [false, true, true]);
  check("a guest is refused, a stranger finds nothing", [(await w.call(dan, "GET", `${at}/plans`)).status, (await w.call(eve, "GET", `${at}/plans`)).status], [403, 404]);
  await bobFeed.wait((one) => one.kind === "plan.changed" && one.data.machineId === box.id);
  await sleep(200);
  check("the feed tells those who may see it", [moved(annFeed).includes(mac.id), moved(annFeed).includes(box.id), moved(bobFeed).includes(mac.id), moved(bobFeed).includes(box.id), moved(danFeed)], [true, false, true, true, []]);

  check("the machine is taken away", (await w.call(ann, "DELETE", `/machines/${mac.id}`)).status, 204);
  check("its plans go with it", [(await read(ann)).length, (await db.query("SELECT count(*)::int AS n FROM machine_plans WHERE machine_id = $1", [mac.id])).rows[0].n], [0, 0]);
  for (const tape of [a, b, ...feeds]) tape.close();
  await db.end();
}
