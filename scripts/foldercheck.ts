#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { Folders, type FolderRequest, type FolderStay } from "../src/team/folders.js";
import { keepingPart } from "./foldercheck.keeping.js";
import { placesPart } from "./foldercheck.places.js";
import { sweepTmp, tmp } from "./tmp.js";

/** What a person has in their folder, committed or not, survives an agent working beside it: real git, no daemon. */

let failures = 0;
function check(name: string, got: unknown, want: unknown): void {
  if (JSON.stringify(got) === JSON.stringify(want)) return void process.stdout.write(`  ok    ${name}\n`);
  failures += 1;
  process.stdout.write(`  FAIL  ${name}\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}\n`);
}

const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
const git = (dir: string, ...args: string[]): string => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env: ENV, stdio: ["ignore", "pipe", "pipe"] }).trimEnd();
const quiet = (dir: string, ...args: string[]): string | null => {
  try {
    return git(dir, ...args);
  } catch {
    // No such ref, or whatever the case expects to be absent.
    return null;
  }
};

/** Everything a person could miss: files with modes and links, the index as bytes, stash, branch and head. */
function portrait(dir: string): string {
  const hash = createHash("sha256");
  const walk = (at: string, rel: string): void => {
    for (const name of readdirSync(at).sort()) {
      if (rel === "" && name === ".git") continue;
      const path = join(at, name);
      const stat = lstatSync(path);
      hash.update(`${rel}/${name} ${stat.mode} `);
      if (stat.isSymbolicLink()) hash.update(readlinkSync(path));
      else if (stat.isDirectory()) walk(path, `${rel}/${name}`);
      else hash.update(readFileSync(path));
    }
  };
  walk(dir, "");
  const common = git(dir, "rev-parse", "--absolute-git-dir");
  hash.update(existsSync(join(common, "index")) ? git(dir, "ls-files", "--stage", "--debug").replace(/^\s+(ctime|mtime|dev|uid|size).*$/gm, "") : "none");
  hash.update(git(dir, "stash", "list", "--format=%H"));
  hash.update(readFileSync(join(common, "HEAD")));
  hash.update(git(dir, "rev-parse", "HEAD"));
  return hash.digest("hex");
}

function repo(): string {
  const dir = realpathSync(tmp("folder-"));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.name", "Person");
  git(dir, "config", "user.email", "person@example.com");
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, ".gitignore"), "secret.env\nbuild/\n");
  writeFileSync(join(dir, "a.txt"), "one\ntwo\nthree\n");
  writeFileSync(join(dir, "src/b.txt"), "b\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "start");
  return dir;
}

