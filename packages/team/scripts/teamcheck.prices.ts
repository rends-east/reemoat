import { readFileSync } from "node:fs";
import pg from "pg";
import { Tape, check, world, type Person, type World } from "./teamcheck.world.js";

export async function prices(_shared: World): Promise<void> {
  const w = await world({ tickMs: 60_000 }, Buffer.alloc(32, 7).toString("base64"));
  const db = new pg.Client({ connectionString: w.databaseUrl });
  db.on("error", () => {});
  await db.connect();
  try {
    const [ann] = ["ann"].map((name) => w.person(`${name}-210`)) as [Person];
    const ws = (await w.call(ann, "POST", "/workspaces", { name: "prices" })).body.id as string;
    const at = `/workspaces/${ws}`;
    const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
    const mac = w.machine(ann, "anns");
    const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
    tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], settings: true, extensions: true, places: true, chats: true, processes: true });
    await tape.wait((m) => m.type === "welcome");
    let claims = 0;
    const claim = async (max: number): Promise<any[]> => {
      const id = `c${++claims}`;
      tape.send({ type: "claim", id, max });
      return (await tape.wait((m) => m.id === id))?.runs ?? [];
    };
    const agent = (await api(ann, "POST", "/agents", { machineId: mac.id, harness: "claude", name: "Bo", cwd: "/tmp/x" })).body.id as string;
    await db.query("UPDATE agents SET max_runs = 50 WHERE id = $1", [agent]);
    const titles = new Map<string, string>();
    const give = async (title: string, priority: string): Promise<string> => {
      const made = await api(ann, "POST", "/tasks", { title, priority, agentId: agent });
      const task = made.body.id ?? made.body.task?.id;
      const run = (await db.query("SELECT id FROM runs WHERE task_id = $1", [task])).rows[0].id as string;
      titles.set(run, title);
      return task;
    };
    const clear = (): Promise<unknown> => db.query("UPDATE runs SET status = 'cancelled', finished_at = 1 WHERE status IN ('queued', 'claimed', 'running')");
    const names = (runs: any[]): string[] => runs.map((one) => titles.get(one.run)!);
    const drain = async (): Promise<string[]> => {
      const order: string[] = [];
      for (;;) {
        const one = await claim(1);
        if (one.length === 0) return order;
        order.push(...names(one));
      }
    };
    const runOf = (title: string): string => [...titles].find(([, t]) => t === title)![0];

    process.stdout.write("order\n");
    for (const [title, priority] of [["none", "none"], ["low", "low"], ["urgent", "urgent"], ["medium", "medium"], ["high", "high"], ["urgent2", "urgent"]] as const) await give(title, priority);
    check("by priority, then coming", await drain(), ["urgent", "urgent2", "high", "medium", "low", "none"]);
    await clear();
    titles.clear();
    for (const [title, priority] of [["none", "none"], ["low", "low"], ["urgent", "urgent"]] as const) await give(title, priority);
    await db.query("UPDATE runs SET queued_at = queued_at - 3700000 WHERE id = ANY($1)", [[runOf("none"), runOf("low")]]);
    check("one that waited over an hour goes first", await drain(), ["low", "none", "urgent"]);
    await clear();
    titles.clear();
    for (const [title, priority] of [["low", "low"], ["answer", "none"], ["urgent", "urgent"], ["answer2", "urgent"]] as const) await give(title, priority);
    await db.query("UPDATE runs SET trigger_id = 'c_x' WHERE id = ANY($1)", [[runOf("answer"), runOf("answer2")]]);
    check("answers to people keep their place, the work around them is sorted", names(await claim(5)), ["urgent", "answer", "low", "answer2"]);
    await clear();
    titles.clear();
    for (const [title, priority] of [["low", "low"], ["medium", "medium"], ["urgent", "urgent"], ["high", "high"]] as const) await give(title, priority);
    check("three places take the three most urgent, in order", names(await claim(3)), ["urgent", "high", "medium"]);
    await clear();
    titles.clear();
    await db.query("UPDATE agents SET max_runs = 1 WHERE id = $1", [agent]);
    for (const [title, priority] of [["low", "low"], ["urgent", "urgent"]] as const) await give(title, priority);
    check("an agent with one place gives it to the urgent one", names(await claim(5)), ["urgent"]);
    await clear();
    titles.clear();
    await db.query("UPDATE agents SET max_runs = 50 WHERE id = $1", [agent]);

    process.stdout.write("prices\n");
    const use = (model: string, input: number, output: number, cacheRead = 0, cacheWrite = 0) => ({ model, input, output, cacheRead, cacheWrite });
    let asked = 0;
    const tell = async (message: Record<string, unknown>): Promise<void> => {
      const id = `m${++asked}`;
      tape.send({ ...message, id });
      await tape.wait((m) => m.id === id);
    };
    const end = async (title: string, usage: unknown): Promise<string> => {
      const task = await give(title, "none");
      const [run] = await claim(1);
      await tell({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${title}` });
      await tell({ type: "run_finished", run: run.run, attempt: run.attempt, outcome: "succeeded", text: "x", error: null, handover: null, usage });
      return task;
    };
    const said = await end("said", { models: [use("claude-opus-5-5", 1_000_000, 0)], costUsd: 2 });
    const guess = await end("guess", { models: [use("claude-opus-5-5-20261101", 1_000_000, 100_000, 1_000_000, 100_000)], costUsd: null });
    const none = await end("none", { models: [use("mystery-1", 5, 5)], costUsd: null });
    const mixed = await end("mixed", { models: [use("claude-haiku-4-5", 1_000_000, 0), use("mystery-1", 5, 5)], costUsd: null });
    await end("two", { models: [use("claude-haiku-4-5", 1_000_000, 0), use("gpt-6.1-sol", 0, 1_000_000)], costUsd: null });
    const usageOf = async (task: string): Promise<any> => {
      const u = (await api(ann, "GET", `/tasks/${task}/usage`)).body;
      return [u.costUsd, u.priced, u.estimated, u.estimatedUsd];
    };
    check("a said cost is not an estimate", await usageOf(said), [2, 1, 0, null]);
    check("an estimate by kind: 4 + 2 + 0.2 + 0.5", await usageOf(guess), [6.7, 1, 1, 6.7]);
    check("an unknown model has no price", await usageOf(none), [null, 0, 0, null]);
    check("nor has a run with one unknown model among known", await usageOf(mixed), [null, 0, 0, null]);
    const totals = async (): Promise<any> => {
      const a = (await api(ann, "GET", "/analytics?days=7&tz=UTC")).body;
      const pick = (n: any): unknown[] => [n.runs, n.priced, n.costUsd, n.estimated, n.estimatedUsd];
      return { totals: pick(a.totals), series: a.series.map(pick), agents: a.agents.map(pick) };
    };
    const first = await totals();
    const want = [5 + 0, 3, 2 + 6.7 + 11, 2, 17.7];
    check("analytics holds both and says the estimated part ", [first.totals.slice(1), first.series.map((r: any[]) => r.slice(1)), first.agents.map((r: any[]) => r.slice(1))], [want.slice(1), [want.slice(1)], [want.slice(1)]]);
    const sql = readFileSync(new URL("../src/schema-60.sql", import.meta.url), "utf8");
    const before = (await db.query("SELECT model, models, runs::int, input::int, output::int FROM usage_unsaid ORDER BY models, model")).rows;
    await db.query("DELETE FROM usage_unsaid");
    await db.query(sql.slice(sql.lastIndexOf("INSERT INTO usage_unsaid")));
    check("the migration's backfill gives what the trigger counted", (await db.query("SELECT model, models, runs::int, input::int, output::int FROM usage_unsaid ORDER BY models, model")).rows, before);
    check("no warnings of the server's own", w.warnings.filter((one) => !one.startsWith("link ")), []);
    tape.close();
  } finally {
    await db.end();
    await w.close();
  }
}
