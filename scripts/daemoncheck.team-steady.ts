import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { TeamClaimedRun, TeamMachineMessage } from "@reemoat/protocol";

import { MemoryEventStore } from "../src/events.js";
import { SessionRegistry } from "../src/registry.js";
import { openStores } from "../src/store/sqlite.js";
import { Disk } from "../src/team/disk.js";
import { Folders, type FolderStay } from "../src/team/folders.js";
import { TeamRunner, type TeamRunnerOptions } from "../src/team/runner.js";
import { check } from "./daemoncheck.env.js";
import { fakeRuntime } from "./fakecli.runtime.js";
import { tmp } from "./tmp.js";

process.stdout.write("\nwhat a team run keeps when something fails\n");

const GIB = 1024 ** 3;
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
async function until(read: () => unknown, ms = 15_000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await pause(20)) if (read()) return true;
  return false;
}

{
  let space = { free: 50 * GIB, total: 1000 * GIB };
  let cleaned = 0;
  const disk = Disk.start({ paths: ["/a"], space: () => space, onLow: () => void (cleaned += 1) });
  const at = (free: number, total = 1000 * GIB): [boolean, number] => {
    space = { free, total };
    disk.look();
    return [disk.held, cleaned];
  };
  check("a disk with room is left alone", [disk.held, cleaned], [false, 0]);
  check("a low one is cleaned at once, and takes work", at(20 * GIB), [false, 1]);
  check("a full one takes none", at(4 * GIB), [true, 2]);
  check("nor just above the line", at(5.5 * GIB), [true, 2]);
  check("a quarter above it, it does", at(7 * GIB), [false, 2]);
  check("a small computer is measured by its own size", at(2 * GIB, 20 * GIB)[0], false);
  disk.close();
}

