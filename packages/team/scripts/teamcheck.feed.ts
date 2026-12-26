import pg from "pg";
import { sweepFeed } from "../src/feed.js";
import { Tape, check, until, type World } from "./teamcheck.world.js";

export async function feed(w: World): Promise<void> {
  const ann = w.person("ann-f");
  const bob = w.person("bob-f");
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "feed" })).body.id as string;
  const ticket = async (): Promise<string> => (await w.call(ann, "POST", `/workspaces/${ws}/tickets`, {})).body.ticket as string;
  const open = async (after: number, held?: string): Promise<Tape> => Tape.open(`${w.url}/team/v1/workspaces/${ws}/feed?ticket=${held ?? (await ticket())}&after=${after}`);
  const make = (title: string): Promise<any> => w.call(ann, "POST", `/workspaces/${ws}/tasks`, { title });
  const events = (tape: Tape): any[] => tape.got.filter((one) => one.type === "event");
  const straight = (tape: Tape, from: number): boolean => events(tape).every((one, i) => one.seq === from + 1 + i);

  check("no ticket, no feed", (await open(0, "")).status, 401);
  check("a made-up ticket is refused", (await open(0, "nope")).status, 401);
  const once = await ticket();
  const tape = await open(0, once);
  check("the feed opens with its number", (await tape.wait((one) => one.type === "hello"))?.type, "hello");
  check("a ticket works once", (await open(0, once)).status, 401);
  const others = (await w.call(bob, "POST", "/workspaces", { name: "bob's" })).body.id as string;
  const foreign = (await w.call(bob, "POST", `/workspaces/${others}/tickets`, {})).body.ticket as string;
  check("a ticket for another workspace is refused", (await open(0, foreign)).status, 401);

  await make("a");
  const seen = await tape.wait((one) => one.kind === "task.created");
  check("a new task arrives", [seen?.data.title, seen?.seq >= 1], ["a", true]);
  await Promise.all(Array.from({ length: 30 }, (_, i) => make(`b${i}`)));
  await until(() => events(tape).filter((one) => one.kind === "task.created").length === 31);
  check("thirty made at once arrive in order with no gap", [events(tape).filter((one) => one.kind === "task.created").length, straight(tape, 0)], [31, true]);

  // Away and back: exactly what was missed.
  const last = events(tape).at(-1).seq as number;
  tape.close();
  await until(() => tape.closed);
  for (let i = 0; i < 5; i += 1) await make(`c${i}`);
  const back = await open(last);
  await until(() => events(back).length >= 5);
  check("coming back brings exactly what was missed", [events(back).map((one) => one.data.title), straight(back, last)], [["c0", "c1", "c2", "c3", "c4"], true]);

  // Joining while others write is where a gap or a repeat would show.
  const writing = Promise.all(Array.from({ length: 40 }, (_, i) => make(`d${i}`)));
  const joined = await Promise.all(Array.from({ length: 5 }, () => open(last + 5)));
  await writing;
  await until(() => joined.every((one) => events(one).length >= 40));
  check("five joining in the middle of forty writes each miss and repeat nothing", joined.map((one) => [events(one).length, straight(one, last + 5)]), Array.from({ length: 5 }, () => [40, true]));

  const list = (await w.call(ann, "GET", `/workspaces/${ws}/tasks`)).body;
  check("the list says which number it is true at", [list.tasks.length, list.seq], [76, events(joined[0]!).at(-1).seq]);

  await w.restartTeam();
  const after = await open(list.seq);
  await make("after the restart");
  const next = await after.wait((one) => one.type === "event");
  check("a restart of the server neither repeats nor skips a number", [next?.seq, next?.data.title], [list.seq + 1, "after the restart"]);
  for (const one of [back, after, ...joined]) one.close();

  // Rows a week old go, and whoever was away longer is told to read everything again.
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  const newest = next.seq as number;
  await db.query("UPDATE feed SET at = 0 WHERE workspace_id = $1 AND seq <= $2", [ws, newest - 1]);
  const pool = db as unknown as pg.Pool;
  await sweepFeed(pool, Date.now());
  const ends = async (from: number): Promise<number | null> => {
    const one = await open(from);
    await until(() => one.closed !== null || events(one).length > 0 || one.got.some((each) => each.type === "hello"));
    await new Promise((go) => setTimeout(go, 100));
    const how = one.closed;
    one.close();
    return how;
  };
  check("old rows are gone, the new one stays", (await db.query("SELECT array_agg(seq::int) AS left FROM feed WHERE workspace_id = $1", [ws])).rows[0].left, [newest]);
  check("behind what is kept, a reader is sent to read all again; at its edge it is not", [await ends(newest - 2), await ends(newest - 1), await ends(newest)], [4410, null, null]);
  await db.query("UPDATE feed SET at = 0 WHERE workspace_id = $1", [ws]);
  await sweepFeed(pool, Date.now());
  check("with nothing kept, only who is at the end reads on", [await ends(newest - 1), await ends(newest)], [4410, null]);
  await make("after the sweep");
  const fresh = await open(newest);
  check("and the numbers go on", (await fresh.wait((one) => one.type === "event"))?.seq, newest + 1);
  fresh.close();
  await db.end();
}
