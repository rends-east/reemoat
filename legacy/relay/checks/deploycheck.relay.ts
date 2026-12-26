#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { AGENT_IDS, AGENT_LOGIN, MANAGED_CLI_DIRS } from "../src/acp/agents.js";
// Imported so the emitter in agents.sh is driven against the real parser.
import { readStep } from "../src/agentinstall.js";
import { GIT_MIN_VERSION } from "../src/git.js";
import { SETTING_KEYS, envNameFor } from "../packages/control-plane/src/settings.js";
import { tmp } from "./tmp.js";

/** Regression driver for deploy/: every case runs in a sandbox home, so rendering a unit never touches the real one. */

let failures = 0;

function check(name: string, got: unknown, want: unknown): void {
  if (JSON.stringify(got) === JSON.stringify(want)) {
    process.stdout.write(`  ok    ${name}\n`);
    return;
  }
  failures += 1;
  process.stdout.write(
    `  FAIL  ${name}\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}\n`,
  );
}

const repoRoot = realpathSync(join(dirname(fileURLToPath(import.meta.url)), ".."));
const deployDir = join(repoRoot, "deploy");

// The home path holds &, < and |, so one fixture drives the whole esc_sed/esc_xml/render_unit escaping chain.
const sandbox = realpathSync(tmp("deploycheck-"));
const home = join(sandbox, "home a&b<c|d");
mkdirSync(join(home, ".reemoat"), { recursive: true });

// Built from nothing, so the developer's own REEMOAT_* variables cannot decide what this measures.
const baseEnv: Record<string, string> = {
  PATH: process.env["PATH"] ?? "/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
  HOME: home,
  XDG_CONFIG_HOME: join(home, ".config"),
  REEMOAT_CPCTL_ENV: join(home, ".reemoat", "cpctl.env"),
};

interface Run {
  status: number;
  out: string;
  err: string;
}

/** One `sh` with `lib.sh` already sourced, in the only directory it resolves from. */
function sh(script: string, env: Record<string, string> = {}): Run {
  const result = spawnSync("sh", ["-c", `. ./lib.sh\n${script}`], {
    cwd: deployDir,
    encoding: "utf8",
    env: { ...baseEnv, ...env },
  });
  return { status: result.status ?? -1, out: result.stdout ?? "", err: result.stderr ?? "" };
}