const git = (dir: string, ...args: string[]): string => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" });
{
  const repo = tmp("steady-repo-");
  git(repo, "init", "-q", "-b", "main");
  writeFileSync(join(repo, "a.txt"), "one\n");
  writeFileSync(join(repo, "b.txt"), "one\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "first");
  const root = tmp("steady-copies-");
  const enter = (folders: Folders, run: string, task = "t"): Promise<FolderStay> =>
    folders.enter({ run, path: repo, mode: "worktree", agent: "Max", conversation: task, owner: `g/${task}`, attempt: 1 }, { signal: new AbortController().signal, onWait: () => {} });
  const lose = async (run: string, task?: string) => {
    const stay = await enter(Folders.open({ root }), run, task);
    writeFileSync(join(stay.cwd, "done.txt"), "committed\n");
    git(stay.cwd, "add", "-A");
    git(stay.cwd, "commit", "-qm", "part");
    writeFileSync(join(stay.cwd, "a.txt"), "half\n");
    writeFileSync(join(stay.cwd, "new.txt"), "begun\n");
    // The daemon that had the copy is gone, and nothing was handed over.
    const next = Folders.open({ root });
    return { next, found: await next.recover() };
  };
  const { next, found } = await lose("r_1");
  check("what a dead daemon left is named by its run", [found.saved.length, found.saved[0]?.run, found.saved[0]?.handover.commits, found.saved[0]?.handover.leftovers !== null], [1, "r_1", 1, true]);
  const again = await enter(next, "r_2");
  const text = (file: string): string | null => (existsSync(join(again.cwd, file)) ? readFileSync(join(again.cwd, file), "utf8") : null);
  check("the next run has the commit and what was not committed", [text("done.txt"), text("a.txt"), text("new.txt")], ["committed\n", "half\n", "begun\n"]);
  check("still not committed, and is told", [git(again.cwd, "status", "--porcelain").trim().split("\n").length, /not committed/.test(again.notice ?? "")], [2, true]);
  check("the person's own folder is as it was", [readFileSync(join(repo, "a.txt"), "utf8"), git(repo, "status", "--porcelain")], ["one\n", ""]);
  await again.leave({ clean: true });

  const other = await lose("r_3", "u");
  writeFileSync(join(repo, "a.txt"), "the person's\n");
  git(repo, "commit", "-qam", "person");
  const clash = await enter(other.next, "r_4", "u");
  check("nothing goes over what the person changed since", readFileSync(join(clash.cwd, "a.txt"), "utf8"), "the person's\n");
  const ref = /refs\/reemoat\/leftovers\/\S+?(?=[;.\s])/.exec(clash.notice ?? "")?.[0] ?? "";
  check("and the agent is told where its work is", [ref !== "", ref === "" ? "" : git(repo, "show", `${ref}:a.txt`)], [true, "half\n"]);
  await clash.leave({ clean: true });
}

const cwd = tmp("steady-cwd-");
const claimed = (run: string, prompt: string, more: Partial<TeamClaimedRun> = {}): TeamClaimedRun => ({
  run, attempt: 1, prompt, cwd, mode: "in_place", harness: "claude", instructions: "", resume: null, token: "rt_steady_token", workspace: "w_1", task: { id: "t_1", number: 1, title: "a task" }, agent: { id: "g_1", name: "helper" }, ...more,
});
type Finished = Extract<TeamMachineMessage, { type: "run_finished" }>;
const made: { runner: TeamRunner; registry: SessionRegistry }[] = [];
function daemon(options: Partial<TeamRunnerOptions> = {}, log: ConstructorParameters<typeof SessionRegistry>[0] = new MemoryEventStore()) {
  const registry = new SessionRegistry(log, null, { worktreeRoot: tmp("steady-wt-"), branchPrefix: "reemoat", defaultMode: "never" }, fakeRuntime(), null);
  const runner = new TeamRunner({ registry, folders: Folders.open({ root: tmp("steady-own-") }), onWarning: () => {}, ...options });
  made.push({ runner, registry });
  const heard: TeamMachineMessage[] = [];
  const end = async (run: string): Promise<Finished | undefined> => {
    const found = (): Finished | undefined => heard.find((one): one is Finished => one.type === "run_finished" && one.run === run);
    await until(() => {
      for (const message of runner.outbox()) {
        heard.push(message);
        if ("id" in message) runner.ack(message.id);
      }
      return found();
    });
    return found();
  };
  return { runner, registry, end };
}

{
  const path = join(tmp("steady-db-"), "d.db");
  const stores = openStores({ path, instanceId: "i_steady" });
  const { runner, end } = daemon({}, stores.events);
  const side = new DatabaseSync(path);
  side.exec("CREATE TRIGGER full BEFORE INSERT ON events WHEN NEW.payload LIKE '%\"turn_end\"%' BEGIN SELECT RAISE(FAIL, 'database or disk is full'); END");
  runner.take(claimed("r_full", "say something"));
  const done = await end("r_full");
  check("a turn whose end could not be stored is a good turn, with its answer", [done?.outcome, (done?.text ?? "") !== "", done?.error ?? null], ["succeeded", true, null]);
  side.close();
}

{
  const at = Date.now() + 3_600_000;
  const { runner, end } = daemon({ quota: () => Promise.resolve(at) });
  runner.take(claimed("r_quota", "fake:rejected:billing_error"));
  const told = (await end("r_quota"))?.error as { code: string; retryAt?: number } | undefined;
  check("a used-up plan is told with when it resets", [told?.code, told?.retryAt], ["provider_quota", at]);
  const slow = daemon({ quota: () => new Promise(() => {}), resetWaitMs: 200 });
  slow.runner.take(claimed("r_slow", "fake:rejected:billing_error"));
  const unknown = (await slow.end("r_slow"))?.error as { code: string; retryAt?: number } | undefined;
  check("where that is not known in time, without", [unknown?.code, unknown !== undefined && "retryAt" in unknown], ["provider_quota", false]);
}

{
  let mending = false;
  const nothing = { branch: null, commits: 0, leftovers: null, kept: null, error: null };
  const real = Folders.open({ root: tmp("steady-mend-") });
  const folders = new Proxy(real, {
    get: (target, key) => {
      if (key === "enter") {
        return (): Promise<FolderStay> => Promise.resolve({ cwd, root: cwd, notice: null, origin: null, leave: () => Promise.resolve(nothing), mend: () => ((mending = true), Promise.resolve("fake:deaf")) });
      }
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const { runner, end } = daemon({ folders });
  runner.take(claimed("r_mend", "say something"));
  await until(() => mending);
  await pause(300);
  await runner.close();
  const done = await end("r_mend");
  check("stopped while its branch was put right, a run that was done is done", [done?.outcome, done?.error ?? null], ["succeeded", null]);
  const { runner: going, end: cut } = daemon();
  going.take(claimed("r_cut", "fake:deaf"));
  await pause(1_500);
  await going.close();
  check("stopped in its turn it was cut off", (await cut("r_cut"))?.error?.code, "daemon_shutdown");
}

for (const { runner } of made) await runner.close();
