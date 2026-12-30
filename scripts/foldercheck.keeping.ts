import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { TeamFolderNotice, TeamPlace } from "@reemoat/protocol";
import { placeKey, Work, type PlaceOwner, type TaskPlace, type Tell } from "../src/team/places/work.js";
import { tmp } from "./tmp.js";

/** What a machine keeps of a task's folder and for how long, and a clone without old contents. */
export async function keepingPart(check: (name: string, got: unknown, want: unknown) => void): Promise<void> {
  process.stdout.write("\nwhat is kept of a task's folder\n");
  const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@b.c", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@b.c" };
  const git = (dir: string, ...args: string[]): string => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env: ENV, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }).trimEnd();
  const HOUR = 60 * 60_000;
  const DAY = 24 * HOUR;
  let now = Date.now();
  const home = tmp("keeping-");
  const origin = (name: string): string => {
    const dir = join(tmp("keeping-origin-"), name);
    mkdirSync(dir);
    git(dir, "init", "--quiet", "-b", "main");
    return dir;
  };
  const save = (dir: string, files: Record<string, string>): void => {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(join(dir, name, ".."), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    git(dir, "add", "-A", "-f");
    git(dir, "commit", "--quiet", "-m", "x");
  };
  const from = origin("shop");
  save(from, { "one.txt": "1", ".gitignore": "node_modules\ndist/\ntarget/\n", "pkg/target/tracked.txt": "t" });
  const warned: string[] = [];
  const open = (more: object = {}): Work => Work.open({ home, local: true, now: () => now, warn: (detail) => void warned.push(detail), ...more });
  let work = open();
  const owner = (number: number, change: Partial<PlaceOwner> = {}): PlaceOwner => ({ workspace: "w_1", agent: "a_1", kind: "task", id: `t_${number}`, number, run: `r_${number}`, ...change });
  const url = (dir: string): string => `file://${dir}`;
  const enter = (one: PlaceOwner, repo = from): TaskPlace => work.place(one, { repositories: [{ url: url(repo), told: true }], agentName: "Builder", env: () => ENV as Record<string, string>, https: () => null, hide: (text) => text });
  const take = async (run: TaskPlace, repo = from): Promise<string> => (await run.get({ url: url(repo), ref: null, folders: null, fresh: false }, 60_000))!.path;
  const none = { busy: (_dir: string): boolean => false, open: (_dir: string): boolean => false };
  const clean = (one: PlaceOwner, place: TeamPlace, tell?: Tell, checks = none): Promise<void> => work.clean(new Map([[placeKey({ agent: one.agent, kind: one.kind, id: one.id }), place]]), checks, tell);
  const OPEN: TeamPlace = { open: true, since: null, gone: false };
  const closed = (since: number): TeamPlace => ({ open: false, since, gone: false });

  // The words, and the folder they name.
  const kept = join(tmp("keeping-kept-"), "files");
  work = open({ keep: kept });
  const wordsOf = async (one: PlaceOwner): Promise<string> => {
    const run = enter(one);
    const folder = await run.folder();
    const words = (await run.told(true, folder)).split("\n")[0]!;
    await run.end();
    return words;
  };
  check("a task's run is told how long its folder stands and where big files go", await wordsOf(owner(1)),
    `Your working folder is this task's own folder: it stays between runs and is removed after the task is closed. Only where the files themselves are what the person asked for and are over 100 MB, put them in ${kept}.`);
  check("the kept folder is made, for its owner alone", statSync(kept).mode & 0o777, 0o700);
  check("a chat's and a document's are not told of it", [await wordsOf(owner(2, { kind: "chat" })), await wordsOf(owner(3, { kind: "doc" }))], ["Your working folder is this chat's own folder: it stays between runs.", "Your working folder is this document's own folder: it stays between runs."]);
  const refused: (string | null)[] = [];
  for (const keep of [join(home, "work"), join(home, "work", "x"), home, "/", "files", "~"]) refused.push(await open({ keep }).keptFolder());
  check("a kept folder that is, holds or lies in a cleaned one is none, nor is a path that is not whole", [refused, warned.length], [Array(6).fill(null), 6]);
  check("~/ is the daemon's home", (open({ keep: "~/.reemoat-foldercheck-never-made" }) as unknown as { keep: string }).keep, join(homedir(), ".reemoat-foldercheck-never-made"));
  warned.length = 0;
  work = open({ keep: kept });

  // Dependencies and builds.
  const build = owner(10);
  let run = enter(build);
  const desk = await run.folder();
  const copy = await take(run);
  const put = (dir: string, name = "x.js"): void => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), "x");
  };
  const outside = tmp("keeping-outside-");
  put(outside);
  const made = { deps: join(copy, "node_modules"), nested: join(copy, "pkg", "node_modules"), ignored: join(copy, "dist"), shown: join(copy, "build"), tracked: join(copy, "pkg", "target"), loose: join(desk, "node_modules"), repo: join(copy, "sub", "node_modules") };
  for (const dir of [made.deps, made.nested, made.ignored, made.shown, made.loose, made.repo]) put(dir);
  mkdirSync(join(made.repo, "own"));
  git(join(made.repo, "own"), "init", "--quiet");
  symlinkSync(outside, join(copy, ".venv"));
  await run.end();
  const there = (): string[] => Object.entries(made).filter(([, dir]) => existsSync(dir)).map(([name]) => name);
  now += 11 * HOUR;
  await clean(build, OPEN);
  check("nothing goes in the first 12 hours", there().length, 7);
  now += 2 * HOUR;
  await clean(build, OPEN, undefined, { busy: (dir: string) => dir === copy, open: () => false });
  check("nor while something runs from the copy", there().length, 7);
  await clean(build, OPEN);
  check("then what an install or a build makes again goes, task open or not", there(), ["shown", "tracked", "loose", "repo"]);
  check("a link stays, and what it leads to", [lstatSync(join(copy, ".venv")).isSymbolicLink(), existsSync(join(outside, "x.js"))], [true, true]);
  check("the rest of the copy is as it was", git(copy, "status", "--porcelain", "--untracked-files=no"), "");
  put(made.deps);
  now += DAY;
  await clean(build, OPEN);
  check("once for each run", existsSync(made.deps), true);
  run = enter({ ...build, run: "r_10b" });
  await run.folder();
  await run.end();
  now += 13 * HOUR;
  await work.clean(new Map(), none);
  check("and again after the next, asked about or not", existsSync(made.deps), false);

  // Loose files of a closed task.
  const told: TeamFolderNotice[] = [];
  const answers = (stands: boolean | null): Tell => async (notice) => {
    told.push(notice);
    return stands;
  };
  const leave = async (one: PlaceOwner): Promise<string> => {
    const place = enter(one);
    const folder = await place.folder();
    for (let n = 1; n <= 7; n += 1) writeFileSync(join(folder, `f${n}.txt`), "x".repeat(n * 10_000));
    await place.end();
    return folder;
  };
  const task = owner(20);
  const left = await leave(task);
  const since = now;
  now += 2 * DAY;
  await clean(task, OPEN, answers(true));
  check("an open task's files are nobody's business", told.length, 0);
  await clean(task, closed(since), answers(null));
  now += 100 * DAY;
  await clean(task, closed(since), answers(null));
  await clean(task, closed(since), answers(false));
  await clean(task, closed(since));
  check("with no word from the server, or a no, they stay for ever", existsSync(left), true);
  told.length = 0;
  await clean(task, closed(since), answers(true));
  check("the task is told of the five largest, how many and what all weigh", [told.length, told[0]?.files.map((one) => one.name), told[0]?.count, (told[0]?.bytes ?? 0) >= 280_000, told[0]?.run], [1, ["f7.txt", "f6.txt", "f5.txt", "f4.txt", "f3.txt"], 7, true, "r_20"]);
  now += 13 * DAY;
  await clean(task, closed(since), answers(true));
  check("they stand for the 14 days, told once", [existsSync(left), told.length], [true, 1]);
  work = open({ quotaBytes: 1 });
  await clean(task, closed(since), answers(true));
  check("short of room or not", existsSync(left), true);
  work = open();
  await clean(task, OPEN, answers(true));
  now += 2 * DAY;
  await clean(task, closed(now - 26 * HOUR), answers(true));
  check("a task opened again and closed is told anew", [existsSync(left), told.length], [true, 2]);
  const again = now - 26 * HOUR;
  now += 10 * DAY;
  run = enter({ ...task, run: "r_20b" });
  await run.folder();
  await run.end();
  now += 5 * DAY;
  await clean(task, closed(again), answers(true));
  check("a run in between forgets it", [existsSync(left), told.length, told.at(-1)?.run], [true, 3, "r_20b"]);
  now += 14 * DAY + HOUR;
  await clean(task, closed(again), answers(true), { busy: () => true, open: () => false });
  check("at the end it is looked at again: something runs from it", existsSync(left), true);
  await clean(task, closed(again), answers(true));
  check("then the folder goes", [existsSync(left), told.length], [false, 3]);

  const mixed = owner(21);
  const both = await leave(mixed);
  run = enter(mixed);
  await run.folder();
  save(await take(run), { "work.txt": "w" });
  await run.end();
  now += 2 * DAY;
  told.length = 0;
  for (const at of [now - DAY - HOUR, now - DAY - HOUR]) {
    await clean(mixed, closed(at), answers(true));
    now += 20 * DAY;
  }
  check("work on no server holds the folder whatever its age, and no day is named", [existsSync(both), told.length], [true, 0]);

  // A clone without old contents.
  const long = origin("long");
  git(long, "config", "uploadpack.allowFilter", "true");
  const noise = (seed: number): string => Array.from({ length: 6_000 }, (_, at) => ((at * 2_654_435_761 + seed * 97_531) >>> 0).toString(36)).join("");
  for (let n = 1; n <= 12; n += 1) save(long, { "big.txt": noise(n), "small.txt": `${n}` });
  const missing = (dir: string): number => git(dir, "rev-list", "--objects", "--all", "--missing=print").split("\n").filter((line) => line.startsWith("?")).length;
  run = enter(owner(30), long);
  const part = await take(run, long);
  check("a new copy has the files of now and none of the old ones", [git(part, "show", "HEAD:small.txt"), git(part, "status", "--porcelain"), missing(part)], ["12", "", 22]);
  await run.end();
  const away = `${long}-away`;
  renameSync(long, away);
  run = enter(owner(31), long);
  const second = await take(run, long);
  check("the next copy asks the server for no contents", [git(second, "show", "HEAD:small.txt"), missing(second)], ["12", 22]);
  await run.report();
  await run.end();
  const quiet = owner(31);
  now += 2 * DAY;
  await clean(quiet, closed(now - DAY - HOUR), answers(true));
  check("a copy is cleaned with its server out of reach", existsSync(second), false);
  renameSync(away, long);
  check("the old ones come when asked for", [git(part, "log", "-p", "--format=%s", "--", "small.txt").includes("-1\n"), git(part, "show", "HEAD~9:small.txt")], [true, "3"]);
  save(long, { "big.txt": noise(13), "small.txt": "13" });
  run = enter(owner(30, { run: "r_30b" }), long);
  await take(run, long);
  check("a copy taken again has the news", git(part, "show", "origin/main:small.txt"), "13");
  await run.end();
  rmSync(part, { recursive: true, force: true });
  const plain = origin("plain");
  save(plain, { "small.txt": "1" });
  save(plain, { "small.txt": "2" });
  run = enter(owner(32), plain);
  check("from a server that takes no filter all of it comes", missing(await take(run, plain)), 0);
  await run.end();
  check("nothing was warned of", warned, []);
}
