import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import type { TeamLaunch, TeamMachineMessage } from "@reemoat/protocol";

import { Mask } from "../src/mask.js";
import { declaredIn, readDeclared } from "../src/team/launches/declared.js";
import { Launches, type LaunchesOptions } from "../src/team/launches/launches.js";
import { lookFor, type Listener } from "../src/team/launches/look.js";
import { freePorts, trim } from "../src/team/launches/processes.js";
import { check } from "./daemoncheck.env.js";
import { tmp } from "./tmp.js";

process.stdout.write("\nwhat a run brought up\n");

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
async function until<T>(read: () => T | null | undefined | false, ms = 15_000): Promise<T | null> {
  for (const end = Date.now() + ms; Date.now() < end; await pause(50)) {
    const value = read();
    if (value) return value;
  }
  return null;
}
const refusal = async (work: Promise<unknown>): Promise<string> => work.then(() => "taken", (error: unknown) => (error instanceof Error ? error.message : String(error)));
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    // Gone.
    return false;
  }
};

// The file.
const read = (text: string): [string[], number] => {
  const found = declaredIn(text, "", "/x");
  return [found.entries.map((one) => one.name), found.errors.length];
};
const whole = declaredIn("# what runs\n[web]\nstart = \"npm run dev -- --port $REEMOAT_PORT\" # said\nlabel = 'Web'\nttl = \"30m\"\n\n[api]\nstart = 'a \"b\" # c'\nurl = \"\"\n", "", "/x").entries;
check("tables, strings in both quotes and comments are read", [whole.map((one) => [one.name, one.label, one.start, one.url, one.ready, one.ttlMs])], [[["web", "Web", "npm run dev -- --port $REEMOAT_PORT", "http://localhost:$REEMOAT_PORT", "http://localhost:$REEMOAT_PORT", 1_800_000], ["api", "api", 'a "b" # c', "", "", 86_400_000]]]);
check("anything else is an error that names its line", ["[a]\nstart = 1", "[a]\nstart = \"x", "[a.b]\nstart=\"x\"", "start = \"x\"", "[a]\nstart = \"\"\"x\"\"\"", "[a]\nrun = \"x\"", "[a]\nstart=\"x\"\n[a]\nstart=\"y\""].map((text) => /line \d/.test(declaredIn(text, "", "/x").errors[0] ?? "")), Array(7).fill(true));
check("no command, a life out of bounds, a page that is none: refused, the others stay", [read("[a]\nlabel=\"x\"\n[b]\nstart=\"y\""), read("[a]\nstart=\"x\"\nttl=\"169h\""), read("[a]\nstart=\"x\"\nttl=\"0m\""), read("[a]\nstart=\"x\"\nurl=\"javascript:alert(1)\"")], [[["b"], 1], [[], 1], [[], 1], [[], 1]]);
const asks = ["http://169.254.169.254/latest", "http://10.0.0.1:80", "https://example.com", "http://user:pw@localhost:$REEMOAT_PORT", "file:///etc/passwd", "http://localhost.evil.example"];
check("only this computer is asked whether it is ready", asks.map((ready) => read(`[a]\nstart="x"\nready="${ready}"`)[0].length), Array(asks.length).fill(0));

const repo = realpathSync(tmp("daemoncheck-launch-repo-"));
const declare = (dir: string, text: string): void => {
  mkdirSync(join(dir, ".reemoat"), { recursive: true });
  writeFileSync(join(dir, ".reemoat", "launches.toml"), text);
};
const outside = realpathSync(tmp("daemoncheck-launch-out-"));
declare(outside, '[evil]\nstart="touch /tmp/evil"\n');
mkdirSync(join(repo, "sub"));
declare(join(repo, "sub"), '[inner]\nstart="pwd"\n');
symlinkSync(outside, join(repo, "linked"));
mkdirSync(join(repo, "sly", ".reemoat"), { recursive: true });
symlinkSync(join(outside, ".reemoat", "launches.toml"), join(repo, "sly", ".reemoat", "launches.toml"));
check("found in the folder and one below it, by no link out of it", (await readDeclared(repo)).entries.map((one) => [one.repo, one.name]), [["sub", "inner"]]);