let made = 0;
const ask = (path: string, more: Partial<FolderRequest> = {}): FolderRequest => ({ run: `r_${(made += 1)}`, path, mode: "worktree", agent: "Builder Bot!", conversation: "42", owner: "w/g/t", ...more });
const root = realpathSync(tmp("folder-root-"));
const warnings: string[] = [];
const limits = { untrackedFiles: 20, untrackedBytes: 64 * 1024, gitWaitMs: 3_000 };
const folders = Folders.open({ root, warn: (detail) => void warnings.push(detail), limits });
const open = (request: FolderRequest, signal = new AbortController().signal, onWait: (wait: { folder: string; by: string | null }) => void = () => {}): Promise<FolderStay> => folders.enter(request, { signal, onWait });
const refusal = (request: FolderRequest): Promise<unknown> => open(request).then((stay) => stay.leave({ clean: true }).then(() => "entered"), (error: { code?: string }) => error.code ?? String(error));
const done = { clean: true };
const branches = (dir: string): string[] => git(dir, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n").filter((one) => one !== "main");
const BRANCH = "agent/builder-bot/42";

async function refusals(): Promise<void> {
  const file = join(tmp("folder-file-"), "f");
  writeFileSync(file, "");
  check("a missing folder", await refusal(ask("/no/such/folder", { mode: "in_place" })), "folder_missing");
  for (const path of ["relative", file, "/", homedir(), "/usr", "/etc"]) check(`refused: ${path === file ? "a file" : path === homedir() ? "the home folder" : path}`, await refusal(ask(path, { mode: "in_place" })), "folder_refused");
  const link = join(tmp("folder-link-"), "home");
  symlinkSync(homedir(), link);
  check("refused: a link to the home folder", await refusal(ask(link, { mode: "in_place" })), "folder_refused");
  const closed = tmp("folder-closed-");
  chmodSync(closed, 0o500);
  check("refused: a folder that cannot be written", await refusal(ask(closed, { mode: "in_place" })), "folder_refused");
  chmodSync(closed, 0o700);
  check("a copy of what is no repository", await refusal(ask(tmp("folder-plain-"))), "not_a_repository");
  const empty = tmp("folder-empty-");
  git(empty, "init", "-q");
  check("a copy of a repository with no commit", await refusal(ask(empty)), "no_commits");
  const many = repo();
  for (let i = 0; i < 21; i += 1) writeFileSync(join(many, `u${i}`), "x");
  check("more new files than may be copied", await refusal(ask(many)), "cannot_copy");
  const big = repo();
  writeFileSync(join(big, "big"), "x".repeat(65 * 1024));
  check("new files larger than may be copied", await refusal(ask(big)), "cannot_copy");
  const linked = repo();
  symlinkSync("/etc/hosts", join(linked, "new-link"));
  check("a new link", await refusal(ask(linked)), "cannot_copy");
  check("a refusal leaves no branch and no copy", [branches(many), branches(linked), git(many, "worktree", "list").split("\n").length], [[], [], 1]);
}

async function inPlace(): Promise<void> {
  const dir = repo();
  appendFileSync(join(dir, "a.txt"), "mine\n");
  const before = portrait(dir);
  const first = await open(ask(dir, { mode: "in_place" }));
  check("the agent works in the folder itself", [realpathSync(first.cwd), portrait(dir) === before], [dir, true]);
  const alias = join(tmp("folder-alias-"), "same");
  symlinkSync(dir, alias);
  const waits: { folder: string; by: string | null }[] = [];
  let entered = false;
  const second = open(ask(alias, { mode: "in_place" }), undefined, (wait) => void waits.push(wait)).then((stay) => ((entered = true), stay));
  await new Promise((resolve) => setTimeout(resolve, 200));
  check("a second run waits, by another name of the folder too, and is told for whom", [entered, waits.length > 0, waits[0]?.folder.includes("/")], [false, true, false]);
  const away = new AbortController();
  const third = open(ask(dir, { mode: "in_place" }), away.signal).then(() => "entered", () => "left");
  const other = await open(ask(repo(), { mode: "in_place" }));
  check("another folder does not wait", typeof other.cwd, "string");
  await other.leave(done);
  away.abort(new Error("cancelled"));
  check("a waiting run can be called off", await third, "left");
  const handed = await first.leave(done);
  check("leaving changes nothing there", [handed, portrait(dir) === before], [{ branch: null, commits: 0, leftovers: null, kept: null, error: null }, true]);
  await (await second).leave(done);
  check("and lets the next one in", entered, true);
  const queue = await Promise.all([1, 2, 3].map(async () => {
    const stay = await open(ask(dir, { mode: "in_place" }));
    const alone = !existsSync(join(dir, "busy"));
    writeFileSync(join(dir, "busy"), "");
    await new Promise((resolve) => setTimeout(resolve, 30));
    rmSync(join(dir, "busy"));
    await stay.leave(done);
    return alone;
  }));
  check("three at once go one by one", queue, [true, true, true]);
}

/** Staged, changed on top of that, deleted, new, ignored, a mode and a stash. */
function messy(): string {
  const dir = repo();
  writeFileSync(join(dir, "stashed.txt"), "s\n");
  git(dir, "stash", "push", "-qu", "-m", "kept");
  writeFileSync(join(dir, "staged.txt"), "staged\n");
  git(dir, "add", "staged.txt");
  appendFileSync(join(dir, "staged.txt"), "and more\n");
  writeFileSync(join(dir, "a.txt"), "ONE\ntwo\nthree\n");
  rmSync(join(dir, "src/b.txt"));
  writeFileSync(join(dir, "new file.txt"), "new\n");
  chmodSync(join(dir, "new file.txt"), 0o755);
  writeFileSync(join(dir, "secret.env"), "KEY=1\n");
  return dir;
}

async function copies(): Promise<void> {
  const dir = messy();
  const before = portrait(dir);
  const stay = await open(ask(dir));
  const read = (name: string): string => readFileSync(join(stay.cwd, name), "utf8");
  check("taking a copy leaves the person's folder, index and stash as they were", portrait(dir) === before, true);
  check("the copy is elsewhere", [stay.cwd.startsWith(root), stay.notice], [true, null]);
  check("and holds what the person sees", [read("a.txt"), read("staged.txt"), read("new file.txt"), existsSync(join(stay.cwd, "src/b.txt"))], ["ONE\ntwo\nthree\n", "staged\nand more\n", "new\n", false]);
  check("modes too, ignored files not", [(lstatSync(join(stay.cwd, "new file.txt")).mode & 0o111) !== 0, existsSync(join(stay.cwd, "secret.env"))], [true, false]);
  writeFileSync(join(stay.cwd, "by-agent.txt"), "work\n");
  const handed = await stay.leave(done);
  check("uncommitted work is handed over on the agent's branch", [handed.branch, handed.commits, handed.kept, handed.error], [BRANCH, 1, null, null]);
  check("the branch holds it", git(dir, "show", `${BRANCH}:by-agent.txt`), "work");
  check("and what the agent did is told apart from what the person had", git(dir, "diff", "--name-only", `${BRANCH}~1`, BRANCH), "by-agent.txt");
  check("the person's folder is still as it was", portrait(dir) === before, true);
  check("the copy is gone, from disk and from git", [existsSync(stay.cwd), git(dir, "worktree", "list").split("\n").length], [false, 1]);
  check("the commit is in the person's name", git(dir, "log", "-1", "--format=%an", BRANCH), "Person");
  check("asked twice, leaving answers the same", await stay.leave(done), handed);

  // The next run goes on from there, with only what is new from the person.
  writeFileSync(join(dir, "later.txt"), "later\n");
  const mid = portrait(dir);
  const next = await open(ask(dir));
  check("the next run stands on its own earlier work and the person's newer", [existsSync(join(next.cwd, "by-agent.txt")), existsSync(join(next.cwd, "later.txt")), git(next.cwd, "rev-parse", "--abbrev-ref", "HEAD")], [true, true, BRANCH]);
  git(next.cwd, "config", "user.email");
  writeFileSync(join(next.cwd, "second.txt"), "2\n");
  git(next.cwd, "add", "second.txt");
  git(next.cwd, "-c", "user.name=Agent", "-c", "user.email=a@example.com", "commit", "-qm", "agent's own");
  writeFileSync(join(next.cwd, "scratch.txt"), "left lying\n");
  const own = await next.leave(done);
  check("with commits of its own only those are handed over", [own.branch, own.error, quiet(dir, "show", `${BRANCH}:second.txt`), quiet(dir, "show", `${BRANCH}:scratch.txt`)], [BRANCH, null, "2", null]);
  check("and the rest is kept in a hidden ref", [own.leftovers?.startsWith("refs/reemoat/leftovers/"), quiet(dir, "show", `${own.leftovers}:scratch.txt`)], [true, "left lying"]);
  check("the person's folder is as it was, again", portrait(dir) === mid, true);

  const idle = await open(ask(dir));
  const nothing = await idle.leave(done);
  check("a run that changed nothing keeps the earlier branch", [nothing.commits, nothing.error, branches(dir)], [0, null, [BRANCH]]);
  check("and the draft before it is still a draft, for the next", [nothing.leftovers, quiet(dir, "show", `${own.leftovers}:scratch.txt`)], [own.leftovers, "left lying"]);
  const fresh = await open(ask(dir, { conversation: "43", owner: "w/g/t2" }));
  const none = await fresh.leave(done);
  check("and one with no earlier branch leaves none", [none.branch, branches(dir)], [null, [BRANCH]]);

  // Merged by the person: it starts afresh.
  git(dir, "stash", "push", "-qu");
  git(dir, "merge", "-q", "--no-edit", BRANCH);
  const after = await open(ask(dir));
  writeFileSync(join(after.cwd, "after.txt"), "x\n");
  await after.leave(done);
  check("a branch the person merged begins again from theirs", quiet(dir, "merge-base", "main", BRANCH), git(dir, "rev-parse", "main"));
}

async function branchesOfOthers(): Promise<void> {
  const dir = repo();
  git(dir, "branch", BRANCH);
  const theirs = git(dir, "rev-parse", BRANCH);
  const stay = await open(ask(dir));
  writeFileSync(join(stay.cwd, "x"), "x");
  const handed = await stay.leave(done);
  check("a person's branch of the same name is not touched", [git(dir, "rev-parse", BRANCH), handed.branch !== BRANCH, handed.branch?.startsWith("agent/builder-bot/")], [theirs, true, true]);

  const two = repo();
  const one = await open(ask(two));
  writeFileSync(join(one.cwd, "one"), "1");
  const other = await open(ask(two));
  writeFileSync(join(other.cwd, "other"), "2");
  const [first, second] = [await one.leave(done), await other.leave(done)];
  check("two runs of one conversation at once do not share a branch", [first.error, second.error, first.branch !== second.branch, quiet(two, "show", `${first.branch}:one`), quiet(two, "show", `${second.branch}:other`)], [null, null, true, "1", "2"]);

  const crowd = repo();
  const before = portrait(crowd);
  const all = await Promise.all(Array.from({ length: 8 }, async (_, i) => {
    const each = await open(ask(crowd, { conversation: `c${i}`, owner: `w/g/${i}` }));
    writeFileSync(join(each.cwd, `f${i}`), String(i));
    return each.leave(done);
  }));
  check("eight at once in one repository all hand over", [all.map((each) => each.error), branches(crowd).length, portrait(crowd) === before], [Array.from({ length: 8 }, () => null), 8, true]);

  const sub = repo();
  const inside = await open(ask(join(sub, "src")));
  check("a folder inside a repository starts the agent inside the copy", [basename(inside.cwd), existsSync(join(inside.cwd, "b.txt"))], ["src", true]);
  await inside.leave(done);
}

async function conflicts(): Promise<void> {
  const dir = repo();
  const one = await open(ask(dir));
  writeFileSync(join(one.cwd, "a.txt"), "one\nAGENT\nthree\n");
  await one.leave(done);
  writeFileSync(join(dir, "a.txt"), "one\nPERSON\nthree\n");
  const before = portrait(dir);
  const two = await open(ask(dir));
  check("the same line changed by both: the agent is told to finish the merge", [typeof two.notice, readFileSync(join(two.cwd, "a.txt"), "utf8").includes("<<<<<<<")], ["string", true]);
  const tip = git(dir, "rev-parse", BRANCH);
  const unfinished = await two.leave(done);
  check("left unfinished, nothing is handed over and the copy stays", [unfinished.error?.code, typeof unfinished.kept, existsSync(unfinished.kept ?? "/none"), git(dir, "rev-parse", BRANCH) === tip, unfinished.error?.message.includes(String(unfinished.kept))], ["handover_failed", "string", true, true, true]);
  check("the person's side is untouched", portrait(dir) === before, true);
  const three = await open(ask(dir));
  check("and their change is offered again", [typeof three.notice, readFileSync(join(three.cwd, "a.txt"), "utf8").includes("PERSON")], ["string", true]);
  writeFileSync(join(three.cwd, "a.txt"), "one\nBOTH\nthree\n");
  git(three.cwd, "add", "a.txt");
  const settled = await three.leave(done);
  check("finished, it is handed over", [settled.error, quiet(dir, "show", `${settled.branch}:a.txt`)], [null, "one\nBOTH\nthree"]);
}

async function trouble(): Promise<void> {
  // Work an agent did elsewhere than on its branch.
  const dir = repo();
  const stray = await open(ask(dir));
  git(stray.cwd, "checkout", "-q", "--detach");
  writeFileSync(join(stray.cwd, "stray"), "s");
  git(stray.cwd, "add", "stray");
  git(stray.cwd, "-c", "user.name=A", "-c", "user.email=a@example.com", "commit", "-qm", "stray");
  check("work committed off the branch can be mended by the agent, and it is told how", typeof (await stray.mend()), "string");
  const lost = await stray.leave(done);
  check("unmended, it stays in the copy", [lost.error?.code, existsSync(join(lost.kept ?? "/none", "stray")) || existsSync(join(stray.cwd, "stray"))], ["handover_failed", true]);

  const squashed = await open(ask(dir, { conversation: "7", owner: "w/g/7" }));
  git(squashed.cwd, "checkout", "-q", "--orphan", "gone");
  git(squashed.cwd, "-c", "user.name=A", "-c", "user.email=a@example.com", "commit", "-qm", "rewritten");
  git(squashed.cwd, "branch", "-M", git(dir, "for-each-ref", "--format=%(refname:short)", "refs/heads/agent/builder-bot/7") || "agent/builder-bot/7");
  check("a branch without its base is not handed over", (await squashed.leave(done)).error?.code, "handover_failed");

  const unclean = await open(ask(dir, { conversation: "8", owner: "w/g/8" }));
  writeFileSync(join(unclean.cwd, "x"), "x");
  const kept = await unclean.leave({ clean: false });
  check("while something may still write there, the copy stays", [kept.error?.code, existsSync(join(unclean.cwd, "x"))], ["handover_failed", true]);

  // The person's own git set up to get in the way.
  const hard = repo();
  mkdirSync(join(hard, ".git/hooks"), { recursive: true });
  for (const hook of ["pre-commit", "commit-msg", "post-checkout", "reference-transaction"]) writeFileSync(join(hard, ".git/hooks", hook), `#!/bin/sh\ntouch "${hard}/hook-ran"\nexit 1\n`, { mode: 0o755 });
  git(hard, "config", "core.autocrlf", "input");
  git(hard, "config", "status.showUntrackedFiles", "no");
  git(hard, "config", "diff.noprefix", "true");
  git(hard, "config", "color.ui", "always");
  writeFileSync(join(hard, "новый файл.txt"), "u\n");
  const before = portrait(hard);
  process.env["GIT_DIR"] = "/nonexistent";
  process.env["GIT_INDEX_FILE"] = "/nonexistent-index";
  let handed;
  let had = false;
  try {
    const stay = await open(ask(hard));
    had = existsSync(join(stay.cwd, "новый файл.txt"));
    writeFileSync(join(stay.cwd, "w"), "w");
    handed = await stay.leave(done);
  } finally {
    delete process.env["GIT_DIR"];
    delete process.env["GIT_INDEX_FILE"];
  }
  check("hooks, odd settings and an inherited GIT_DIR do not get in", [had, handed.error, handed.commits, portrait(hard) === before, existsSync(join(hard, "hook-ran"))], [true, null, 1, true, false]);

  const lone = repo();
  git(lone, "config", "--unset", "user.name");
  git(lone, "config", "--unset", "user.email");
  const nameless = await open(ask(lone));
  writeFileSync(join(nameless.cwd, "n"), "n");
  check("a person without a name in git still gets the work", (await nameless.leave(done)).error, null);

  // A daemon that died in the middle.
  const dead = repo();
  const before2 = portrait(dead);
  const half = await open(ask(dead));
  writeFileSync(join(half.cwd, "unsaved"), "u");
  const again = Folders.open({ root, warn: (detail) => void warnings.push(detail), limits });
  const later = await again.enter(ask(dead), { signal: new AbortController().signal, onWait: () => {} });
  writeFileSync(join(later.cwd, "z"), "z");
  const survived = await later.leave(done);
  check("a new daemon works on beside a copy the old one left, and does not remove it", [survived.error, existsSync(join(half.cwd, "unsaved")), portrait(dead) === before2], [null, true, true]);
}

/** What a daemon that died left behind is handed over by the next one, or left alone. */
async function recovery(): Promise<void> {
  const place = realpathSync(tmp("folder-dead-"));
  const said: string[] = [];
  const fresh = (): Folders => Folders.open({ root: place, warn: (detail) => void said.push(detail), limits });
  const enter = (request: FolderRequest, by = fresh()): Promise<FolderStay> => by.enter(request, { signal: new AbortController().signal, onWait: () => {} });
  const copiesIn = (): string[] => readdirSync(place).filter((name) => !name.endsWith(".json")).sort();
  const records = (): string[] => readdirSync(place).filter((name) => name.endsWith(".json")).sort();

  const one = repo();
  writeFileSync(join(one, "a.txt"), "the person's own\n");
  const before = portrait(one);
  const cut = ask(one, { conversation: "cut", owner: "w/g/cut" });
  const stay = await enter(cut);
  check("a copy has a record beside it, for its owner alone", [records().length, lstatSync(join(place, records()[0] ?? "")).mode & 0o777], [1, 0o600]);
  writeFileSync(join(stay.cwd, "unsaved.txt"), "hours of work");
  const idle = ask(one, { conversation: "idle", owner: "w/g/idle" });
  await enter(idle);
  const first = await fresh().recover();
  check("work cut short reaches its branch", [first.handed.sort(), first.kept, quiet(one, "show", "agent/builder-bot/cut:unsaved.txt")], [[cut.run, idle.run].sort(), [], "hours of work"]);
  check("one where nothing was done leaves no branch", quiet(one, "rev-parse", "--verify", "-q", "refs/heads/agent/builder-bot/idle"), null);
  check("and the copies are gone, records and all, from git too", [copiesIn(), records(), git(one, "worktree", "list").split("\n").length], [[], [], 1]);
  check("the person's folder is as it was", portrait(one) === before, true);
  check("asked again it finds nothing", await fresh().recover(), { handed: [], kept: [], saved: [] });

  // The next run goes on from what was saved.
  const on = await enter(ask(one, { conversation: "cut", owner: "w/g/cut" }));
  check("the next run has that work", existsSync(join(on.cwd, "unsaved.txt")), true);
  await on.leave(done);

  // What cannot be handed over stays, and does not stop the others.
  const two = repo();
  const lostWork = ask(two, { conversation: "lost", owner: "w/g/lost" });
  const off = await enter(lostWork);
  git(off.cwd, "checkout", "-q", "--detach");
  writeFileSync(join(off.cwd, "elsewhere"), "work off the branch");
  git(off.cwd, "add", "-A");
  git(off.cwd, "-c", "user.name=a", "-c", "user.email=a@example.com", "commit", "-qm", "off");
  const three = repo();
  const homeless = ask(three, { conversation: "homeless", owner: "w/g/homeless" });
  const orphan = await enter(homeless);
  writeFileSync(join(orphan.cwd, "o"), "o");
  rmSync(three, { recursive: true, force: true });
  const fine = ask(two, { conversation: "fine", owner: "w/g/fine" });
  writeFileSync(join((await enter(fine)).cwd, "f"), "f");
  const second = await fresh().recover();
  check("what cannot be handed over is kept, the rest is not held up", [second.handed, second.kept.sort()], [[fine.run], [homeless.run, lostWork.run].sort()]);
  check("with everything in it", [readFileSync(join(off.cwd, "elsewhere"), "utf8"), readFileSync(join(orphan.cwd, "o"), "utf8")], ["work off the branch", "o"]);

  // Records that lie, and folders nobody knows.
  const outside = realpathSync(tmp("folder-outside-"));
  writeFileSync(join(outside, "precious"), "p");
  const known = records()[0] ?? "";
  const lie = JSON.stringify(JSON.parse(readFileSync(join(place, known), "utf8")), (key, value) => (key === "dir" || key === "cwd" ? outside : value));
  writeFileSync(join(place, "0000000000000000.json"), lie);
  writeFileSync(join(place, "1111111111111111.json"), "{ not json");
  mkdirSync(join(place, "2222222222222222"));
  writeFileSync(join(place, "2222222222222222", "stranger"), "s");
  const warned = said.length;
  await fresh().recover();
  check("a record pointing elsewhere removes nothing there", readFileSync(join(outside, "precious"), "utf8"), "p");
  check("a folder with no record is left, and spoken of", [existsSync(join(place, "2222222222222222", "stranger")), said.slice(warned).some((line) => line.includes("2222222222222222"))], [true, true]);

  // One in use is not the dead one's.
  const busy = fresh();
  const mine = await enter(ask(two, { conversation: "busy", owner: "w/g/busy" }), busy);
  writeFileSync(join(mine.cwd, "b"), "b");
  const third = await busy.recover();
  check("a copy at work here is not taken", [existsSync(join(mine.cwd, "b")), third.handed], [true, []]);
  check("and is handed over in its own time", (await mine.leave(done)).commits, 1);
}

const PARTS: Record<string, () => Promise<void>> = { refusals, "in-place": inPlace, copies, "branches-of-others": branchesOfOthers, conflicts, trouble, recovery, places: () => placesPart(check), keeping: () => keepingPart(check) };
const wanted = process.argv.slice(2);
await Promise.all(
  Object.entries(PARTS)
    .filter(([name]) => wanted.length === 0 || wanted.includes(name))
    .map(async ([name, part]) => {
      try {
        await part();
      } catch (error) {
        failures += 1;
        process.stdout.write(`  FAIL  ${name} threw: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
      }
    }),
);
sweepTmp();
process.stdout.write(failures === 0 ? "\nfoldercheck: all passed\n" : `\nfoldercheck: ${failures} failed\n`);
process.exit(failures === 0 ? 0 : 1);
