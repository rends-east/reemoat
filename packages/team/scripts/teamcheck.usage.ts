import pg from "pg";
import { FILES, Tape, check, sleep, until, world, type Person, type World } from "./teamcheck.world.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** What runs used, counted once however they went, and the plain limits of a workspace. */
export async function usage(_: World): Promise<void> {
  void FILES;
  let ahead = 0;
  const w = await world({ now: () => Date.now() + ahead, tickMs: 50 });
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  try {
    await used(w, db, (ms) => (ahead += ms), () => Date.now() + ahead);
  } finally {
    await db.end();
    await w.close();
  }
}

async function used(w: World, db: pg.Client, go: (ms: number) => void, now: () => number): Promise<void> {
  const [ann, bob, cat, dan] = ["ann-us", "bob-us", "cat-us", "dan-us"].map((name) => w.person(name)) as [Person, Person, Person, Person];
  const [mac, box] = [w.machine(ann, "mac"), w.machine(bob, "box")];
  let asked = 0;
  const link = async (key: string): Promise<{ tape: Tape; ask: (message: Record<string, unknown>) => Promise<any> }> => {
    const tape = await Tape.open(`${w.url}/team/v1/machine/link`, key);
    tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, extensions: true });
    await tape.wait((message) => message.type === "welcome");
    return { tape, ask: (message) => { const id = `u${++asked}`; tape.send({ ...message, id }); return tape.wait((answer) => answer.id === id); } };
  };
  const [a, b] = [await link(mac.key), await link(box.key)];
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "usage" })).body.id as string;
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  for (const who of [bob, cat, dan]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const shown = (await api(ann, "POST", "/projects", { name: "shown" })).body.id as string;
  const secret = (await api(bob, "POST", "/projects", { name: "HIDDENPROJECT", access: "private" })).body.id as string;
  await api(ann, "PATCH", `/members/${dan.id}`, { role: "guest", projects: [shown] });
  const agent = async (who: Person, machine: string, name: string, open: boolean): Promise<string> => (await api(who, "POST", "/agents", { name, machineId: machine, harness: "claude", cwd: "/tmp/x", maxRuns: 9, access: open ? { mode: "public_to", targets: [{ type: "workspace" }] } : { mode: "private" } })).body.id;
  const ada = await agent(ann, mac.id, "Ada", true);
  const shy = await agent(bob, box.id, "HIDDENAGENT", false);
  const claim = async (on = a, max = 20): Promise<any[]> => (await on.ask({ type: "claim", max })).runs;
  const task = async (who: Person, to: string, more: Record<string, unknown> = {}): Promise<{ task: string; run: string }> => { const { body } = await api(who, "POST", "/tasks", { title: "HIDDENTITLE", agentId: to, ...more }); return { task: body.id, run: body.run?.id }; };
  const start = (one: any, on = a): Promise<any> => on.ask({ type: "run_started", run: one.run, attempt: one.attempt, session: `s_${one.run}` });
  const tokens = (model: string, input: number, output: number, cacheRead = 0, cacheWrite = 0): Record<string, unknown> => ({ model, input, output, cacheRead, cacheWrite });
  const finish = (one: any, used?: unknown, outcome = "succeeded", on = a): Promise<any> => on.ask({ type: "run_finished", run: one.run, attempt: one.attempt, outcome, text: "ok", error: outcome === "failed" ? { code: "agent_error", message: "x" } : null, handover: null, ...(used === undefined ? {} : { usage: used }) });
  const whole = async (who: Person, to: string, on: typeof a, used?: unknown, outcome?: string, more = {}): Promise<any> => { const made = await task(who, to, more); const one = (await claim(on)).find((each) => each.run === made.run); await start(one, on); await finish(one, used, outcome, on); return { ...one, task: made.task }; };
  const seen = async (who: Person = ann, query = ""): Promise<any> => (await api(who, "GET", `/analytics?tz=UTC${query}`)).body;
  const five = (n: any): any[] => [n.runs, n.tokens === null ? null : [n.tokens.input, n.tokens.output, n.tokens.cacheRead, n.tokens.cacheWrite], n.costUsd];

  // Once, whatever happens.
  check("nothing yet is nothing known, not nought", [(await seen()).totals.runs, (await seen()).totals.tokens, (await seen()).totals.costUsd], [0, null, null]);
  const one = await whole(ann, ada, a, { models: [tokens("m-large", 100, 10, 5, 3), tokens("m-small", 7, 1)], costUsd: 0.25 });
  check("a run says what it used, by model", (await api(ann, "GET", `/runs/${one.run}`)).body.usage, { models: [tokens("m-large", 100, 10, 5, 3), tokens("m-small", 7, 1)], costUsd: 0.25 });
  check("counted", five((await seen()).totals), [1, [107, 11, 5, 3], 0.25]);
  await finish(one, { models: [tokens("m-large", 100, 10, 5, 3)], costUsd: 0.25 });
  await a.ask({ type: "run_finished", run: one.run, attempt: one.attempt + 1, outcome: "succeeded", text: "x", error: null, handover: null, usage: { models: [tokens("m-large", 1, 1)], costUsd: 1 } });
  check("said twice, or of another attempt, counted once", five((await seen()).totals), [1, [107, 11, 5, 3], 0.25]);
  const silent = await whole(ann, ada, a);
  check("one that says nothing is not reported, and no nought", [(await api(ann, "GET", `/runs/${silent.run}`)).body.usage, ...five((await seen()).totals), (await seen()).totals.reported, (await seen()).totals.priced], [null, 2, [107, 11, 5, 3], 0.25, 1, 1]);
  const t = (await api(ann, "GET", `/tasks/${one.task}/usage`)).body;
  check("a task's own", [t.runs, t.reported, t.priced, t.costUsd, t.tokens], [1, 1, 1, 0.25, { input: 107, output: 11, cacheRead: 5, cacheWrite: 3 }]);
  check("a task without any says so", await (async () => { const s = (await api(ann, "GET", `/tasks/${silent.task}/usage`)).body; return [s.reported, s.tokens, s.costUsd]; })(), [0, null, null]);
  const waiting = await task(ann, ada);
  await api(ann, "POST", `/runs/${waiting.run}/cancel`, {});
  const mid = await task(ann, ada);
  const held = (await claim()).find((each) => each.run === mid.run);
  await start(held);
  await api(ann, "POST", `/runs/${mid.run}/cancel`, {});
  await finish(held, { models: [tokens("m-large", 1_000, 0)], costUsd: 1 }, "cancelled");
  const after = (await seen()).totals;
  check("one cancelled before it began is no run; one cancelled at work counts what it used", [after.runs, after.cancelled, after.tokens.input, after.costUsd], [3, 2, 1_107, 1.25]);
  const bad = [{ models: [tokens("m", -1, 0)], costUsd: 0 }, { models: [tokens("m", 1.5, 0)], costUsd: 0 }, { models: "x", costUsd: 0 }, { models: [], costUsd: -1 }, { models: [], costUsd: 1e300 }, { models: Array(17).fill(tokens("m", 1, 1)), costUsd: 0 }];
  const count = async (): Promise<number> => (await db.query("SELECT coalesce(sum(input), 0)::text AS n FROM usage_bins")).rows[0].n;
  const sum = await count();
  for (const wrong of bad) {
    const probe = await link(mac.key).catch(() => null);
    probe?.tape.send({ type: "run_finished", id: "x", run: one.run, attempt: 1, outcome: "succeeded", text: "", error: null, handover: null, usage: wrong });
    await sleep(60);
    probe?.tape.close();
  }
  check("made-up numbers are not taken", await count(), sum);

  // Whose numbers.
  const again = await link(mac.key);
  Object.assign(a, again);
  await whole(bob, shy, b, { models: [tokens("m-large", 50, 5)], costUsd: null }, "failed", { projectId: secret });
  const [cats, anns, bobs] = [await seen(cat), await seen(ann), await seen(bob)];
  const named = (one: any): (string | null)[] => one.agents.map((each: any) => each.agentId).toSorted();
  check("a member is told the names he may see, the rest as one", [named(cats).includes(shy), cats.agents.some((each: any) => each.agentId === null), named(bobs).includes(shy), named(anns).includes(shy)], [false, true, true, true]);
  check("nobody finds a name, a title or a project in it", ["HIDDEN", shy, secret].filter((word) => JSON.stringify(cats).includes(word)), []);
  check("a project he may not see looks empty", [(await seen(cat, `&projectId=${secret}`)).totals.runs, (await seen(bob, `&projectId=${secret}`)).totals.runs], [0, 1]);
  check("a machine's numbers are its owner's and staff's", [(await api(cat, "GET", `/analytics?machineId=${box.id}`)).status, (await seen(bob, `&machineId=${box.id}`)).totals.runs, (await api(ann, "GET", `/analytics?machineId=${box.id}`)).status], [403, 1, 200]);
  check("a guest has none, a stranger neither", [(await api(dan, "GET", "/analytics")).status, (await api(dan, "GET", "/limits")).status, (await api(dan, "GET", `/tasks/${one.task}/usage`)).status >= 403, (await w.call(w.person("eve-us"), "GET", `${at}/analytics`)).status], [403, 403, true, 404]);
  check("failures by their reason", anns.failures.map((each: any) => each.runs).reduce((x: number, y: number) => x + y, 0), 1);
  check("priced only in part, it says how many", [anns.totals.priced < anns.totals.runs, anns.totals.costUsd], [true, 1.25]);

  // Days of the reader.
  const midnight = Math.ceil(now() / DAY) * DAY;
  go(midnight - now() + 20 * HOUR + 60_000);
  await sleep(200);
  const late = await link(mac.key);
  Object.assign(a, late);
  await whole(ann, ada, a, { models: [tokens("m-late", 9, 9)], costUsd: 0.5 });
  const dayOf = async (tz: string): Promise<string> => (await api(ann, "GET", `/analytics?days=7&tz=${encodeURIComponent(tz)}`)).body.series.at(-1).date;
  const iso = (offset: number): string => new Date(now() + offset * HOUR).toISOString().slice(0, 10);
  check("a day is the reader's own", [await dayOf("UTC"), await dayOf("Asia/Kolkata"), await dayOf("America/St_Johns"), await dayOf("nonsense")], [iso(0), iso(5.5), iso(-3.5), iso(0)]);
  check("today alone is today alone", (await seen(ann, "&days=1")).totals.runs, 1);
  check("a period of none of those is thirty days", [(await seen(ann, "&days=5")).days, (await seen(ann, "&days=9999")).days], [30, 30]);
  const plan = (await db.query("SELECT count(*)::int AS n FROM usage_bins")).rows[0].n;
  check("counted in bins, not rows a run", plan > 0 && plan < 40, true);

  // Limits.
  const put = (who: Person, body: unknown): Promise<any> => api(who, "PUT", "/limits", body);
  const none = { atOnce: null, perDay: null, storageBytes: null };
  check("limits are the owner's to set", [(await put(bob, none)).status, (await put(ann, { atOnce: 0, perDay: null, storageBytes: null })).status, (await put(ann, { atOnce: 1 })).status, (await put(ann, none)).status], [403, 400, 400, 200]);
  await put(ann, { ...none, atOnce: 2 });
  const boxed = await agent(bob, box.id, "Box", true);
  const many = await Promise.all([0, 1, 2].flatMap(() => [task(ann, ada), task(ann, boxed)]));
  check("all wait their turn", many.every((each) => each.run !== undefined), true);
  const both = (await Promise.all([claim(a), claim(b)])).map((runs) => runs.length);
  check("two machines asking at once get no more than the limit between them", both.reduce((x, y) => x + y, 0), 2);
  const state = async (): Promise<string[]> => Promise.all(many.map(async (each) => (await api(ann, "GET", `/runs/${each.run}`)).body.status));
  const live = (await state()).filter((each) => each === "claimed" || each === "running").length;
  check("the rest stay queued", [live, (await state()).filter((each) => each === "queued").length], [2, 4]);
  check("and what is used is told", (await api(cat, "GET", "/limits")).body, { atOnce: 2, perDay: null, storageBytes: null, used: { atOnce: 2, perDay: (await api(cat, "GET", "/limits")).body.used.perDay, storageBytes: 0 } });
  const machineOf = async (run: string): Promise<typeof a> => ((await db.query("SELECT a.machine_id FROM runs r JOIN agents a ON a.id = r.agent_id WHERE r.id = $1", [run])).rows[0].machine_id === mac.id ? a : b);
  const freed = many[(await state()).findIndex((each) => each === "claimed" || each === "running")]!.run;
  const before = [a.tape.got.length, b.tape.got.length];
  await api(ann, "POST", `/runs/${freed}/cancel`, {});
  const on = await machineOf(freed);
  await on.ask({ type: "run_finished", run: freed, attempt: 1, outcome: "cancelled", text: "", error: null, handover: null });
  check("a place freed is offered at once", await until(() => [a, b].some((each, i) => each.tape.got.slice(before[i]).some((message: any) => message.type === "queued" || message.type === "work" || message.type === "wake")), 3_000), true);
  check("and taken", (await Promise.all([claim(a), claim(b)])).flat().length, 1);
  await put(ann, none);
  for (const each of many) await api(ann, "POST", `/runs/${each.run}/cancel`, {});

  // A day's worth.
  const spent = (await api(ann, "GET", "/limits")).body.used.perDay as number;
  await put(ann, { ...none, perDay: spent + 1 });
  const [last, over] = [await task(ann, ada), await task(ann, ada)];
  const got = (await claim(a)).map((each) => each.run);
  const refused = [last, over].find((each) => !got.includes(each.run))!;
  const ended = await until(async () => { const { body } = await api(ann, "GET", `/runs/${refused.run}`); return body.status === "failed" ? body : null; }, 3_000);
  check("past the day's number a run ends and says why", [got.length, ended?.error?.code], [1, "daily_limit"]);
  check("and is not tried again", (await api(ann, "GET", `/tasks/${refused.task}`)).body.runs.length, 1);
  go(DAY + 60_000);
  await sleep(200);
  Object.assign(a, await link(mac.key));
  const next = await task(ann, ada);
  check("a day later there is room", (await claim(a)).map((each) => each.run).includes(next.run), true);
  await put(ann, none);
  for (const each of [a, b]) each.tape.close();
}