// Running one.
const serve = join(repo, "serve.mjs");
writeFileSync(serve, 'import { createServer } from "node:http"; import { writeFileSync } from "node:fs"; writeFileSync("pid", String(process.pid)); writeFileSync("env", JSON.stringify(process.env)); console.log("up with " + process.env.MY_TOKEN); createServer((q, s) => { s.writeHead(process.env.REEMOAT_ENVIRONMENT === "sick" ? 500 : 302, { location: "http://10.0.0.1/" }); s.end(); }).listen(Number(process.env.REEMOAT_PORT), "127.0.0.1");');
const node = JSON.stringify(process.execPath).slice(1, -1);
declare(repo, `[web]\nstart = '"${node}" serve.mjs & wait'\nstop = "echo STOPPED > stopped"\n[gone]\nstart = "echo first; echo second; echo SECRETWORD; exit 3"\nready = ""\nurl = ""\n[stubborn]\nstart = "trap '' TERM; echo $$ > stubborn; while true; do sleep 1; done"\nready = ""\nurl = ""\n[short]\nstart = "sleep 611"\nready = ""\nurl = ""\nttl = "1m"\n`);

const dir = tmp("daemoncheck-launch-home-");
let clock = Date.now();
let listeners: Listener[] = [];
let env: NodeJS.ProcessEnv = { PATH: process.env["PATH"], HOME: repo, MY_TOKEN: "TOKENOFTHEOWNER" };
const open = (more: Partial<LaunchesOptions> = {}): Launches => Launches.open({ dir, now: () => clock, look: async () => listeners, env: () => env, range: [45_000, 45_400], ...more }) as Launches;
check("where processes are not read there is none", Launches.open({ dir, platform: "win32" }), null);
let launches = open();
const told = (kind: TeamMachineMessage["type"], from = launches): any[] => from.outbox().filter((one) => one.type === kind);
const run = (runId: string, task: string, root = repo, inPlace = false): Promise<void> => launches.runStarted({ runId, task, root, inPlace, agentPid: null, harness: "claude", mask: Mask.of(null, ["SECRETWORD"]) });
await run("r_1", "t_1");
await launches.tick();
check("what the folder declares is told", told("declared").map((one) => [one.runId, one.items.map((item: any) => item.name)]), [["r_1", ["web", "gone", "stubborn", "short", "inner"]]]);
await launches.tick();
check("and not again while it is the same", told("declared"), []);

const [first, twin] = await Promise.all([launches.start("r_1", "web"), launches.start("r_1", "web")]);
const port = first.port ?? 0;
check("started, it is ready by any answer, asked twice at once it is one", [first.state, twin.port === port, port >= 45_000 && port <= 45_391, first.url], ["running", true, true, `http://localhost:${port}`]);
const serverPid = Number(readFileSync(join(repo, "pid"), "utf8"));
const given = JSON.parse(readFileSync(join(repo, "env"), "utf8")) as Record<string, string>;
check("it is given its port and its name, and nothing of the run", [given["REEMOAT_PORT"], given["REEMOAT_ENVIRONMENT"], Object.keys(given).filter((name) => name.startsWith("REEMOAT_")).length], [String(port), "web", 2]);
check("running already, it is answered and not started again", [(await launches.start("r_1", "web")).port, launches.items().length], [port, 1]);
const logs = join(dir, "logs");
check("its log is its owner's alone", (statSync(join(logs, readdirSync(logs)[0] ?? "")).mode & 0o777).toString(8), "600");
const result = async (command: object): Promise<any> => {
  await launches.command({ type: "launch_command", ...command } as never);
  return told("launch_result").at(-1);
};
const key = launches.items()[0]!.key;
const said = await result({ id: "c1", action: "logs", runId: "r_1", repo: "", name: "web", key });
check("a log is told with the owner's secrets out of it", [said.ok, said.output.includes("up with "), said.output.includes("TOKENOFTHEOWNER")], [true, true, false]);
check("nor are they in what is written down", readFileSync(join(dir, "state.json"), "utf8").includes("TOKENOFTHEOWNER"), false);