// Compared against itself at the end rather than a clean tree, so uncommitted edits to deploy/ do not fail the run.
function deployState(): string {
  const result = spawnSync("git", ["status", "--porcelain", "--untracked-files=all", "deploy"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  return (result.stdout ?? "").trim();
}

const deployBefore = deployState();

// What follows is verbatim from the driver as it was, block by block; it is kept, not run.

// the control plane's apostrophe guard
{
  writeFileSync(cpEnvFile, "REEMOAT_CP_HOST=127.0.0.1\n");
  const refused = sh('set_env REEMOAT_CP_NAME "$V" "$F"', { F: cpEnvFile, V: "it's" });
  check("an apostrophe into the control plane's file is refused", refused.status, 2);
  check("and says which parser cannot read it", /docker compose|dotenv/.test(refused.err), true);
  check("leaving the file alone", readFileSync(cpEnvFile, "utf8"), "REEMOAT_CP_HOST=127.0.0.1\n");

  writeFileSync(envFile, "REEMOAT_TOKEN=x\n");
  const allowed = sh('set_env REEMOAT_NAME "$V" "$F"; printf "%s" "$(file_value "$F" REEMOAT_NAME)"', {
    F: envFile,
    V: "it's",
  });
  check("but the daemon's file, which only sh reads, takes one", allowed.out, "it's");

  const partial = `${cpEnvFile}.partial`;
  writeFileSync(partial, "REEMOAT_CP_HOST=127.0.0.1\n");
  const refusedPartial = sh('set_env REEMOAT_CP_NAME "$V" "$F"', { F: partial, V: "it's" });
  check("an apostrophe into the file the interview actually writes is refused too", refusedPartial.status, 2);
  check("and that file is left alone as well", readFileSync(partial, "utf8"), "REEMOAT_CP_HOST=127.0.0.1\n");
}

{
  const overrideCp = join(sandbox, "cp.env");
  const overrides = { REEMOAT_CP_ENV_FILE: overrideCp };

  writeFileSync(overrideCp, "REEMOAT_CP_HOST=127.0.0.1\n");
  const refused = sh('set_env REEMOAT_CP_NAME "$V" "$F"', { ...overrides, F: overrideCp, V: "o'brien" });
  check("an apostrophe into the file REEMOAT_CP_ENV_FILE names is refused", refused.status, 2);
  check("naming the parser that cannot read it, as the suffix arms do", /docker compose|dotenv/.test(refused.err), true);
  check("with that file untouched", readFileSync(overrideCp, "utf8"), "REEMOAT_CP_HOST=127.0.0.1\n");

  const overridePartial = `${overrideCp}.partial`;
  writeFileSync(overridePartial, "REEMOAT_CP_HOST=127.0.0.1\n");
  check(
    "and its .partial, which is what the interview actually writes",
    sh('set_env REEMOAT_CP_NAME "$V" "$F"', { ...overrides, F: overridePartial, V: "o'brien" }).status,
    2,
  );
  check("leaving that one alone too", readFileSync(overridePartial, "utf8"), "REEMOAT_CP_HOST=127.0.0.1\n");

  const overrideDaemon = join(sandbox, "d.env");
  writeFileSync(overrideDaemon, "REEMOAT_TOKEN=x\n");
  check(
    "while the daemon's file, wherever it has been moved to, still takes one",
    sh('set_env REEMOAT_NAME "$V" "$F"; printf "%s" "$(file_value "$F" REEMOAT_NAME)"', {
      ...overrides,
      REEMOAT_ENV_FILE: overrideDaemon,
      F: overrideDaemon,
      V: "it's",
    }).out,
    "it's",
  );

  writeFileSync(cpEnvFile, "REEMOAT_CP_HOST=127.0.0.1\n");
  check(
    "and the name is still consulted while the override points elsewhere",
    sh('set_env REEMOAT_CP_NAME "$V" "$F"', { ...overrides, F: cpEnvFile, V: "it's" }).status,
    2,
  );
  check("with that file untouched as well", readFileSync(cpEnvFile, "utf8"), "REEMOAT_CP_HOST=127.0.0.1\n");
}


// ask_secret
{
  const secret = (typed: string[]): { out: string; err: string } =>
    sh('printf "%s" "$IN" | ask_secret "password" 12', { IN: typed.map((line) => `${line}\n`).join("") });

  check(
    "a password typed twice is returned once",
    secret(["a-fine-long-password", "a-fine-long-password"]).out,
    "a-fine-long-password",
  );
  const mismatched = secret(["a-fine-long-password", "a-different-one", "a-fine-long-password", "a-fine-long-password"]);
  check("a mismatch re-asks rather than failing", mismatched.out, "a-fine-long-password");
  check("and says so", /do not match/.test(mismatched.err), true);
  const short = secret(["short", "short", "a-fine-long-password", "a-fine-long-password"]);
  check("too short re-asks", short.out, "a-fine-long-password");
  check("and names the minimum", /at least 12/.test(short.err), true);

  const quoted = secret(["it's-a-long-one", "it's-a-long-one", "a-fine-long-password", "a-fine-long-password"]);
  check("an apostrophe re-asks instead of ending the interview", quoted.out, "a-fine-long-password");
  check("and says why that character cannot be used", /dotenv|compose/.test(quoted.err), true);
  check("nothing is written to stdout but the value", secret(["a-fine-long-password", "a-fine-long-password"]).out.includes("password:"), false);


// the containerised service names
check("control-plane is one", sh("if valid_service control-plane; then printf yes; else printf no; fi").out, "yes");
check("relay is one", sh("if valid_service relay; then printf yes; else printf no; fi").out, "yes");

// service backends
check("the daemon is supervised by a unit", sh("service_backend daemon").out, "unit");
check("and the control plane by a container", sh("service_backend control-plane").out, "docker");
check("and the relay by one of its own", sh("service_backend relay").out, "docker");

check(
  "each containerised service names its own compose service",
  [sh("compose_service control-plane").out, sh("compose_service relay").out],
  ["control-plane", "relay"],
);
{
  const run = sh("compose_service daemon");
  check("and asking about one that is not containerised refuses", run.status, 2);
  check("with nothing on stdout to be pasted into a compose command", run.out, "");
}


// the containers' service_exec refusals
{
  const run = sh("service_exec control-plane");
  check("the control plane has no unit to run, and says so rather than printing nothing", run.status, 2);
  check("with nothing on stdout to be substituted into a template", run.out, "");
  check("and the remedy names the wrapper that does start it", run.err.includes("compose.sh up -d"), true);
}
{
  const run = sh("service_exec relay");
  check("the relay refuses the same way, rather than being the arm nobody added", run.status, 2);
  check("with nothing on stdout either", run.out, "");
  check("and its own remedy", run.err.includes("compose.sh up -d"), true);
}


// the control plane's env files
check("and the control plane's beside it", sh("env_file control-plane").out, join(home, ".reemoat/control-plane.env"));
check("and the relay reads the control plane's own file", sh("env_file relay").out, sh("env_file control-plane").out);
check(
  "all three are overridable, because a packaged install will not want them under HOME",
  [
    sh("env_file daemon", { REEMOAT_ENV_FILE: "/etc/reemoat/d.env" }).out,
    sh("env_file control-plane", { REEMOAT_CP_ENV_FILE: "/etc/reemoat/cp.env" }).out,
    sh("env_file relay", { REEMOAT_CP_ENV_FILE: "/etc/reemoat/cp.env" }).out,
  ],
  ["/etc/reemoat/d.env", "/etc/reemoat/cp.env", "/etc/reemoat/cp.env"],
);
check(
  "and each example mirrors where it lives in the repository",
  [sh("env_example daemon").out, sh("env_example control-plane").out, sh("env_example relay").out],
  [
    join(repoRoot, ".env.example"),
    join(repoRoot, "packages/control-plane/.env.example"),
    join(repoRoot, "packages/control-plane/.env.example"),
  ],
);


// the installer handle the two checks below read
  const installer = readFileSync(join(repoRoot, "deploy/install.sh"), "utf8");

// the wizard's write
  check("the control-plane wizard writes it", new RegExp(`set_env ${KEY} `).test(installer), true);

// the multi-relay document
  check("from an answer rather than a literal", new RegExp(`set_env ${KEY} "\\$`).test(installer), true);

  const relays = readFileSync(join(repoRoot, "deploy/RELAYS.md"), "utf8");
  const readme = readFileSync(join(repoRoot, "deploy/README.md"), "utf8");
  check("the multi-relay document names what enrollment bakes", [
    // Bounded: the singular key is a prefix of the plural one.
    /REEMOAT_CP_RELAY_URL(?![A-Z_])/.test(relays),
    relays.includes("REEMOAT_CP_ISSUER"),
    relays.includes("identity.relay_url"),
  ], [true, true, true]);
  check("and the routing key it exists to explain", relays.includes("REEMOAT_CP_RELAY_URLS"), true);
  check("which the example documents too", cpExample.includes("REEMOAT_CP_RELAY_URLS"), true);
  check("and the deploy README points at it", readme.includes("RELAYS.md"), true);

// render_unit's compose.sh remedy
  check("with the remedy naming the wrapper that does start it", run.err.includes("compose.sh up -d"), true);

// where the control plane and the relay answer
  writeFileSync(cpSvcEnv, "REEMOAT_CP_PUBLISH=127.0.0.1\nREEMOAT_CP_PORT=7888\n");
  check("the control plane answers on what it publishes", origin("control-plane"), "http://127.0.0.1:7888");
  writeFileSync(cpSvcEnv, "REEMOAT_CP_HOST=0.0.0.0\n");
  check("and reads its own names, not the daemon's", origin("control-plane"), "http://127.0.0.1:7888");
  writeFileSync(cpSvcEnv, "REEMOAT_CP_PUBLISH=0.0.0.0\nREEMOAT_CP_PORT=7888\n");
  check("a published wildcard is loopback here too", origin("control-plane"), "http://127.0.0.1:7888");

  writeFileSync(cpSvcEnv, "REEMOAT_CP_RELAY_PUBLISH=127.0.0.1\nREEMOAT_CP_RELAY_PORT=7889\n");
  check("the relay answers on its own published pair", origin("relay"), "http://127.0.0.1:7889");
  check("and is probed on a path of its own, never /health", probe("relay"), "ok http://127.0.0.1:7889/__relay/health");
  check("while the control plane beside it keeps /health", probe("control-plane"), "ok http://127.0.0.1:7888/health");
  writeFileSync(cpSvcEnv, "REEMOAT_CP_ISSUER=x\n");
  check("its defaults are the wide ones, collapsed to loopback for a local probe", origin("relay"), "http://127.0.0.1:7889");
  writeFileSync(cpSvcEnv, "REEMOAT_CP_RELAY_PUBLISH=::\nREEMOAT_CP_RELAY_PORT=7889\n");
  check("and the v6 wildcard is bracketed here too", origin("relay"), "http://[::1]:7889");
  writeFileSync(cpSvcEnv, "REEMOAT_CP_RELAY_PORT=0\n");
  check("a kernel-assigned relay port skips rather than failing the deploy", probe("relay"), "skip relay listens on a kernel-assigned port");


// their env file
  const cpSvcEnv = join(home, ".reemoat", "control-plane.env");

// json_field
process.stdout.write("\nreading one field of a JSON answer\n");

const jsonCases: Array<[string, string, string, string]> = [
  ["a present field", '{"ok":true,"instanceId":"i_1"}', "instanceId", "i_1"],
  ["a number is stringified", '{"uptimeMs":42}', "uptimeMs", "42"],
  ["a boolean too", '{"ok":true}', "ok", "true"],
  ["an absent field is empty", '{"ok":true}', "instanceId", ""],
  ["and so is an explicit null", '{"instanceId":null}', "instanceId", ""],
  ["malformed JSON is empty rather than a crash", "not json at all", "ok", ""],
  ["and so is nothing at all", "", "ok", ""],
];

for (const [name, body, field, want] of jsonCases) {
  const run = sh(`printf '%s' "$BODY" | json_field "$FIELD"`, { BODY: body, FIELD: field });
  check(name, run.out, want);
  check(`${name} — without failing the caller`, run.status, 0);
}


// the control plane's installer wizard, its scrapes, the URL daemons dial and what the relay is made of
const installLines = readFileSync(join(deployDir, "install.sh"), "utf8").split("\n");
const deployLines = readFileSync(join(deployDir, "deploy.sh"), "utf8").split("\n");
const mainSource = readFileSync(join(repoRoot, "packages/control-plane/src/main.ts"), "utf8");

/** One line of a shell file, found by prefix; a miss counts as a failure and returns a failing command. */
function lineIn(file: string, lines: readonly string[], what: string, startsWith: string): string {
  const found = lines.find((line) => line.trim().startsWith(startsWith));
  if (found === undefined) {
    failures += 1;
    process.stdout.write(`  FAIL  ${file} no longer holds ${what}\n        looked for a line starting  ${startsWith}\n`);
    return "false # not found";
  }
  return found.trim();
}

/** Lines from startsWith to the next line at the same indentation equal to endsWith; indentation stands in for brace matching. */
function blockIn(file: string, lines: readonly string[], what: string, startsWith: string, endsWith: string): string {
  const start = lines.findIndex((line) => line.trim().startsWith(startsWith));
  const indent = start === -1 ? "" : (/^\s*/.exec(lines[start] as string)?.[0] ?? "");
  const end = lines.findIndex((line, i) => i > start && line === `${indent}${endsWith}`);
  if (start === -1 || end === -1) {
    failures += 1;
    process.stdout.write(`  FAIL  ${file} no longer holds ${what}\n        looked for  ${startsWith} … ${endsWith}\n`);
    return "false # not found";
  }
  return lines.slice(start, end + 1).join("\n");
}

/** One case arm, from its label to the closing ;; two columns deeper; empty on a miss. */
function armOf(block: string, label: string): string {
  const lines = block.split("\n");
  const start = lines.findIndex((line) => line.trim() === `${label})`);
  if (start === -1) return "";
  const closer = `${" ".repeat((/^\s*/.exec(lines[start] ?? "")?.[0].length ?? 0) + 2)};;`;
  const end = lines.findIndex((line, i) => i > start && line === closer);
  return end === -1 ? "" : lines.slice(start, end + 1).join("\n");
}

const installLine = (what: string, startsWith: string): string => lineIn("install.sh", installLines, what, startsWith);
const installBlock = (what: string, startsWith: string, endsWith: string): string =>
  blockIn("install.sh", installLines, what, startsWith, endsWith);
const deployBlock = (what: string, startsWith: string, endsWith: string): string =>
  blockIn("deploy.sh", deployLines, what, startsWith, endsWith);

/** What a rendered bootstrap line carries where `main.ts` interpolates. */
const BOOTSTRAP_KEY = "rk_ZGVwbG95Y2hlY2sta2V5";
const BOOTSTRAP_PASSWORD = "ZGVwbG95Y2hlY2stcGFzc3dvcmQ";

/** A line main.ts prints when it bootstraps an admin, read from its source with the interpolations filled in. */
function printedLine(what: string, marker: string, values: Record<string, string> = {}): string {
  const bodies = [...mainSource.matchAll(/console\.log\((?:`([^`]*)`|"([^"]*)")\)/g)].map((m) => m[1] ?? m[2] ?? "");
  const body = bodies.find((line) => line.includes(marker));
  if (body === undefined) {
    failures += 1;
    process.stdout.write(`  FAIL  main.ts no longer prints ${what}\n        looked for  ${marker}\n`);
    return `<${what} is gone>`;
  }
  const filled: Record<string, string> = {
    "key.key": BOOTSTRAP_KEY,
    password: BOOTSTRAP_PASSWORD,
    name: "admin",
    userId: "u_deploycheck",
    ...values,
  };
  return body.replace(/\$\{([^}]+)\}/g, (_whole, expr: string) => filled[expr] ?? `<${expr}>`);
}

const keyLine = printedLine("the admin's API key", "API key: ");
const passwordLine = printedLine("the generated admin password", "admin password: ");
const passwordSourceLine = printedLine("where a supplied password came from", "admin password source: ");
const shownOnceLine = printedLine("the shown-once notice", "Shown once");

/** The block as compose logs print it; the installer's leading-space anchor would not survive a journal prefix. */
function bootstrapLog(name: string, ...body: string[]): string {
  return ["", printedLine("the bootstrapped-user line", "bootstrapped admin user", { name }), ...body, shownOnceLine, ""].join("\n");
}

const scrapeKey = installLine("the API-key scrape", "_key=$(printf");
const scrapePw = installLine("the admin-password scrape", "_pw=$(printf");
const scrapePwSrc = installLine("the password-source scrape", "_pw_src=$(printf");

/** All three of the installer's scrapes, against one log. */
function scrape(log: string): { key: string; pw: string; src: string } {
  const run = sh(
    ["_log=$LOGFIXTURE", scrapeKey, scrapePw, scrapePwSrc, 'printf "%s\\n%s\\n%s" "$_key" "$_pw" "$_pw_src"'].join("\n"),
    { LOGFIXTURE: log },
  );
  const [key = "", pw = "", src = ""] = run.out.split("\n");
  return { key, pw, src };
}

process.stdout.write("\nscraping a one-time credential out of a log\n");

{
  const generated = scrape(bootstrapLog("admin", keyLine, passwordLine));
  check("the generated password is scraped exactly", generated.pw, BOOTSTRAP_PASSWORD);
  check("and the key off the line above it", generated.key, BOOTSTRAP_KEY);
  check("with nothing claiming the password came from the environment", generated.src, "");

  const supplied = scrape(bootstrapLog("admin", keyLine, passwordSourceLine));
  check("a supplied password yields no scraped password at all", supplied.pw, "");
  check("the source marker is what says so instead", supplied.src, "1");
  check("and the key is still read on that arm", supplied.key, BOOTSTRAP_KEY);
  check("main.ts's second arm no longer carries the marker that means a value follows", /^ *admin password: /.test(passwordSourceLine), false);

  const historic = scrape(bootstrapLog("admin", keyLine, "  admin password: taken from REEMOAT_CP_BOOTSTRAP_ADMIN_PASSWORD (not printed)"));
  check("a marker line carrying a sentence rather than a value scrapes to nothing", historic.pw, "");
  check("and never to the last word of that sentence", historic.pw === "printed)", false);

  // The hostile line goes last: both scrapes end in tail -1, so only a later line can beat an anchor.
  const hostileName = "x API key: rk_evil admin password: not-a-password";
  const hostile = scrape(
    ["", keyLine, passwordLine, shownOnceLine, printedLine("the bootstrapped-user line", "bootstrapped admin user", { name: hostileName }), ""].join("\n"),
  );
  check("a name carrying both markers feeds neither scrape, wherever it lands", [hostile.key, hostile.pw], [BOOTSTRAP_KEY, BOOTSTRAP_PASSWORD]);
  check("and the source marker is not fooled by it either", hostile.src, "");
}

process.stdout.write("\nwaiting for the second line to arrive\n");

const breakLine = installLine("the capture loop's exit condition", 'if [ -n "$_key" ]');

// `for` wraps the line because `break` outside a loop is not a statement.
function loopDecision(key: string, pw: string, src: string): string {
  return sh(
    ['_key="$K"; _pw="$P"; _pw_src="$S"', "for _once in 1; do", breakLine, "  printf keep-waiting", "  exit 0", "done", "printf broke"].join("\n"),
    { K: key, P: pw, S: src },
  ).out;
}

check("both lines present is the ordinary exit", loopDecision(BOOTSTRAP_KEY, BOOTSTRAP_PASSWORD, ""), "broke");
check("a key with no password yet keeps waiting", loopDecision(BOOTSTRAP_KEY, "", ""), "keep-waiting");
check("a key beside the source marker is enough, because no password is coming", loopDecision(BOOTSTRAP_KEY, "", "1"), "broke");
check("a password with no key yet keeps waiting too", loopDecision("", BOOTSTRAP_PASSWORD, ""), "keep-waiting");
check("and an empty log waits", loopDecision("", "", ""), "keep-waiting");

process.stdout.write("\nreporting a credential, or its absence\n");

const reportBlock = installBlock("the three-outcome password report", 'if [ -n "$_pw" ]; then', "fi");

function report(pw: string, src: string): string {
  return sh(
    ['_pw="$P"; _pw_src="$S"; _cp_ui="https://cp.example"; _admin_name=admin; ENV_FILE=/dev/null', reportBlock].join("\n"),
    { P: pw, S: src },
  ).out;
}

check("a scraped password is printed under the marker", report(BOOTSTRAP_PASSWORD, "").includes(`admin password: ${BOOTSTRAP_PASSWORD}`), true);

{
  const supplied = report("", "1");
  check("a supplied password says where it came from", supplied.includes("admin password source:"), true);
  check("without writing the marker that promises a value", supplied.includes("admin password: "), false);

  const lost = report("", "");
  check("a password that never arrived is never printed as an empty one", lost.includes("admin password: "), false);
  check("it says the line did not appear", /did not appear/.test(lost), true);
  check("and names a way back that still exists", /Settings → Server settings|reset link/.test(lost), true);
  check("and names neither deleted command", /admin passwd|admin key/.test(lost), false);
}

process.stdout.write("\ncreating the first person\n");

{
  const run = sh(
    [
      'cpctl() { printf "%s" "$FIXTURE"; }',
      "_person=alice",
      installLine("the daemon path's adduser call", '_created=$(cpctl admin adduser "$_person" --json)'),
      installLine("the id it reads out of that response", "_owner=$(printf"),
      installLine("the one-time password beside it", "_opw=$(printf"),
      'printf "%s|%s" "$_owner" "$_opw"',
    ].join("\n"),
    { FIXTURE: '{"id":"u_7","password":"kZ3-one-time"}' },
  );
  check("the daemon wizard keeps both the id and the one-time password", run.out, "u_7|kZ3-one-time");

  // The fixture still carries apiKey on purpose: the installer must ignore a field it does not read.
  const two = sh(
    [
      '_created="$FIXTURE"',
      installLine("the id of the first person", "_uid=$(printf"),
      installLine("their one-time password", "_upw=$(printf"),
      'printf "%s|%s" "$_uid" "$_upw"',
    ].join("\n"),
    { FIXTURE: '{"id":"u_9","password":"pw-9","apiKey":"rk_9"}' },
  );
  check("and the control plane's block keeps both of its fields", two.out, "u_9|pw-9");

  check(
    "and it no longer reads a field the route cannot return",
    installLines.some((line) => line.includes("json_field apiKey")),
    false,
  );
  check(
    "nor prints the variable that held it",
    installLines.some((line) => line.includes("_akey")),
    false,
  );

  const piped = installLines.filter(
    (line) => !line.trim().startsWith("#") && /cpctl admin adduser.*\|\s*json_field/.test(line),
  );
  check("and no adduser response anywhere is read through a pipe that consumes it", piped, []);
}

process.stdout.write("\nthe URL daemons will dial\n");

{
  const relayCase = installBlock("the relay URL's default", "_rurl_host=$_rhost", "esac");
  const relayPick = installBlock("the default it settles on", "_rurl_name=$(host_name)", "fi");
  const relayAsk = installLine("the prompt that offers it", '_rurl=$(ask "URL daemons will dial"');

  // `exec </dev/null` makes `ask` return its default instead of blocking; `host_name` and `lan_address` are stubbed.
  const relayDefault = (rhost: string, host: string, lan: string, name = ""): string =>
    sh(
      [
        `lan_address() { printf '%s' "$LAN"; }`,
        `host_name() { printf '%s' "$NAME"; }`,
        '_rhost="$RHOST"; _host="$HOST"; _rport=7889',
        relayCase,
        relayPick,
        "exec </dev/null",
        relayAsk,
        'printf "%s" "$_rurl"',
      ].join("\n"),
      { RHOST: rhost, HOST: host, LAN: lan, NAME: name },
    ).out;

  check(
    "a host with a name is offered that name, over https",
    relayDefault("203.0.113.7", "127.0.0.1", "192.168.1.5", "relay.example.com"),
    "https://relay.example.com",
  );
  check(
    "and the name wins over every address the interview collected",
    relayDefault("0.0.0.0", "0.0.0.0", "192.168.1.5", "cp.example.com"),
    "https://cp.example.com",
  );

  check(
    "a host with no name still gets the address it gave for the relay",
    relayDefault("203.0.113.7", "127.0.0.1", "192.168.1.5"),
    "http://203.0.113.7:7889",
  );
  check(
    "including when that address is loopback and the API is the wide one",
    relayDefault("127.0.0.1", "0.0.0.0", "192.168.1.5"),
    "http://127.0.0.1:7889",
  );

  for (const wildcard of ["0.0.0.0", "*", "::"] as const) {
    check(
      `a relay bound to ${wildcard} falls back to the default-route address`,
      relayDefault(wildcard, "127.0.0.1", "192.168.1.5"),
      "http://192.168.1.5:7889",
    );
  }
  check(
    "and behind that the address already confirmed for the API",
    relayDefault("0.0.0.0", "203.0.113.9", ""),
    "http://203.0.113.9:7889",
  );

  const hostNameWith = (answer: string): string =>
    sh(`hostname() { printf '%s\\n' "$ANSWER"; }\nhost_name`, { ANSWER: answer }).out;
  check("a dotted name is a name", hostNameWith("relay.example.com"), "relay.example.com");
  check("a bare label is not", hostNameWith("ubuntu"), "");
  check("and neither is mDNS", hostNameWith("laptop.local"), "");
  check("nor is nothing at all", hostNameWith(""), "");

  const warned = installLines.filter((line) => line.includes("every machine in the fleet, by hand"));
  check("the prompt says what changing it later costs", warned.length, 1);

  const unassigned = installLines.filter((line) => !line.trim().startsWith("#") && /\$\{?_lan\b/.test(line));
  check("and no line builds a default out of a variable nothing assigns", unassigned, []);
}

process.stdout.write("\nwhat the relay is made of\n");

{
  const deployScript = readFileSync(join(deployDir, "deploy.sh"), "utf8");
  const assigned = /^RELAY_INPUTS='([^']*)'$/m.exec(deployScript);
  check("deploy.sh assigns RELAY_INPUTS as a single-quoted literal", assigned !== null, true);

  const pattern = new RegExp(assigned?.[1] ?? "(?!)");

  const entry = join(repoRoot, "packages/control-plane/src/relay/main.ts");
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/\bfrom\s+"(\.[^"]*)"/g)) {
      const specifier = match[1] as string;
      const resolved = join(dirname(file), specifier.replace(/\.js$/, ".ts"));
      if (existsSync(resolved)) queue.push(realpathSync(resolved));
    }
  }

  const reached = [...seen]
    .map((file) => file.slice(realpathSync(repoRoot).length + 1))
    .sort();
  check("the relay entry reaches more than itself, so the walk really walked", reached.length > 5, true);
  check("and it reaches the root src/ files the image copies by name", reached.includes("src/relay/protocol.ts"), true);

  const uncovered = reached.filter((file) => !pattern.test(file));
  check("every file the relay is built from is an input that recreates it", uncovered, []);

  check("the schema is an input even though nothing imports it", pattern.test("packages/control-plane/src/schema.sql"), true);
  check("and so are the manifests that decide what runs it", [
    pattern.test("package.json"),
    pattern.test("pnpm-lock.yaml"),
  ], [true, true]);

  check("but a web-only change is not", [
    pattern.test("packages/web/src/ui/Composer.tsx"),
    pattern.test("packages/web/src/store.ts"),
  ], [false, false]);
  check("nor a route or a template on the API", [
    pattern.test("packages/control-plane/src/app.ts"),
    pattern.test("packages/control-plane/src/mail/templates.ts"),
  ], [false, false]);
  check("but a settings change now does, because the relay reads one", [
    pattern.test("packages/control-plane/src/settings.ts"),
    pattern.test("packages/control-plane/src/quota.ts"),
  ], [true, true]);
  check("nor anything that is only the daemon's", [
    pattern.test("src/session.ts"),
    pattern.test("src/registry.ts"),
    pattern.test("scripts/daemon.ts"),
  ], [false, false, false]);

  // The secret that opens the wrapped signing keys is the API's alone: the relay shares the database file.
  const reads = (file: string): boolean => /process\.env\[\s*"REEMOAT_CP_KEY_SECRET"\s*\]|process\.env\.REEMOAT_CP_KEY_SECRET/.test(readFileSync(file, "utf8"));
  check("the API's entry reads the key secret", reads(join(repoRoot, "packages/control-plane/src/main.ts")), true);
  check("and nothing the relay is built from does", [...seen].filter(reads), []);
  check(
    "nor does the relay's entry hand one to the key module",
    /configureKeySecret/.test(readFileSync(entry, "utf8")),
    false,
  );
  const compose = readFileSync(join(deployDir, "docker/compose.yml"), "utf8");
  const relayService = compose.slice(compose.indexOf("\n  relay:\n"));
  const apiService = compose.slice(compose.indexOf("\n  control-plane:\n"), compose.indexOf("\n  relay:\n"));
  check("compose pins it empty on the relay, where environment: beats the shared env file", /^\s+REEMOAT_CP_KEY_SECRET: ""$/m.test(relayService), true);
  check("and leaves the API's to the env file", /^\s+REEMOAT_CP_KEY_SECRET:/m.test(apiService), false);
}


// what restarting each of three services costs
  const services = sh('printf "%s" "$SERVICES"').out.trim().split(/\s+/);
  check("SERVICES is the three this file knows about", services, ["daemon", "control-plane", "relay"]);

  const announced = (list: string): string[] =>
    sh(`act_list=${JSON.stringify(list)}\n${announce}`)
      .out.split("\n")
      .filter((line) => line.length > 0);

  check(
    "every service announces something",
    services.map((svc) => announced(svc).length > 0),
    services.map(() => true),
  );
  check(
    "and each names the service it is about",
    services.map((svc) => (announced(svc)[0] ?? "").startsWith(`restart: ${svc} `)),
    services.map(() => true),
  );
  check("so no two of them say the same thing", new Set(services.map((svc) => announced(svc)[0])).size, services.length);

  check("and a name that is no service announces nothing at all", announced("nonesuch"), []);

  const saysTunnelsDrop = (svc: string): boolean => /\bdrops?\b/i.test(announced(svc).join(" "));
  check("the relay's line is the one that says tunnels drop", saysTunnelsDrop("relay"), true);
  check("and the control plane's does not, because after the split it does not", saysTunnelsDrop("control-plane"), false);

// what may close the door on the one-time key
process.stdout.write("\nwhat may close the door on the one-time key\n");

{
  const relayStart = installBlock(
    "the relay's own start",
    'if [ "$SERVICE" = control-plane ] && [ "$START_FAILED" = "0" ]; then',
    "fi",
  );
  const keyGate = installLine("the admin-key gate", 'if [ "$SERVICE" = control-plane ] && [ ! -f "$CPCTL_ENV" ]');

  // The gate line carries its own `if … ; then`, so only the arms are supplied here.
  const gateAfterRelay = (startFailed: string, startRc: string, healthRc: string): string => {
    const out = sh(
      [
        "SERVICE=control-plane",
        `CPCTL_ENV=${join(sandbox, "no-such-cpctl-env")}`,
        `START_FAILED=${startFailed}`,
        "HEALTH_FAILED=0",
        "RELAY_FAILED=0",
        `svc_start() { return ${startRc}; }`,
        `wait_healthy() { return ${healthRc}; }`,
        "log_hint() { printf 'logs-for-%s' \"$1\"; }",
        relayStart,
        `${keyGate} printf 'GATE=open'; else printf 'GATE=shut'; fi`,
        'printf " START=%s RELAY=%s\\n" "$START_FAILED" "$RELAY_FAILED"',
      ].join("\n"),
    ).out;
    return (/GATE=\w+ START=\d RELAY=\d/.exec(out) ?? ["(no verdict)"])[0] as string;
  };

  check("with everything up, the key is captured", gateAfterRelay("0", "0", "0"), "GATE=open START=0 RELAY=0");
  check("a relay that will not start does not close it", gateAfterRelay("0", "1", "0"), "GATE=open START=0 RELAY=1");
  check("nor does one that starts and will not answer", gateAfterRelay("0", "0", "1"), "GATE=open START=0 RELAY=1");
  check("but a control plane that never started still does", gateAfterRelay("1", "0", "0"), "GATE=shut START=1 RELAY=0");

  const finalReport = installBlock(
    "the deferred failure report",
    'if [ "$START_FAILED" != "0" ] || [ "$HEALTH_FAILED" != "0" ] || [ "$RELAY_FAILED" != "0" ]; then',
    "fi",
  );
  const reported = (startFailed: string, healthFailed: string, relayFailed: string): Run =>
    sh(
      [
        "SERVICE=control-plane",
        "log_hint() { printf 'logs-for-%s' \"$1\"; }",
        `START_FAILED=${startFailed}`,
        `HEALTH_FAILED=${healthFailed}`,
        `RELAY_FAILED=${relayFailed}`,
        finalReport,
      ].join("\n"),
    );

  const clean = reported("0", "0", "0");
  check("nothing failed, so nothing is reported and the status is zero", [clean.status, clean.err], [0, ""]);

  const relayOnly = reported("0", "0", "1");
  check("a relay-only failure still fails the install", relayOnly.status, 1);
  check("and names the relay's own logs", relayOnly.err.includes("logs-for-relay"), true);
  check(
    "without claiming the control plane is the thing that is down",
    relayOnly.err.includes("is installed but is not answering"),
    false,
  );

  const apiOnly = reported("0", "1", "0");
  check("an API-only failure names the API's logs", apiOnly.err.includes("logs-for-control-plane"), true);
  check("and not the relay's", apiOnly.err.includes("logs-for-relay"), false);

  const both = reported("0", "1", "1");
  check(
    "and when both are down, both are named",
    [both.err.includes("logs-for-control-plane"), both.err.includes("logs-for-relay"), both.status],
    [true, true, 1],
  );
}


// backup.sh, and built here or pulled
process.stdout.write("\nthe backup\n");

{
  const backup = join(deployDir, "backup.sh");
  check("there is a backup script at all", existsSync(backup), true);
  check("and it is executable", (statSync(backup).mode & 0o111) !== 0, true);

  const text = readFileSync(backup, "utf8");
  check("it takes SQLite's own consistent snapshot", text.includes("VACUUM INTO"), true);
  check("and never tars or copies the volume out from under a live writer", /\bcp -r|tar .*var\/lib\/reemoat/.test(text), false);
  check("every snapshot is verified before it counts as one", text.includes("integrity_check"), true);
  check("and kept at 0600, like the database it came from", text.includes('chmod 600 "$OUT.part"'), true);
  check(
    "retention only ever names files this script wrote",
    text.includes('"$DIR"/control-plane-*.db') && !/rm -f "\$DIR"\/\*/.test(text),
    true,
  );

  const run = (args: string): { status: number; err: string } => {
    const result = spawnSync("sh", [backup, ...args.split(" ").filter((part) => part.length > 0)], {
      encoding: "utf8",
      env: { ...process.env, HOME: home, PATH: process.env["PATH"] ?? "" },
    });
    return { status: result.status ?? -1, err: `${result.stderr}${result.stdout}` };
  };

  const badKeep = run("--keep never");
  check("a retention count that is not a number is refused", badKeep.status, 2);
  check("naming what was actually typed", badKeep.err.includes("never"), true);
  check("and an unknown flag is refused rather than ignored", run("--nope").status, 2);
  check("with nothing created on the way to the refusal", existsSync(join(home, ".reemoat", "backups")), false);
}

process.stdout.write("\nbuilt here, or pulled\n");

{
  const cpEnv = join(home, ".reemoat", "control-plane.env");
  mkdirSync(dirname(cpEnv), { recursive: true });

  const ref = (env: Record<string, string> = {}): string => sh('printf "%s" "$(cp_image_ref)"', env).out;
  const source = (env: Record<string, string> = {}): string => sh('printf "%s" "$(cp_image_source)"', env).out;

  check("with nothing set, the local build tag", ref(), "reemoat/control-plane:current");
  check("which means this host builds", source(), "build");
  check("the environment wins when it speaks", ref({ REEMOAT_CP_IMAGE: "ghcr.io/x/y:v1" }), "ghcr.io/x/y:v1");
  check("and a registry-qualified ref means pull", source({ REEMOAT_CP_IMAGE: "ghcr.io/x/y:v1" }), "pull");
  check("a port counts as a registry too", source({ REEMOAT_CP_IMAGE: "localhost:5000/y:v1" }), "pull");
  check("a bare name does not", source({ REEMOAT_CP_IMAGE: "someone/control-plane:v1" }), "build");

  writeFileSync(cpEnv, "REEMOAT_CP_IMAGE='ghcr.io/rends-east/reemoat/control-plane:v0.4.0'\n", { mode: 0o600 });
  check("the env file is read when the environment is silent", ref(), "ghcr.io/rends-east/reemoat/control-plane:v0.4.0");
  check("and that is enough to put the host in pull mode", source(), "pull");
  check("but the environment still wins over it", ref({ REEMOAT_CP_IMAGE: "reemoat/control-plane:current" }), "reemoat/control-plane:current");

  const bad = sh("cp_image_source", { REEMOAT_CP_SOURCE: "nonsense" });
  check("an unknown REEMOAT_CP_SOURCE is refused", bad.status, 2);
  check("naming what was typed", bad.err.includes("nonsense"), true);
  check("and the override is honoured when it is one of the two", source({ REEMOAT_CP_IMAGE: "ghcr.io/x/y:v1", REEMOAT_CP_SOURCE: "build" }), "build");

  const composeSource = readFileSync(join(deployDir, "compose.sh"), "utf8");
  const deploySource = readFileSync(join(deployDir, "deploy.sh"), "utf8");
  const codeOf = (src: string): string =>
    src.split("\n").filter((line) => !/^\s*#/.test(line)).join("\n");
  check(
    "no script writes the image default out for itself",
    [codeOf(composeSource), codeOf(deploySource)].map((src) => /reemoat\/control-plane:current/.test(src)),
    [false, false],
  );
  check(
    "and both reach it through the resolver",
    [/cp_image_ref/.test(codeOf(composeSource)), /cp_image_source/.test(codeOf(deploySource))],
    [true, true],
  );
  check(
    "including the fingerprint the relay recreate decision reads",
    /cp_image_fingerprint\(\)[\s\S]{0,400}cp_image_ref/.test(readFileSync(join(deployDir, "lib.sh"), "utf8")),
    true,
  );
  check(
    "and lib.sh itself writes the default once, in the resolver",
    codeOf(readFileSync(join(deployDir, "lib.sh"), "utf8")).match(/reemoat\/control-plane:current/g)?.length,
    1,
  );

  // Answers with the image name it was asked about, so what each function inspects is the output.
  const inspected = join(tmp("cpimage-"), "docker");
  writeFileSync(inspected, '#!/bin/sh\nfor a in "$@"; do last=$a; done\nprintf \'%s\' "$last"\n');
  chmodSync(inspected, 0o755);
  const asks = (fn: string): string => sh(`printf "%s" "$(${fn})"`, { REEMOAT_DOCKER: inspected }).out;
  check(
    "the id install.sh prints is of the image the fingerprint reads, when only the env file names it",
    [asks("cp_image_id"), asks("cp_image_fingerprint")],
    ["ghcr.io/rends-east/reemoat/control-plane:v0.4.0", "ghcr.io/rends-east/reemoat/control-plane:v0.4.0"],
  );

  rmSync(cpEnv, { force: true });
}


// taking a container away
process.stdout.write("\ntaking a service away again\n");

{
  const refused = sh('svc_uninstall control-plane');
  check("uninstalling a container is refused", refused.status !== 0, true);
  check("and says what to run instead", refused.err.includes("compose.sh down"), true);
  check("naming no unit, because there is none", refused.err.includes("LaunchAgents"), false);
}


// the two stacks sharing names
  const theirs = readFileSync(join(deployDir, "docker/compose.yml"), "utf8");
  check("and no name of this stack is one of the control plane's", ["postgres", "identity", "team", "team-db", "team-identity", "team-files", "reemoat/team-identity:current"].filter((name) => theirs.includes(` ${name}:`) || theirs.includes(`${name}\n`)), []);

// render_unit refusing a containerised service
{
  const run = sh('INIT_SYSTEM=launchd; render_unit control-plane "$T"', { T: join(sandbox, "never") });
  check("the control plane has no unit to render", run.status, 2);
  check("and nothing was written where one was asked for", existsSync(join(sandbox, "never")), false);
}
