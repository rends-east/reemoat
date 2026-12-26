import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

import { parseServerMessage } from "@reemoat/protocol";

import { newerVersion, SelfUpdate } from "../src/selfupdate.js";
import { check } from "./daemoncheck.env.js";
import { tmp } from "./tmp.js";

process.stdout.write("\na machine updating itself\n");

const here = fileURLToPath(new URL("..", import.meta.url));
const root = tmp("selfupdate-");
const [bin, home, origin, seed, checkout, state] = ["bin", "home", "origin.git", "seed", "checkout", "state"].map((name) => join(root, name)) as [string, string, string, string, string, string];
for (const dir of [bin, join(home, "Library/LaunchAgents"), seed]) mkdirSync(dir, { recursive: true });
writeFileSync(join(home, "Library/LaunchAgents/com.reemoat.daemon.plist"), "");
mkdirSync(join(home, ".config/systemd/user"), { recursive: true });
writeFileSync(join(home, ".config/systemd/user/reemoat-daemon.service"), "");

const port = await new Promise<number>((resolve) => {
  const probe = createServer().listen(0, "127.0.0.1", () => {
    const { port: free } = probe.address() as { port: number };
    probe.close(() => resolve(free));
  });
});
const envFile = join(root, "daemon.env");
writeFileSync(envFile, `REEMOAT_HOST=127.0.0.1\nREEMOAT_PORT=${port}\nREEMOAT_AGENT_UPDATES=off\n`);