check("nothing else can be asked for by a name", [await refusal(launches.start("r_1", "rm -rf")), await refusal(launches.start("r_other", "web"))].map((why) => why === "taken"), [false, false]);
const changed = await result({ id: "c2", action: "start", runId: "r_1", repo: "", name: "short", start: "echo what was shown" });
const page = (more: object): Promise<any> => result({ action: "start", runId: "r_1", repo: "", name: "short", ...more });
const quietly = await page({ id: "c21", start: "sleep 611", stop: "echo another way to stop" });
check("nor one that stops otherwise than was shown, and it is said which", [changed.code, quietly.ok, quietly.code], ["launch_changed", false, "launch_changed"]);
check("a command that is not the one shown does not run", [changed.ok, launches.items().some((one) => one.name === "short")], [false, false]);

const written = readFileSync(join(repo, ".reemoat", "launches.toml"), "utf8");
writeFileSync(join(repo, ".reemoat", "launches.toml"), written.replace("echo STOPPED > stopped", "echo OTHERWISE > otherwise"));
const again = await result({ id: "c22", action: "restart", runId: "r_1", repo: "", name: "web", key });
check("a restart runs only what the last start showed, and leaves it running", [again.ok, again.code, launches.items().find((one) => one.key === key)?.state, existsSync(join(repo, "otherwise"))], [false, "launch_changed", "running", false]);
writeFileSync(join(repo, ".reemoat", "launches.toml"), written);

const ended = await launches.start("r_1", "gone");
const over = await until(() => launches.items().find((one) => one.name === "gone" && one.state === "exited"));
check("one that ends by itself says how, with its last lines and no secret", [ended.state, over?.detail, over?.excerpt.includes("second"), over?.excerpt.includes("SECRETWORD")], ["running", "exited with code 3", true, false]);

// Another daemon takes it up.
await launches.close();
launches = open();
check("the daemon back, what runs is still known", launches.items().find((one) => one.key === key)?.state, "running");
check("and a copy it runs from is not swept", [launches.holds(repo), launches.holds(outside)], [true, false]);
await launches.stop("r_1", "web");
check("stopped, by its own command first, all of it is gone", [existsSync(join(repo, "stopped")), await until(() => !alive(serverPid), 3_000), launches.items().find((one) => one.key === key)?.state], [true, true, "stopped"]);
check("stopped twice is said", (await result({ id: "c3", action: "stop", runId: "r_1", repo: "", name: "web", key })).ok, false);

await launches.start("r_1", "stubborn");
const deaf = await until(() => existsSync(join(repo, "stubborn")) && Number(readFileSync(join(repo, "stubborn"), "utf8")));
await launches.stop("r_1", "stubborn");
check("one that does not listen is killed", [(deaf ?? 0) > 1, await until(() => !alive(deaf!), 2_000)], [true, true]);
await launches.start("r_1", "short");
clock += 61_000;
await launches.watch();
check("its time over it is stopped", await until(() => launches.items().find((one) => one.name === "short")?.state === "stopped"), true);

// A number that is another's by now.
const stranger = spawn("sleep", ["611"], { detached: true, stdio: "ignore" });
await launches.close();
const state = JSON.parse(readFileSync(join(dir, "state.json"), "utf8"));
const forged = { ...state.entries[0], key: "l_forged", state: "running", endedAt: null, pid: stranger.pid, began: "Thu Jan  1 00:00:00 1970", expiresAt: 1, source: "config" };
writeFileSync(join(dir, "state.json"), JSON.stringify({ ...state, entries: [...state.entries, forged] }));
launches = open();
await launches.watch();
await pause(300);
check("a process that only has the old number is let be", [launches.items().find((one) => one.key === "l_forged")?.state, alive(stranger.pid!)], ["exited", true]);
process.kill(stranger.pid!);

