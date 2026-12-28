import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import type { TeamClaimedRun, TeamMachineMessage } from "@reemoat/protocol";

import { MemoryEventStore } from "../src/events.js";
import { parseGitVersion } from "../src/git.js";
import { SessionRegistry } from "../src/registry.js";
import { openStores } from "../src/store/sqlite.js";
import { Folders } from "../src/team/folders.js";
import { gitVersion, readsRunConfig } from "../src/team/github.js";
import { Given } from "../src/team/given.js";
import { TeamRunner } from "../src/team/runner.js";
import { TeamDesk } from "../src/team/tools.js";
import { check } from "./daemoncheck.env.js";
import { fakeRuntime } from "./fakecli.runtime.js";
import { tmp } from "./tmp.js";

process.stdout.write("\na run at work on GitHub as the App\n");

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const KEYS = ["ghs_first_0a1b2c3d4e5f60718293a4b5c6d7e8f9", "ghs_second_0a1b2c3d4e5f60718293a4b5c6d7e8", "ghs_third_0a1b2c3d4e5f60718293a4b5c6d7e8f"] as const;
const BOT = { name: "acme-app[bot]", email: "555+acme-app[bot]@users.noreply.github.com" };

let asks = 0;
let reply: () => [number, unknown] = () => [200, { bot: BOT, grants: [] }];
const server = createServer((request, response) => {
  request.resume().on("end", () => {
    const [status, body] = (request.url ?? "").endsWith("/github") ? ((asks += 1), reply()) : [404, {}];
    response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

// A person whose own git answers for GitHub, and who sends every address there over ssh.
const home = join(tmp("daemoncheck-github-home-"), "a person's");
mkdirSync(home, { recursive: true });
const own = join(home, "gitconfig");
writeFileSync(own, '[user]\n\tname = Person\n\temail = person@example.com\n[credential]\n\thelper = "!f() { echo username=PERSON; echo password=x; }; f"\n[url "git@github.com:"]\n\tinsteadOf = https://github.com/\n');
const before = { global: process.env["GIT_CONFIG_GLOBAL"], system: process.env["GIT_CONFIG_SYSTEM"], gh: process.env["GH_TOKEN"] };
process.env["GIT_CONFIG_GLOBAL"] = own;
process.env["GIT_CONFIG_SYSTEM"] = "/dev/null";
process.env["GH_TOKEN"] = "gho_the_persons_own_key_0123456789";

const cwd = tmp("daemoncheck-github-cwd-");
execFileSync("git", ["init", "-q", cwd]);
execFileSync("git", ["-C", cwd, "remote", "add", "origin", "git@github.com:acme/shop"]);
execFileSync("git", ["-C", cwd, "remote", "add", "away", "git@github.com:other/none.git"]);

const root = join(tmp("daemoncheck-github-given-"), "it's here");
const stores = openStores({ path: join(tmp("daemoncheck-github-data-"), "daemon.sqlite"), instanceId: "i_github" });
const registry = new SessionRegistry(new MemoryEventStore(), stores.sessions, { worktreeRoot: tmp("daemoncheck-github-wt-"), branchPrefix: "reemoat", defaultMode: "never" }, fakeRuntime(), null);
const desk = TeamDesk.open({ url, files: tmp("daemoncheck-github-files-") });
const warnings: string[] = [];
let ahead = 0;
const runner = new TeamRunner({
  registry,
  tools: desk,
  given: Given.open({ root }),
  folders: Folders.open({ root: tmp("daemoncheck-github-copies-") }),
  clock: () => Date.now() + ahead,
  onWarning: (detail) => void warnings.push(detail),
});

interface Done {
  text: string;
  not: string[];
  session: string;
  all: string;
}

let count = 0;
async function run(command: string, more: Partial<TeamClaimedRun> = {}, meanwhile?: (folder: string) => Promise<void>): Promise<Done> {
  const id = `r_gh${++count}`;
  runner.take({
    run: id,
    attempt: 1,
    prompt: command.startsWith("fake:") ? command : `fake:sh:${Buffer.from(command).toString("base64")}`,
    cwd,
    mode: "in_place",
    harness: "claude",
    instructions: "",
    resume: null,
    token: `rt_${id}_${"q".repeat(20)}`,
    workspace: "w_7",
    task: { id: "t_1", number: 1, title: "a task" },
    agent: { id: "g_1", name: "helper" },
    github: true,
    ...more,
  });
  const messages: TeamMachineMessage[] = [];
  let session = "";
  let not: string[] = [];
  for (const end = Date.now() + 40_000; Date.now() < end; await pause(20)) {
    for (const message of runner.outbox()) {
      messages.push(message);
      if (message.type === "run_started") {
        session = message.session;
        not = (message.given?.not ?? []).map((one) => `${one.name}: ${one.why}`);
        if (meanwhile !== undefined) void meanwhile(join(root, id));
      }
      if (message.type === "hello" || message.type === "claim" || message.type === "agents") continue;
      runner.ack(message.id);
      if (message.type === "run_finished") return { text: message.text, not, session, all: JSON.stringify(messages) };
    }
  }
  throw new Error(`${id} did not finish`);
}

const later = (ms: number): number => Date.now() + ahead + ms;
const granted = (token: string, repositories = ["Acme/Shop"], ms = 3_600_000): [number, unknown] => [200, { bot: BOT, grants: [{ token, expiresAt: later(ms), repositories }] }];
const who = (path: string): string => `printf 'protocol=https\\nhost=github.com\\npath=${path}\\n\\n' | git credential fill | grep '^username'`;

check(
  "a git that reads no such file is told from one that does",
  ["2.31.0", "2.31.9", "2.32.0", "2.39.5", "3.0.0"].map((said) => readsRunConfig(parseGitVersion(`git version ${said}`))),
  [false, false, true, true, true],
);
if (readsRunConfig(await gitVersion())) {
  reply = () => granted(KEYS[0]);
  const told = await run([who("Acme/Shop.git"), who("Acme/Shop"), who("other/none.git"), "git remote get-url origin", "git remote get-url --push origin", "git remote get-url away", "git ls-remote --get-url https://github.com/Acme/Shop.git", "git config user.name", "echo $GIT_AUTHOR_NAME, $GIT_COMMITTER_EMAIL", 'echo "gh=[$GH_TOKEN][$GITHUB_TOKEN]"'].join("; "));
  check("git takes the App's key for the run's repository and the person's for the rest, whatever their own settings rewrite", told.text.trim().split("\n"), [
    "username=x-access-token",
    "username=x-access-token",
    "username=PERSON",
    "https://github.com/Acme/Shop",
    "https://github.com/Acme/Shop",
    "git@github.com:other/none.git",
    "https://github.com/Acme/Shop.git",
    "Person",
    `${BOT.name}, ${BOT.email}`,
    "gh=[][]",
  ]);
  check("the person's own repository settings are as they were", execFileSync("git", ["-C", cwd, "config", "--local", "--list"], { encoding: "utf8" }).includes("x-access-token"), false);
  check("and the files are gone with the run", readdirSync(root), []);

  const leak = await run("git credential fill <<E\nprotocol=https\nhost=github.com\npath=Acme/Shop\n\nE\ncat \"$GH_CONFIG_DIR/hosts.yml\"");
  check("a printed key is hidden from the server and from the machine's own log", [leak.all.includes(KEYS[0]), leak.text.includes("x-access-token"), JSON.stringify(registry.get(leak.session)?.log.read(0, 10_000, 8 * 1024 * 1024) ?? "").includes(KEYS[0])], [false, true, false]);

  const signed = await run("echo $GIT_AUTHOR_NAME, $GIT_AUTHOR_EMAIL", { author: { name: "Ann", email: "ann@example.com" } });
  check("whoever started it stays the author where they gave a name", signed.text.trim(), "Ann, ann@example.com");
  const mine = await run('echo "$GH_TOKEN"', { settings: { env: { GH_TOKEN: "own" }, args: [], model: null, effort: null } } as Partial<TeamClaimedRun>);
  check("what the agent's own settings name is left to them", mine.text.trim(), "own");

  if (spawnSync("gh", ["--version"]).status === 0) check("gh takes it too", (await run('test "$(gh auth token)" = "$(cat "$(dirname "$GH_CONFIG_DIR")"/token-0)" && echo same')).text.trim(), "same");

  let laid: number[] = [];
  let [round, fresh] = [0, ""];
  const gate = join(tmp("daemoncheck-github-gate-"), "go");
  reply = () => granted(round++ === 0 ? KEYS[1] : KEYS[2], ["Acme/Shop"], round === 1 ? 11 * 60_000 : 3_600_000);
  const long = await run(`fake:hold:${gate}`, {}, async (folder) => {
    const file = join(folder, "github", "token-0");
    laid = [folder, join(folder, "github"), file].map((path) => (existsSync(path) ? statSync(path).mode & 0o077 : -1));
    ahead += 2 * 60_000;
    for (const end = Date.now() + 38_000; Date.now() < end; await pause(200)) if ((fresh = readFileSync(file, "utf8").trim()) === KEYS[2]) break;
    writeFileSync(gate, "");
  });
  check("what is written is its owner's alone", laid, [0, 0, 0]);
  check("ten minutes before a key ends the next lies in its place", [fresh === KEYS[2], long.all.includes("ghs_")], [true, false]);

  reply = () => [200, { bot: BOT, grants: [] }];
  check("nothing given, the machine's git is used and nothing is said", [(await run(`${who("Acme/Shop.git")}; echo $GIT_CONFIG_GLOBAL`)).text.trim().split("\n"), (await run("echo x")).not], [["username=PERSON", own], []]);
  reply = () => [502, { error: { code: "git_unavailable", message: "x" } }];
  const cut = await run(who("Acme/Shop.git"));
  check("GitHub silent, the run goes on by the machine's git and says so", [cut.text.trim(), cut.not], ["username=PERSON", ["GitHub: github_unavailable"]]);
} else {
  reply = () => granted(KEYS[0]);
  const old = await run(`git --version; echo "[$GH_CONFIG_DIR]"`);
  check("a git too old to be told keeps the machine's own, asks for no key and says so", [old.text.includes("[]"), old.not, asks], [true, ["GitHub: git_too_old"], 0]);
}
const calls = asks;
await run("echo x", { github: undefined } as Partial<TeamClaimedRun>);
check("a run that was told nothing of GitHub asks nothing", asks, calls);
check("no key is in a warning", warnings.filter((one) => one.includes("ghs_")), []);

for (const [name, value] of [["GIT_CONFIG_GLOBAL", before.global], ["GIT_CONFIG_SYSTEM", before.system], ["GH_TOKEN", before.gh]] as const) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
await runner.close();
await registry.shutdown();
stores.close();
server.closeAllConnections();
server.close();