const env: NodeJS.ProcessEnv = {
  PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`,
  HOME: home,
  REEMOAT_ENV_FILE: envFile,
  REEMOAT_SELF_UPDATE_HEALTH_S: "3",
};

const stub = (name: string, body: string): void => {
  writeFileSync(join(bin, name), body);
  chmodSync(join(bin, name), 0o755);
};
const node = (body: string): string => `#!${process.execPath}
const fs = require("fs");
const { spawn } = require("child_process");
const root = ${JSON.stringify(root)};
const args = process.argv.slice(2);
fs.appendFileSync(root + "/calls", require("path").basename(process.argv[1]) + " " + args.join(" ") + "\\n");
const start = () => {
  const child = spawn(process.execPath, [root + "/fake-daemon.cjs"], { detached: true, stdio: "ignore" });
  child.unref();
  fs.writeFileSync(root + "/pid", String(child.pid));
};
const stop = () => {
  try { process.kill(-Number(fs.readFileSync(root + "/pid", "utf8")), "SIGKILL"); } catch {}
  try { fs.unlinkSync(root + "/pid"); } catch {}
};
const restart = () => {
  // The whole group, as a service manager takes it.
  try { process.kill(-Number(fs.readFileSync(root + "/pid", "utf8")), "SIGKILL"); } catch {}
  setTimeout(start, 200);
};
const job = (command, env) => {
  const log = fs.openSync(root + "/helper.log", "a");
  spawn(command[0], command.slice(1), { detached: true, stdio: ["ignore", log, log], env }).unref();
};
${body}
`;
// What came up reads the version the checkout holds; one marked broken answers with none of it.
writeFileSync(
  join(root, "fake-daemon.cjs"),
  `const fs = require("fs");
const at = ${JSON.stringify(checkout)};
const said = /DAEMON_VERSION = "([0-9.]+)"/.exec(fs.readFileSync(at + "/src/version.ts", "utf8"))[1];
const version = fs.existsSync(at + "/broken") ? "0.0.0" : said;
const takes = Number(/SCHEMA_VERSION = ([0-9]+);/.exec(fs.readFileSync(at + "/src/store/sqlite.ts", "utf8"))[1]);
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(${JSON.stringify(join(root, "reemoat.db"))}, { timeout: 5000 });
const stamped = Number(db.prepare("PRAGMA user_version").get().user_version);
if (stamped > takes) process.exit(1);
db.exec("PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS seen (version TEXT)");
if (takes > stamped) {
  db.prepare("INSERT INTO seen VALUES (?)").run(said);
  db.exec("PRAGMA user_version = " + takes);
}
const server = require("http").createServer((q, r) => r.end(JSON.stringify({ ok: true, version })));
server.on("error", () => setTimeout(() => server.listen(${port}, "127.0.0.1"), 100));
server.listen(${port}, "127.0.0.1");
`,
);
stub(
  "launchctl",
  node(`
if (args[0] === "print") console.log("\\tpid = " + fs.readFileSync(root + "/pid", "utf8"));
if (args[0] === "bootout" && args[1].endsWith("com.reemoat.daemon")) stop();
if (args[0] === "kickstart") restart();
if (args[0] === "bootstrap" && args[2].endsWith("job.plist")) {
  const plist = fs.readFileSync(args[2], "utf8");
  const text = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const list = /<array>(.*?)<\\/array>/.exec(plist)[1];
  const command = [...list.matchAll(/<string>(.*?)<\\/string>/g)].map((m) => text(m[1]));
  const dict = /<key>EnvironmentVariables<\\/key><dict>(.*?)<\\/dict>/.exec(plist)[1];
  job(command, Object.fromEntries([...dict.matchAll(/<key>(.*?)<\\/key><string>(.*?)<\\/string>/g)].map((m) => [m[1], text(m[2])])));
}`),
);
stub(
  "systemctl",
  node(`
if (args.includes("show")) console.log(fs.readFileSync(root + "/pid", "utf8"));
if (args.includes("restart")) restart();
if (args.includes("stop")) stop();`),
);
stub(
  "systemd-run",
  node(`
const env = Object.fromEntries(args.filter((a) => a.startsWith("--setenv=")).map((a) => a.slice(9).split(/=(.*)/s).slice(0, 2)));
job(args.slice(args.indexOf("/bin/sh")), env);`),
);
stub("pnpm", "#!/bin/sh\nmkdir -p node_modules/.bin && : >node_modules/.bin/tsx && chmod +x node_modules/.bin/tsx\n");
const realGit = execFileSync("/bin/sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
// While "stuck" exists a reset writes half of something and fails, the putting back included.
stub("git", `#!/bin/sh\nif [ -e "${root}/stuck" ]; then case " $* " in *" reset "*) echo half >>"${root}/checkout/package.json"; exit 1 ;; esac; fi\nexec "${realGit}" "$@"\n`);
const os = (name: string): void => stub("uname", `#!/bin/sh\necho ${name}\n`);
os("Darwin");

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.name=check", "-c", "user.email=check@localhost", ...args], { cwd, encoding: "utf8", env: { ...env, GIT_CONFIG_NOSYSTEM: "1" }, stdio: ["ignore", "pipe", "pipe"] }).trim();

let schema = 6;
const release = (version: string, tag: boolean, broken = false): void => {
  writeFileSync(join(seed, "src/store/sqlite.ts"), `export const SCHEMA_VERSION = ${schema};\n`);
  writeFileSync(join(seed, "zz/file"), "as it was\n");
  writeFileSync(join(seed, "src/version.ts"), `export const DAEMON_VERSION = "${version}";\n`);
  writeFileSync(join(seed, "package.json"), `{"version":"${version}"}\n`);
  if (broken) writeFileSync(join(seed, "broken"), "");
  else rmSync(join(seed, "broken"), { force: true });
  git(seed, "add", "-A");
  git(seed, "commit", "-qm", version);
  if (tag) git(seed, "tag", `v${version}`);
};

mkdirSync(join(seed, "src/store"), { recursive: true });
mkdirSync(join(seed, "zz"));
mkdirSync(join(seed, "deploy"));
for (const name of ["lib.sh", "deploy.sh", "selfupdate.sh", "run-daemon.sh", "launchd", "systemd"]) cpSync(join(here, "deploy", name), join(seed, "deploy", name), { recursive: true });
writeFileSync(join(seed, ".gitignore"), "node_modules\nzzz.cfg\n");
git(root, "init", "-q", "--bare", "-b", "main", origin);
git(seed, "init", "-q", "-b", "main");
git(seed, "remote", "add", "origin", origin);
release("1.0.0", true);
git(seed, "push", "-q", "origin", "main", "--tags");
git(root, "clone", "-q", origin, checkout);
release("1.0.1", true);
release("1.0.2", true, true);
release("1.0.3", true);
git(seed, "push", "-q", "origin", "main", "--tags");

check("versions compare by number, and only three numbers are one", [newerVersion("1.0.10", "1.0.9"), newerVersion("1.0.0", "1.0.0"), newerVersion("0.9.0", "1.0.0"), newerVersion("2.0", "1.0.0")], [true, false, false, false]);
const welcomed = (version: unknown): unknown => {
  const parsed = parseServerMessage(JSON.stringify({ type: "welcome", protocol: 1, machine: "m", owner: "u", version }));
  return parsed.ok && parsed.message.type === "welcome" ? (parsed.message.version ?? "ignored") : "refused";
};
check("a server names three numbers, and anything else is nothing", ["1.2.3", "main", "1.2.3; rm -rf /", "v1.2.3", 7].map(welcomed), ["1.2.3", "ignored", "ignored", "ignored", "ignored"]);

const delay = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const running = (): number => Number(readFileSync(join(root, "pid"), "utf8"));
const stopDaemon = (): void => {
  try {
    process.kill(-running(), "SIGKILL");
  } catch {
    // Already gone, or never started.
  }
};
const answers = async (): Promise<string> => {
  for (let tries = 0; tries < 50; tries += 1) {
    try {
      return ((await (await fetch(`http://127.0.0.1:${port}/health`)).json()) as { version: string }).version;
    } catch {
      await delay(100);
    }
  }
  return "nothing";
};
const at = (): string => git(checkout, "describe", "--tags", "--exact-match", "HEAD");

check("every service command of this part is a stub", ["launchctl", "systemctl", "systemd-run", "pnpm"].map((name) => spawnSync("/bin/sh", ["-c", `command -v ${name}`], { env, encoding: "utf8" }).stdout.trim() === join(bin, name)), [true, true, true, true]);
execFileSync(join(bin, "launchctl"), ["kickstart"], { env });
await delay(300);

const logs: string[] = [];
const holds: boolean[] = [];
let busy: string | null = null;
let manual = false;
let version = "1.0.0";
let platform: NodeJS.Platform = "darwin";
let held = false;
let update: SelfUpdate | null = null;
/** The daemon after a restart: the same state folder, the version that came up. */
const boot = (): SelfUpdate => {
  update?.close();
  // A new process holds nothing until it says so.
  held = false;
  update = SelfUpdate.start({
    root: checkout,
    dir: state,
    version,
    port: () => port,
    db: join(root, "reemoat.db"),
    env,
    platform,
    pid: manual ? 1 : running(),
    ppid: 1,
    busy: () => busy,
    hold: (next) => {
      held = next;
      holds.push(next);
    },
    log: (line) => logs.push(line),
    lookMs: 3_600_000,
  });
  return update;
};
const say = async (wanted: string): Promise<[string, string]> => {
  const now = boot();
  now.serverSays(wanted);
  await now.look();
  return [now.view().state, now.view().reason];
};
const ended = async (wanted: string): Promise<[string, string]> => {
  for (let tries = 0; tries < 400 && !(existsSync(join(state, "result")) && !existsSync(join(state, "lock"))); tries += 1) await delay(100);
  version = await answers();
  return say(wanted);
};

busy = "a team run";
check("a run under way is waited for", [await say("1.0.1"), held, at()], [["waiting", "a team run"], false, "v1.0.0"]);
busy = null;
manual = true;
check("a daemon run by hand is never moved", (await say("1.0.1"))[0], "unsupported");
manual = false;
writeFileSync(join(checkout, "scribble"), "x");
check("nor is a dirty checkout", await say("1.0.1"), ["unsupported", "the checkout has uncommitted changes"]);
git(checkout, "add", "-A");
git(checkout, "commit", "-qm", "local");
check("nor one with commits origin does not have", await say("1.0.1"), ["unsupported", "the checkout has commits that origin does not"]);
git(checkout, "reset", "-q", "--hard", "v1.0.0");
check("a lower version is not gone down to", await say("0.9.0"), ["current", ""]);
check("a tag origin does not have changes nothing", [await say("9.9.9"), at(), held], [["waiting", "origin has no tag v9.9.9 yet"], "v1.0.0", false]);
env["REEMOAT_SELF_UPDATE"] = "off";
check("off in daemon.env is off, and locked", [await say("1.0.1"), update!.view().locked], [["off", ""], true]);
delete env["REEMOAT_SELF_UPDATE"];
await boot().setEnabled(false);
check("and so is the machine's own switch, which is kept", await say("1.0.1"), ["off", ""]);
await boot().setEnabled(true);

holds.length = 0;
logs.length = 0;
check("nothing working, so it starts and claims nothing", [(await say("1.0.1"))[0], holds[0]], ["updating", true]);
check("it updates, and claims again", [await ended("1.0.1"), version, at(), held], [["current", ""], "1.0.1", "v1.0.1", false]);
check("with one line for the decision, the start and the end", logs, ["self-update: nothing is running here, so 1.0.0 is updated to 1.0.1", "self-update: started the update to 1.0.1", "self-update: now 1.0.1"]);

await say("1.0.2");
const back = await ended("1.0.2");
check("one that does not come up is put back", [back, version, at()], [["failed", "the new version did not answer, so the version before it was put back"], "1.0.1", "v1.0.1"]);
const launches = (): number => readFileSync(join(root, "calls"), "utf8").split("\n").filter((line) => line.startsWith("launchctl bootstrap")).length;
const before = launches();
check("and is not tried again", [(await say("1.0.2"))[0], launches()], ["failed", before]);

os("Linux");
platform = "linux";
check("a higher one is, by a unit of its own under systemd", [(await say("1.0.3"))[0], (await ended("1.0.3"))[0], version, at()], ["updating", "current", "1.0.3", "v1.0.3"]);
check("launched outside the service's cgroup", readFileSync(join(root, "calls"), "utf8").includes("systemd-run --user --collect --quiet --unit=reemoat-update"), true);

version = "1.0.0";
writeFileSync(join(state, "started"), `1.0.4 x ${Date.now() - 600_000}\n`);
mkdirSync(join(state, "lock"));
writeFileSync(join(state, "lock/pid"), "999999999");
writeFileSync(join(state, "ran"), "");
check("a dead helper's lock does not stay, and its update is said to have failed", [await say("1.0.4"), held], [["failed", "the update helper stopped before it finished"], false]);

rmSync(join(state, "failed"), { force: true });
version = await answers();
os("Darwin");
platform = "darwin";
const push = (): string => git(seed, "push", "-q", "origin", "main", "--tags");
const porcelain = (): string => git(checkout, "status", "--porcelain");
const rows = (): [number, string[]] => {
  const db = new DatabaseSync(join(root, "reemoat.db"));
  const found: [number, string[]] = [Number(db.prepare("PRAGMA user_version").get()?.["user_version"]), db.prepare("SELECT version FROM seen").all().map((row) => String(row["version"]))];
  db.close();
  return found;
};

const tryAgain = async (wanted: string): Promise<{ state: string }> => {
  const now = boot();
  now.serverSays(wanted);
  await now.look();
  return now.retry();
};

// zz sorts last, so the rest of the release is on disk when it cannot be written.
mkdirSync(join(seed, "added"));
writeFileSync(join(seed, "added/new"), "new\n");
writeFileSync(join(seed, "zzz.cfg"), "the release's\n");
git(seed, "add", "-f", "zzz.cfg");
release("1.0.4", false);
writeFileSync(join(seed, "zz/file"), "moved on\n");
git(seed, "commit", "-qam", "1.0.4 again");
git(seed, "tag", "v1.0.4");
push();
chmodSync(join(checkout, "zz"), 0o555);
await say("1.0.4");
const half = await ended("1.0.4");
chmodSync(join(checkout, "zz"), 0o755);
check(
  "a checkout that stops halfway is put back",
  [half, at(), porcelain(), existsSync(join(checkout, "added")), existsSync(join(checkout, "zzz.cfg")), existsSync(join(state, "broken"))],
  [["failed", "the checkout stopped halfway, so it was put back"], "v1.0.3", "", false, false, false],
);

// Ignored, at a path the release adds; the stuck reset never reaches it.
writeFileSync(join(checkout, "zzz.cfg"), "a person's\n");
writeFileSync(join(root, "stuck"), "");
await tryAgain("1.0.4");
const stuck = await ended("1.0.4");
const left = "the checkout is left half changed and could not be put back; Try again puts it back first";
check("where the putting back fails too, it is said so", [stuck, porcelain() !== "", existsSync(join(state, "broken"))], [["failed", left], true, true]);
rmSync(join(root, "stuck"));
writeFileSync(join(checkout, "mine.txt"), "a person's too\n");
const again = boot();
await again.look();
again.serverSays("1.0.4");
await again.look();
check(
  "and the next start puts it back first, and a person's files stay",
  [again.view().reason, at(), porcelain(), readFileSync(join(checkout, "zzz.cfg"), "utf8"), existsSync(join(state, "broken"))],
  ["the checkout stopped halfway, so it was put back", "v1.0.3", "?? mine.txt", "a person's\n", false],
);
rmSync(join(checkout, "mine.txt"));
rmSync(join(checkout, "zzz.cfg"));

check("a copy of the database is not left after an update that works", [(await tryAgain("1.0.4")).state, (await ended("1.0.4"))[0], at(), existsSync(join(state, "database"))], ["updating", "current", "v1.0.4", false]);

schema = 7;
release("1.0.5", true, true);
push();
await say("1.0.5");
const lowered = await ended("1.0.5");
check(
  "going back over a raised schema puts the database back",
  [lowered, version, at(), rows(), existsSync(join(state, "database")), statSync(join(root, "reemoat.db")).mode & 0o777],
  [["failed", "the new version did not answer, so the version before it was put back, with the database as it was before"], "1.0.4", "v1.0.4", [6, ["1.0.0"]], false, 0o600],
);

/** The helper by hand, on a checkout of its own that nothing serves. */
const byHand = (at: string, folder: string, commit: string, database: string): string => {
  mkdirSync(folder);
  spawnSync("/bin/sh", [join(at, "deploy/selfupdate.sh"), folder, "1.0.6", commit, git(at, "rev-parse", "HEAD"), database], { env, encoding: "utf8" });
  return readFileSync(join(folder, "result"), "utf8").trim();
};
schema = 6;
release("1.0.6", true);
push();
git(checkout, "fetch", "-q", "--no-tags", "origin", "refs/tags/v1.0.6");
const next = git(checkout, "rev-parse", "FETCH_HEAD^{commit}");
writeFileSync(join(root, "not-a-database"), "no\n".repeat(100));
check(
  "no copy of the database, no update",
  [byHand(checkout, join(root, "state-copy"), next, join(root, "not-a-database")), at(), porcelain()],
  ["failed 1.0.6 the database could not be copied, most likely for lack of room, so nothing was changed", "v1.0.4", ""],
);

const partial = join(root, "partial");
git(origin, "config", "uploadpack.allowFilter", "true");
git(root, "clone", "-q", "--filter=blob:none", "--branch", "v1.0.3", `file://${origin}`, partial);
git(partial, "fetch", "-q", "--no-tags", "origin", "refs/tags/v1.0.6");
renameSync(origin, `${origin}.gone`);
const cut = byHand(partial, join(root, "state-partial"), next, "");
check(
  "a partial clone whose origin is gone after the fetch is left as it was",
  [cut, git(partial, "describe", "--tags", "--exact-match", "HEAD"), git(partial, "status", "--porcelain")],
  ["failed 1.0.6 the new release could not be fetched whole, so nothing was changed", "v1.0.3", ""],
);
renameSync(`${origin}.gone`, origin);

update!.close();
stopDaemon();