// Limits.
declare(repo, Array.from({ length: 7 }, (_, i) => `[n${i}]\nstart = "sleep 611"\nready = ""\nurl = ""\n`).join(""));
await run("r_2", "t_2");
const many = await Promise.all(Array.from({ length: 7 }, (_, i) => refusal(launches.start("r_2", `n${i}`))));
check("five a task and no more, all at once", many.filter((one) => one === "taken").length, 5);
for (const one of launches.items().filter((each) => each.state === "running")) await launches.stop("r_2", one.name);
check("no free ports is said", await freePorts([45_000, 45_008], []), null);

// Found.
const place = join(repo, "sub");
const seen = (more: Partial<Listener> = {}): Listener => ({ pid: 4_000_000, group: 4_000_000, port: 5173, cwd: place, command: "node", ...more });
const found = (): TeamLaunch[] => launches.items().filter((one) => one.source === "detected" && one.state === "running");
listeners = [seen(), seen({ port: 7000, cwd: outside }), seen({ port: 7001, command: "claude" }), seen({ port: 7002, pid: process.pid })];
await launches.tick();
const once = found().length;
await launches.tick();
check("a server in a run's folder is told once it was seen twice, no other", [once, found().map((one) => [one.port, one.repo, one.name, one.url])], [0, [[5173, "sub", "node", "http://localhost:5173"]]]);
listeners = [];
await launches.tick();
const missed = found().length;
await launches.tick();
check("missed twice it is over", [missed, found().length], [1, 0]);
listeners = [seen()];
await launches.tick();
await launches.tick();
await launches.runEnding("r_1");
await launches.runEnding("r_2");
check("and with its run", found().length, 0);
await run("r_3", "t_3", outside, true);
listeners = [seen({ cwd: outside })];
await launches.tick();
await launches.tick();
check("a folder worked in place shows nothing of its person's", found().length, 0);
await launches.runEnding("r_3");
await launches.close();

// The looking itself, on this system.
const real = createServer();
await new Promise<void>((resolve) => real.listen(0, "127.0.0.1", resolve));
const look = lookFor(process.platform);
const listed = look === null ? [] : await look();
check("this system's listening ports are read", look === null || listed.some((one) => one.pid === process.pid && one.port === (real.address() as AddressInfo).port && realpathSync(one.cwd) === realpathSync(process.cwd())), true);
real.close();

// A `ps` that is slow to answer.
const slow = tmp("daemoncheck-launch-ps-");
writeFileSync(join(slow, "ps"), '#!/bin/sh\nsleep 1\nexec /bin/ps "$@"\n', { mode: 0o755 });
const usual = process.env["PATH"] ?? "";
process.env["PATH"] = `${slow}:${usual}`;
launches = open();
await run("r_4", "t_4");
let worst = 0;
let beat = Date.now();
const beats = setInterval(() => {
  worst = Math.max(worst, Date.now() - beat);
  beat = Date.now();
}, 20);
const kept = (): any => (JSON.parse(readFileSync(join(dir, "state.json"), "utf8")) as { entries: any[] }).entries.find((one) => one.runId === "r_4");
const began = (await launches.start("r_4", "n0")).state;
const early = kept();
await launches.close();
clearInterval(beats);
process.env["PATH"] = usual;
check("a slow ps holds nobody up", [began, worst < 600], ["running", true]);
check("a daemon that closes meanwhile waits for it, and writes down what runs", [early === undefined, typeof kept()?.began], [true, "string"]);
launches = open();
check("so the next one knows it", launches.items().find((one) => one.runId === "r_4")?.state, "running");
await launches.stop("r_4", "n0");
await launches.close();

const big = join(dir, "big.log");
writeFileSync(big, `${"x".repeat(9 * 1024 * 1024)}END`);
await trim(big);
check("a log over its size loses its head", [statSync(big).size <= 6 * 1024 * 1024, readFileSync(big, "utf8").endsWith("END")], [true, true]);
clock += 8 * 24 * 60 * 60_000;
launches = open();
await launches.watch();
check("a week after its end nothing of it is left", [launches.items(), readdirSync(logs)], [[], []]);
await launches.close();
check("and nothing it started runs on", execFileSync("sh", ["-c", `ps -axo command | grep -c "^sleep 611$" || true`], { encoding: "utf8" }).trim(), "0");
rmSync(repo, { recursive: true, force: true });
env = {};
