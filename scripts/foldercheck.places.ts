import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { TeamPlace } from "@reemoat/protocol";
import { readAddress } from "../src/team/places/address.js";
import { placeKey, Work, type PlaceOwner, type TaskPlace } from "../src/team/places/work.js";
import { tmp } from "./tmp.js";

/** A task's own folder between runs: real git over `file:`, a clock of its own, no daemon. */
export async function placesPart(check: (name: string, got: unknown, want: unknown) => void): Promise<void> {
  process.stdout.write("\na task's own folder\n");
  const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@b.c", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@b.c" };
  const git = (dir: string, ...args: string[]): string => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env: ENV, stdio: ["ignore", "pipe", "pipe"] }).trimEnd();
  const DAY = 24 * 60 * 60_000;
  let now = Date.now();
  const home = tmp("places-");
  const from = join(tmp("places-origin-"), "shop");
  mkdirSync(from);
  git(from, "init", "--quiet", "-b", "main");
  const save = (dir: string, name: string, text: string): string => {
    writeFileSync(join(dir, name), text);
    git(dir, "add", "-A");
    git(dir, "commit", "--quiet", "-m", name);
    return git(dir, "rev-parse", "HEAD");
  };
  save(from, "one.txt", "1");
  const url = `file://${from}`;
  const warned: string[] = [];
  const open = (quotaBytes?: number): Work => Work.open({ home, local: true, now: () => now, warn: (detail) => void warned.push(detail), ...(quotaBytes === undefined ? {} : { quotaBytes }) });
  let work = open();
  const owner = (number: number, change: Partial<PlaceOwner> = {}): PlaceOwner => ({ workspace: "w_1", agent: "a_1", kind: "task", id: `t_${number}`, number, run: `r_${number}`, ...change });
  const enter = (one: PlaceOwner): TaskPlace => work.place(one, { repositories: [{ url, told: true }], agentName: "Builder", env: () => ENV as Record<string, string>, https: () => null, hide: (text) => text });
  const ask = (fresh = false, ref: string | null = null) => ({ url, ref, folders: null, fresh });
  const said = async (what: Promise<unknown>): Promise<string> => what.then(() => "done", (error: Error) => error.message);
  const none = { busy: () => false, open: () => false };
  const clean = (one: PlaceOwner, place: TeamPlace, checks = none): Promise<void> => work.clean(new Map([[placeKey({ agent: one.agent, kind: one.kind, id: one.id }), place]]), checks);
  const OPEN: TeamPlace = { open: true, since: null, gone: false };
  const GONE: TeamPlace = { open: false, since: null, gone: true };

  const task = owner(42);
  let run = enter(task);
  const folder = await run.folder();
  const got = await run.get(ask(), 60_000);
  check("a copy stands in the task's folder, on a branch of the agent and the task", [got?.path === join(folder, "shop"), got?.branch], [true, "agent/builder/42"]);
  const copy = got!.path;
  save(copy, "two.txt", "2");
  writeFileSync(join(copy, "loose.txt"), "3");
  check("the run's end says what stands there", (await run.report()).map(({ branch, commits, pushed, uncommitted }) => [branch, commits, pushed, uncommitted]), [["agent/builder/42", 1, false, true]]);
  check("an address that is not the run's is refused", (await said(run.get({ ...ask(), url: "https://github.com/a/b" }, 1_000))).startsWith("that is not one of the repositories"), true);
  await run.end();

  run = enter(owner(42, { run: "r_43" }));
  check("the next run of the task has the same folder", await run.folder(), folder);
  save(from, "news.txt", "n");
  const again = await run.get(ask(), 60_000);
  check("asked again with work in it, the copy stays as it was", [again?.from, readFileSync(join(copy, "loose.txt"), "utf8"), git(copy, "log", "--format=%s", "-n1")], ["as it was", "3", "two.txt"]);
  check("and has the server's news to merge", git(copy, "log", "--format=%s", "-n1", "origin/main"), "news.txt");
  const fresh = await run.get(ask(true), 60_000);
  const kept = git(copy, "for-each-ref", "--format=%(refname)", "refs/reemoat/kept");
  check("a fresh one puts the uncommitted file by and takes another branch", [fresh?.branch, existsSync(join(copy, "loose.txt")), git(copy, "show", `${kept}:loose.txt`), git(copy, "rev-list", "--count", "agent/builder/42")], ["agent/builder/42-2", false, "3", "2"]);
  await run.end();

  const other = enter(owner(42, { agent: "a_2" }));
  check("another agent's folder for the same task is another one", (await other.folder()) === folder, false);
  await other.end();

  const first = enter(task);
  await first.folder();
  const order: string[] = [];
  const second = enter(owner(42, { run: "r_44" }));
  const waits = second.folder(new AbortController().signal, (by) => void order.push(String(by))).then(() => order.push("in"));
  await new Promise((resolve) => setTimeout(resolve, 200));
  check("a second run of the task waits for the folder", order.includes("in"), false);
  await first.end();
  await waits;
  await second.end();
  check("and has it once the first lets go", order.at(-1), "in");

  now += 400 * DAY;
  await clean(task, GONE);
  check("a deleted task's folder with commits on no server stays, and says why", [existsSync(folder), (await work.kept()).map((one) => one.why)], [true, ["shop holds commits that are on no server"]]);
  git(copy, "push", "--quiet", "origin", "--all");
  git(copy, "fetch", "--quiet", "origin");
  await clean(task, GONE);
  check("work put by holds it too, pushed branches or not", existsSync(folder), true);
  git(copy, "update-ref", "-d", kept);
  await work.clean(new Map(), none);
  check("a folder the server did not speak of stays", existsSync(folder), true);
  await clean(task, GONE, { busy: () => true, open: () => false });
  check("so does one something runs from", existsSync(folder), true);
  await clean(task, GONE);
  check("with all of it on the server it goes", existsSync(folder), false);

  const notes = owner(50);
  run = enter(notes);
  const desk = await run.folder();
  writeFileSync(join(desk, "report.md"), "a day's work");
  await run.end();
  now += 15 * DAY;
  await clean(notes, OPEN);
  check("files outside any repository are kept while the task is open", existsSync(join(desk, "report.md")), true);
  work = open(1);
  await clean(notes, OPEN);
  check("also when the machine is short of room", existsSync(join(desk, "report.md")), true);
  work = open();

  save(from, ".gitignore", ".env\nnode_modules/\ndist/\n");
  const [secret, built] = [owner(55), owner(56)];
  const at: string[] = [];
  for (const one of [secret, built]) {
    run = enter(one);
    at.push((await run.get(ask(), 60_000))!.path);
    await run.end();
  }
  writeFileSync(join(at[0]!, ".env"), "KEY=1");
  for (const dir of ["node_modules", "dist"]) {
    mkdirSync(join(at[1]!, dir));
    writeFileSync(join(at[1]!, dir, "x.js"), "x");
  }
  now += 15 * DAY;
  await clean(secret, GONE);
  await clean(built, GONE);
  check("a file git ignores and nothing would rebuild holds the folder, what a build made does not", [existsSync(join(at[0]!, ".env")), existsSync(at[1]!)], [true, false]);

  run = enter(owner(60));
  await run.get(ask(), 60_000);
  await run.end();
  const clone = join(home, "repos", readdirSync(join(home, "repos"))[0]!, "git");
  save(from, "later.txt", "l");
  // What a fetch killed half way leaves.
  for (const name of ["packed-refs.lock", "refs/heads/main.lock", "HEAD.lock"]) writeFileSync(join(clone, name), "");
  run = enter(owner(61));
  const after = await run.get(ask(), 60_000);
  check("a fetch that was killed does not keep the clone old for ever", [after?.old ?? null, after === null ? [] : readdirSync(after.path).includes("later.txt")], [null, true]);
  await run.end();
  const stuck = owner(62);
  run = enter(stuck);
  const held = await run.get(ask(), 60_000);
  await run.end();
  writeFileSync(join(held!.path, ".git", "index.lock"), "");
  run = enter(stuck);
  save(from, "last.txt", "l");
  check("nor a lock left in a copy keep the next run out", await said(run.get(ask(), 60_000)), "done");
  await run.end();
  check("nothing was warned of", warned, []);

  const names = (url: string): string | null => readAddress(url)?.name ?? null;
  check("one repository has one name however it is spelled", ["https://github.com/A/B.git", "git@github.com:a/b", "ssh://git@ssh.github.com:443/a/b.git", "https://me:pass@github.com/a/b/"].map(names), Array(4).fill("github.com/a/b"));
  check("what git would take for an order is no address", ["--upload-pack=x", "ext::sh -c x", "file:///etc", "https://-oProxy=x/a", "git@h:-x", "https://h/../x", "/etc", "a b"].map(names), Array(8).fill(null));
  check("a password is not kept in the copy", readAddress("https://me:pass@h.com/a/b")?.stored, "https://h.com/a/b");
  check("the folder's name is plain", basename(join("x", readAddress("https://h.com/a/..b..git")?.dir ?? "")).startsWith("."), false);
}
