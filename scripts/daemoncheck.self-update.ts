import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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
const server = require("http").createServer((q, r) => r.end(JSON.stringify({ ok: true, version })));
server.on("error", () => setTimeout(() => server.listen(${port}, "127.0.0.1"), 100));
server.listen(${port}, "127.0.0.1");
`,
);
stub(
  "launchctl",
  node(`
if (args[0] === "print") console.log("\\tpid = " + fs.readFileSync(root + "/pid", "utf8"));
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
if (args.includes("restart")) restart();`),
);
stub(
  "systemd-run",
  node(`
const env = Object.fromEntries(args.filter((a) => a.startsWith("--setenv=")).map((a) => a.slice(9).split(/=(.*)/s).slice(0, 2)));
job(args.slice(args.indexOf("/bin/sh")), env);`),
);
stub("pnpm", "#!/bin/sh\nmkdir -p node_modules/.bin && : >node_modules/.bin/tsx && chmod +x node_modules/.bin/tsx\n");
const os = (name: string): void => stub("uname", `#!/bin/sh\necho ${name}\n`);
os("Darwin");

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.name=check", "-c", "user.email=check@localhost", ...args], { cwd, encoding: "utf8", env: { ...env, GIT_CONFIG_NOSYSTEM: "1" }, stdio: ["ignore", "pipe", "pipe"] }).trim();

const release = (version: string, tag: boolean, broken = false): void => {
  writeFileSync(join(seed, "src/version.ts"), `export const DAEMON_VERSION = "${version}";\n`);
  writeFileSync(join(seed, "package.json"), `{"version":"${version}"}\n`);
  if (broken) writeFileSync(join(seed, "broken"), "");
  else rmSync(join(seed, "broken"), { force: true });
  git(seed, "add", "-A");
  git(seed, "commit", "-qm", version);
  if (tag) git(seed, "tag", `v${version}`);
};

mkdirSync(join(seed, "src"));
mkdirSync(join(seed, "deploy"));
for (const name of ["lib.sh", "deploy.sh", "selfupdate.sh", "run-daemon.sh", "launchd", "systemd"]) cpSync(join(here, "deploy", name), join(seed, "deploy", name), { recursive: true });
writeFileSync(join(seed, ".gitignore"), "node_modules\n");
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

update!.close();
stopDaemon();
