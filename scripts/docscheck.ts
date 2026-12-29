#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join as joined, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Holds the documentation to what it claims: the AGENTS.md budget, Q-citations, DECISIONS.md symbols against source, the index counts, rule globs, and comments of two lines at most. */

const root = new URL("../", import.meta.url);
// A Windows checkout has backslashes and CRLF; everything below compares with "/" and "\n".
const join = (...parts: string[]): string => joined(...parts).replaceAll(sep, "/");
// Each pass checks the same snapshot. The cache lives only for this invocation.
const texts = new Map<string, string>();
function textOf(path: string): string {
  const cached = texts.get(path);
  if (cached !== undefined) return cached;
  const text = readFileSync(path, "utf8").replaceAll("\r\n", "\n");
  texts.set(path, text);
  return text;
}
const ROOT = join(fileURLToPath(root));
let failures = 0;

function check(name: string, got: unknown, want: unknown): void {
  if (JSON.stringify(got) === JSON.stringify(want)) {
    process.stdout.write(`  ok    ${name}\n`);
    return;
  }
  failures += 1;
  process.stdout.write(`  FAIL  ${name}\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}\n`);
}

function read(rel: string): string {
  return textOf(join(ROOT, rel));
}

/** The only copy of the ceiling. Codex cuts what is past 32 KiB without a word. */
const MAX_AGENTS_MD_BYTES = 16_000;

/** Per-rule ceiling: every rule matching a file is loaded on each Read of it, so a rule at the wall wants cutting, not raising (Q4.130). */
const MAX_RULE_CHARS: number | null = 15_000;

/** Rule paths: globs are matched against these too, so a directory outside the list can never be scoped. */
const SOURCE_DIRS = ["src", "scripts", "deploy", "packages", ".github", "plugins"];
// rs is safe only because SKIP_DIR skips target; toml is out because Cargo.lock would let stale symbols resolve.
const SOURCE_EXT = /\.(ts|tsx|js|mjs|rs|sql|sh|yml|yaml|json|in|md)$/;
// target holds gigabytes of build metadata that would let stale symbols resolve.
const SKIP_DIR = /^(node_modules|dist|target|\.git|\.gstack)$/;

/** Named one at a time: listing the root would take in pnpm-lock.yaml and let stale symbols resolve to package names. */
const ROOT_FILES = ["README.md", "SECURITY.md", "THIRD-PARTY.md"];

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir)) {
    if (SKIP_DIR.test(e)) continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) {
      walk(p, out);
    } else out.push(p);
  }
  return out;
}

/** Excluded from the corpus, or its pinned lists would resolve against themselves. */
const SELF = join(ROOT, "scripts/docscheck.ts");

const allFiles = [
  ...SOURCE_DIRS.flatMap((d) => walk(join(ROOT, d))),
  ...ROOT_FILES.map((f) => join(ROOT, f)).filter((p) => existsSync(p)),
];
const sourceFiles = allFiles.filter((p) => SOURCE_EXT.test(p) && !p.includes("/docs/") && p !== SELF);
// The record cites what is kept and not run as well, so a symbol of it still resolves; no other check here reads `legacy/`.
const kept = walk(join(ROOT, "legacy")).filter((p) => SOURCE_EXT.test(p));
function mentionsIn(files: string[]): (symbol: string) => boolean {
  // A citation is at least five identifier characters. Keep each word once, including for substring matches.
  const names = new Set<string>();
  for (const file of files) {
    for (const match of textOf(file).matchAll(/[\w$]{5,}/g)) names.add(match[0]);
  }
  const words = [...names].join(" ");
  return (symbol) => names.has(symbol) || words.includes(symbol);
}
const inSource = mentionsIn(sourceFiles);
const inLegacy = mentionsIn(kept);

const decisions = read("docs/DECISIONS.md");
// CLAUDE.md only imports it, for Claude Code; every other program reads it by itself.
const agentsMd = read("AGENTS.md");
const readme = read("README.md");

const RULES_DIR = join(ROOT, ".claude/rules");
const ruleFiles = existsSync(RULES_DIR)
  ? readdirSync(RULES_DIR).filter((f) => f.endsWith(".md")).sort()
  : [];

process.stdout.write("\nthe budget, and the one place it is written down\n");

check("CLAUDE.md is the import of AGENTS.md", read("CLAUDE.md").trim(), "@AGENTS.md");
const bytes = Buffer.byteLength(agentsMd);
process.stdout.write(`  note  AGENTS.md is ${bytes.toLocaleString("en-US")} bytes of ${MAX_AGENTS_MD_BYTES.toLocaleString("en-US")}\n`);
check("AGENTS.md is within its budget", bytes <= MAX_AGENTS_MD_BYTES, true);

if (ruleFiles.length > 0) {
  const sized = ruleFiles
    .map((f) => [f, textOf(join(RULES_DIR, f)).length] as const)
    .sort((a, b) => b[1] - a[1]);
  const total = sized.reduce((sum, [, n]) => sum + n, 0);
  if (MAX_RULE_CHARS !== null) {
    check(`all rules are within ${MAX_RULE_CHARS} chars`, sized.filter(([, n]) => n > MAX_RULE_CHARS), []);
  }
  const worst = sized[0] ?? (["none", 0] as const);
  const headroom =
    MAX_RULE_CHARS === null
      ? "no per-rule budget until PASS 2"
      : `${Math.round((1 - worst[1] / MAX_RULE_CHARS) * 100)}% of headroom left`;
  process.stdout.write(
    `  note  ${ruleFiles.length} rules, ${total.toLocaleString("en-US")} chars, largest ${worst[0]} at ${worst[1].toLocaleString("en-US")} (${headroom})\n`,
  );
}

process.stdout.write("\nevery decision this repository cites\n");

// The optional letter and the boundary are load-bearing: Q6.10a is a real entry beside Q6.10.
const headingList = [...decisions.matchAll(/^#{3,4} (Q\d+\.\d+[a-z]?)(?= |$)/gm)]
  .map((m) => m[1])
  .filter((q): q is string => q !== undefined);
const headings = new Set(headingList);

// Empty ratchet: a new numbering collision fails here before anybody cites it.
const KNOWN_DUPLICATE_NUMBERS: string[] = [];

// ROOT_FILES is spread in, so a document added there is citation-checked with no second edit; CHANGELOG.md is deliberately out.
const citers: Array<[string, string]> = [
  ["AGENTS.md", agentsMd],
  // Under /docs/, so outside the corpus: listed so its citations are still checked.
  ["docs/RELEASING.md", read("docs/RELEASING.md")],
  ...ROOT_FILES.filter((f) => existsSync(join(ROOT, f))).map((f) => [f, read(f)] as [string, string]),
  ...ruleFiles.map((f) => [`.claude/rules/${f}`, textOf(join(RULES_DIR, f))] as [string, string]),
  ...sourceFiles
    .filter((p) => /\.(ts|tsx)$/.test(p))
    .map((p) => [relative(ROOT, p).replaceAll(sep, "/"), textOf(p)] as [string, string]),
];

const dangling: string[] = [];
let cited = 0;
for (const [where, text] of citers) {
  for (const m of text.matchAll(/\bQ\d+\.\d+[a-z]?\b/g)) {
    cited += 1;
    const q = m[0];
    if (!headings.has(q)) dangling.push(`${q} (${where})`);
  }
}
process.stdout.write(`  note  ${cited} citations across ${citers.length} files, ${headingList.length} headings to resolve against\n`);
check("every Q-citation names a real entry", dangling, []);

process.stdout.write("\nevery symbol the decision record cites\n");

/** Names from outside this repository, listed rather than found by searching node_modules, where a stale internal name could match a dependency's. */
const FOREIGN = new Set([
  // The platforms' own names.
  "ACTION_CREATE_DOCUMENT",
  "GtkBox",
  "WKWebsiteDataStore",
  "API_KEY_INVALID", // gemini's error string, quoted in the session/authenticate entry
  "AvailableCommandInput", // the ACP schema's own type name, quoted from the spec
  "CLAUDE_CONFIG_DIR", // claude's own env var, named as the remedy for a bypassed permission path
  "CLAUDE_JOB_DIR", // claude's own env var, the gate on its exit handoff for background work
  "isSubagentTask", // `claude-agent-acp`'s own predicate, the reason a backgrounded subagent is announced as nothing
  "replaySessionHistory", // `claude-agent-acp`'s own method, named for what it does *not* replay
  "toolUseId", // claude's own field on a background task record
  "PreToolUse", // a Claude Code hook name
  "TodoWrite", // claude's own tool
  "WINDOW_UPDATE", // an HTTP/2 frame type
  "approvalPolicy", // codex's own session field
  "sandboxPolicy", // codex's own session field
  "clientWidth", // the DOM
  // The File System Access API's own type, quoted in Q7.145 for what it does not carry.
  "FileSystemDirectoryHandle",
  "translateY", // CSS
  // WebKit's own predicate, cited in Q3.638; nothing in this tree declares it.
  "isSelectionRoot",
  "inlineCode", // mdast's own node type, quoted in Q3.639 for what a walk over `children` cannot enter
  "recvBuf", // `yamux-js` internals, in the entry about its broken flow control
  "resOnFinish", // likewise
  "sendWindowUpdate", // likewise
  "readStart", // Node's own `StreamBase`, in the entry about the stream window it credits
  "readStop", // likewise — the half that is wired to an event, where its pair is not
  "isTaskTool", // the adapter's function, not ours — the entry says so explicitly
  // Also the adapter's: what answers a rejected plan with an interrupting deny.
  "applyExitPlanModeSelection",
  "REEMOAT_AGENTS", // an env var that was proposed and never built; the entry says so
  // The ACP schema's own request types, quoted in Q2.224 for carrying no history field.
  "ResumeSessionRequest",
  "LoadSessionRequest",
  // The two adapters' internals, cited in Q6.107 for how each handles a second prompt.
  "turnQueue",
  "activePrompt",
  // claude-agent-acp's, cited in Q2.232 and Q2.233 for where a cycle nobody prompted ends and what it cannot do.
  "AUTONOMOUS_RESULT_ORIGINS",
  "isAutonomousResult",
  "pendingExitPlanContextReset",
  "continuePlanInFreshContext",
  // claude-agent-acp's, cited in Q2.234 for why a new agent never republishes a task list.
  "teardownSession",
  "backgroundTasksChanged",
  "finishLifecycle",
  "takeSnapshot", // WKWebView's own method, how Q3.645 read what WebKit painted
  // cursor-agent's own, cited in Q2.248, Q2.250, Q6.115 and Q6.116: its replay, its model writer and the keys it writes, its config switches, a tool it lists.
  "replayConversationHistory",
  "setCurrentModelWithParameters",
  "selectedModel",
  "modelParameters",
  "hasChangedDefaultModel",
  "modelSelectionHistory",
  "approvalMode",
  "CURSOR_CONFIG_DIR",
  "AGENT_CLI_CREDENTIAL_STORE",
  "CreatePlan",
  // grok's own overlay variables and the claude SDK's permission callback, cited in Q6.118 and Q2.252 for what each does not do here.
  "GROK_CONFIG",
  "GROK_CONFIG_PATH",
  "canUseTool",
  // claude-agent-acp's hold on a turn while its subagents run, cited in Q6.119 for where it holds and where it does not.
  "turnAwaitingSubagents",
  // claude-agent-acp 0.85.1's effort mode, cited in Q6.121 for being medium on every model rather than the CLI's level.
  "recommendedValue",
  // claude-agent-acp's 30 s floor on a cancel, cited in Q2.255 for leaving the query wedged after it.
  "forceCancelGraceMs",
  // The OpenAI SDK's variable and kimi's own retry bound, cited in Q6.124 and Q6.125 for what each did not and did move.
  "OPENAI_BASE_URL",
  "KIMI_LOOP_MAX_RETRIES_PER_STEP",
  // Node's own error code, quoted in Q1.666.
  "ERR_INTERNAL_ASSERTION",
  // This tree's own, deleted: Q1.402, Q1.610 and Q1.630 tell what each asked, and Q1.667 what asks now.
  "emailChangeNeedsProof",
  "proveCurrentPassword",
  "selfProof",
]);

// Deleted with what only the old client used, so they are in git history and not in legacy/; the record still cites them.
const DELETED = ["BackToSignIn", "noModelCalled", "pairFailure", "withoutProviderLabel"];

// Cited by DECISIONS.md and greps to nothing. Pinned by equality so the list can only shrink; triage is outstanding.
const CITED_BUT_UNRESOLVED = [
  "PrefixPattern", "SPINNER_AFTER_MS", "adaptiveLabel", "checkAndFail", "completeCommandExecutionEvent",
  "detectSlashIntent", "elapsedTimeSeconds", "formatUserCode", "looksBinary", "nextStep",
  "remainingText", "scheduleAvailableCommandsUpdate", "subagentRetry",
  "supportsEffort", "totalDurationMs",
];

/** camelCase, PascalCase or CONST_CASE, five characters or more. */
const IDENT = /^(?:[A-Za-z_$][A-Za-z0-9_$]*)$/;
const looksLikeSymbol = (s: string) =>
  s.length >= 5 && IDENT.test(s) && (/[a-z][A-Z]/.test(s) || (/^[A-Z0-9_]+$/.test(s) && s.includes("_")));

const symbols = new Set<string>();
for (const m of decisions.matchAll(/`([^`\n]+)`/g)) {
  const t = (m[1] ?? "").trim();
  if (looksLikeSymbol(t)) symbols.add(t);
}

const unresolved = [...symbols].filter((s) => !FOREIGN.has(s) && !inSource(s) && !inLegacy(s)).sort();
process.stdout.write(`  note  ${symbols.size} symbols cited, ${sourceFiles.length} source files searched\n`);
check("no symbol cited in DECISIONS.md greps to nothing, beyond the known set", unresolved, [...CITED_BUT_UNRESOLVED, ...DELETED].sort());
if (unresolved.length > 0) {
  process.stdout.write(`  debt  ${unresolved.length} cited symbols still resolve to nothing; see CITED_BUT_UNRESOLVED\n`);
}

/** Named by a rule and not this tree's: the adapters' and platforms' own, what was declined, and this script's. */
const RULES_FOREIGN = new Set([
  "shouldEmitToolCall", "yoloMode", "StringOrVec", "defaultAuthMethodId", "promptQueueing",
  "ReferenceError", "requiresKey", "MAX_RULE_CHARS", "SOURCE_DIRS", "claudeCliPath", "startAcpServer",
]);
const staleInRules = ruleFiles.flatMap((f) =>
  [...textOf(join(RULES_DIR, f)).matchAll(/`([^`\n]+)`/g)]
    .map((m) => (m[1] ?? "").replace(/\(.*\)$/, "").split(".").pop() ?? "")
    .filter((s) => looksLikeSymbol(s) && !FOREIGN.has(s) && !RULES_FOREIGN.has(s) && !inSource(s))
    .map((s) => `${s} (${f})`),
);
check("no rule names what the running code no longer has", [...new Set(staleInRules)], []);

process.stdout.write("\nthe index, against the headings it describes\n");

const perGroup = new Map<string, number>();
for (const q of headingList) {
  const g = q.split(".")[0] ?? q;
  perGroup.set(g, (perGroup.get(g) ?? 0) + 1);
}

const seen = new Set<string>();
const duplicated = new Set<string>();
for (const q of headingList) (seen.has(q) ? duplicated : seen).add(q);
check("no Q-number names two entries, beyond the known set", [...duplicated].sort(), [...KNOWN_DUPLICATE_NUMBERS].sort());

const ambiguous = [...new Set(citers.flatMap(([, t]) => [...t.matchAll(/\bQ\d+\.\d+[a-z]?\b/g)].map((m) => m[0])))]
  .filter((q) => duplicated.has(q))
  .sort();
check("no citation names a duplicated number", ambiguous, []);

// Group cells match with or without a link wrapper, since the Groups table is also the table of contents.
const indexed = new Map<string, number>();
for (const m of decisions.matchAll(/^\|\s*\[?\*\*(Q\d+)\*\*\]?(?:\([^)]*\))?\s*\|[^|]*\|\s*(\d+)\s*\|/gm)) {
  if (m[1] !== undefined) indexed.set(m[1], Number(m[2]));
}

check("the index names every group that has entries", [...perGroup.keys()].sort(), [...indexed.keys()].sort());
for (const [g, n] of [...indexed].sort()) check(`the index count for ${g}`, n, perGroup.get(g) ?? 0);

const statedTotal = /\|\s*\|\s*\|\s*\*\*(\d+)\*\*\s*\|/.exec(decisions);
check("the index states a total", statedTotal !== null, true);
if (statedTotal) check("the stated total is the real one", Number(statedTotal[1] ?? -1), headingList.length);

// The paragraph under the table contrasts the total with the count at one heading depth, derived here that way on purpose.
const shallowHeadings = [...decisions.matchAll(/^### (Q\d+\.\d+[a-z]?)(?= |$)/gm)].length;
const explained = /it says (\d+) rather than the (\d+)\b/.exec(decisions);
check("the paragraph under the table explains a total", explained !== null, true);
if (explained) {
  check("the explained total is the real one", Number(explained[1] ?? -1), headingList.length);
  check("the one-depth count it contrasts with is the real one", Number(explained[2] ?? -1), shallowHeadings);
}

const inReadme = /`docs\/DECISIONS\.md`[^\n]*?\b(\d+)\s+entries/.exec(readme);
check("README.md quotes an entry count", inReadme !== null, true);
if (inReadme) check("README.md's entry count is the real one", Number(inReadme[1] ?? -1), headingList.length);

for (const [where, text, pattern] of [
  [".github/ISSUE_TEMPLATE/config.yml", read(".github/ISSUE_TEMPLATE/config.yml"), /\b(\d+)\s+entries/],
] as const) {
  const found = pattern.exec(text);
  check(`${where} quotes an entry count`, found !== null, true);
  if (found) check(`${where}'s entry count is the real one`, Number(found[1] ?? -1), headingList.length);
}

process.stdout.write("\nthe counts this documentation states about the code\n");

// Counted on route registrations at the start of a line; a looser pattern would count a Map read in server.ts as a route.
const ROUTE = /^\s*app\.(get|post|put|patch|delete|all)\(/gm;
const countRoutes = (rel: string): number => [...read(rel).matchAll(ROUTE)].length;

const daemonRoutes = countRoutes("src/server.ts");
const cpRoutes = countRoutes("packages/control-plane/src/app.ts");
process.stdout.write(`  note  ${daemonRoutes} daemon routes, ${cpRoutes} control-plane routes\n`);

const api = read("docs/API.md");
const apiDaemon = /^## The daemon — (\d+) routes$/m.exec(api);
const apiCp = /^## The control plane — (\d+) routes$/m.exec(api);
check("docs/API.md names a daemon route count", apiDaemon !== null, true);
if (apiDaemon) check("and it is the real one", Number(apiDaemon[1] ?? -1), daemonRoutes);
check("docs/API.md names a control-plane route count", apiCp !== null, true);
if (apiCp) check("and it is the real one", Number(apiCp[1] ?? -1), cpRoutes);

const readmeRoutes = /`docs\/API\.md`[^\n]*?\b(\d+)\s+routes/.exec(readme);
check("README.md quotes a route total", readmeRoutes !== null, true);
if (readmeRoutes) {
  check("README.md's route total is both services added up", Number(readmeRoutes[1] ?? -1), daemonRoutes + cpRoutes);
}

// The installer URL is derived from SOURCE_URL and the asset ci-release.sh uploads, never from installCommand, which carries a fleet's own origin.
{
  const appSource = read("packages/control-plane/src/app.ts");
  const sourceUrl = /^const SOURCE_URL = "([^"]+)";$/m.exec(appSource)?.[1] ?? "";
  check("app.ts still declares SOURCE_URL as a plain literal", sourceUrl.length > 0, true);

  // Read off the gh release create call, as its last file argument; a second file there is its own failure, so the README check keeps measuring the installer.
  const release = read("deploy/ci-release.sh");
  const createCall = /"\$GH" release create(?:[^\n]*\\\n)*[^\n]*/.exec(release)?.[0] ?? "";
  check("ci-release.sh still creates the release with gh", createCall.length > 0, true);
  const workFiles = [...createCall.matchAll(/\$RELEASE_WORK\/([A-Za-z0-9._-]+)"/g)].map((m) => m[1] ?? "");
  check("exactly one $RELEASE_WORK file is named on that call", workFiles.length, 1);
  const asset = workFiles.at(-1) ?? "";
  check("ci-release.sh uploads a named installer asset", asset.length > 0, true);

  const expected = `curl -fsSL https://team.example/${asset} | sh`;
  check("README.md's one-liner takes that file from the reader's own server", readme.includes(expected), true);
  check("and so does deploy/README.md", read("deploy/README.md").includes(expected), true);
  // `latest` is the older system's release until its owner turns it off.
  check("neither pipes the repository's latest one into a shell", /releases\/latest\/download[^\n]*\| sh/.test(readme + read("deploy/README.md")), false);
  check("with no second copy beside it", (readme.match(/curl -fsSL/g) ?? []).length, 1);
  check(
    "and the hosted instance is never what the README tells you to download from",
    /curl[^\n]*\breemoat\.com/.test(readme),
    false,
  );
}

check("DECISIONS.md has exactly one H1", (decisions.match(/^# /gm) ?? []).length, 1);

process.stdout.write("\nevery rule, and whether it can ever arrive\n");

check("there are rule files at all", ruleFiles.length > 0, true);

const repoFiles = allFiles.map((p) => relative(ROOT, p).replaceAll(sep, "/"));
/** The subset of glob syntax these rules use: `*` within a segment, `**` across. */
function globToRe(g: string): RegExp {
  const re = g
    .replaceAll(/[.+^${}()|[\]\\]/g, "\\$&")
    .replaceAll("**/*", "\0")
    .replaceAll("**", "\0")
    .replaceAll("*", "[^/]*")
    .replaceAll("\0", ".*");
  return new RegExp(`^${re}(?:/.*)?$`);
}

const deadGlobs: string[] = [];
let globCount = 0;
for (const f of ruleFiles) {
  const text = textOf(join(RULES_DIR, f));
  const fm = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!fm) {
    failures += 1;
    process.stdout.write(`  FAIL  .claude/rules/${f} has no frontmatter\n`);
    continue;
  }
  const globs = [...(fm[1] ?? "").matchAll(/^\s*-\s+(.+?)\s*$/gm)]
    .map((m) => m[1])
    .filter((g): g is string => g !== undefined);
  // `also:` names files for scripts/rules-for.ts alone; Claude Code loads a rule by `paths:`.
  if (!/^paths:\n(?:\s*#.*\n)*\s+- /m.test(fm[1] ?? "")) {
    failures += 1;
    process.stdout.write(`  FAIL  .claude/rules/${f} declares no paths:, so it loads on every session\n`);
    continue;
  }
  for (const g of globs) {
    globCount += 1;
    const re = globToRe(g);
    if (!repoFiles.some((p) => re.test(p))) deadGlobs.push(`${g} (${f})`);
  }
}
process.stdout.write(`  note  ${ruleFiles.length} rules, ${globCount} globs, ${repoFiles.length} files to match against\n`);
check("every paths: and also: glob matches a real file", deadGlobs, []);

// Run the entry point as an agent would, with a real index and no dependency on this checkout's state.
const fixture = mkdtempSync(join(tmpdir(), "rules for "));
try {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  env["GIT_CONFIG_GLOBAL"] = join(fixture, "empty");
  env["GIT_CONFIG_NOSYSTEM"] = "1";
  const run = (bin: string, ...args: string[]): string => execFileSync(bin, args, { cwd: fixture, env, encoding: "utf8" });
  const git = (...args: string[]): string => run("git", "-c", "user.name=Checks", "-c", "user.email=check@example.org", ...args);
  const rules = (...args: string[]): string => run(process.execPath, "scripts/rules-for.ts", ...args);
  const write = (file: string, body: string): void => writeFileSync(join(fixture, file), body);
  for (const dir of ["scripts", ".claude/rules", "src/sub"]) mkdirSync(join(fixture, dir), { recursive: true });
  copyFileSync(join(ROOT, "scripts/rules-for.ts"), join(fixture, "scripts/rules-for.ts"));
  write("package.json", '{"type":"module"}');
  write(".claude/rules/one.md", "---\r\npaths:\r\n  - src/one.ts\r\nalso:\r\n  - src/sub/**\r\n---\r\n| [id]+.ts | keep this row |\r\n| i.ts | omit this row |\r\n");
  write(".claude/rules/two.md", "---\npaths:\n  - src/two*.ts\n---\nSecond rule.\n");
  write("src/one.ts", "first");
  git("init", "-q");
  git("add", ".");
  git("commit", "-qm", "start");
  check("a clean checkout asks for paths", rules().startsWith("nothing is changed"), true);
  check("a direct match prints the short rule whole", rules("src/one.ts").includes("one.md, whole"), true);
  check("a folder finds both rules", rules("src").match(/\w+\.md,/g)?.sort(), ["one.md,", "two.md,"]);
  check("a wildcard also covers a new file", rules("src/two words.ts").includes("two.md, whole"), true);
  check("an unrelated path has no rule", rules("src/other.ts").trim(), "no rule covers these");
  const digest = rules("src/sub/[id]+.ts");
  check("also: gives lines and matches the literal filename", [digest.includes("7: | [id]+.ts"), digest.includes("omit this row")], [true, false]);
  write("src/one.ts", "next");
  write("src/two words.ts", "second");
  check("the worktree and untracked files count", rules().match(/\w+\.md,/g)?.sort(), ["one.md,", "two.md,"]);
  git("add", "src/one.ts");
  check("the index counts too", rules().includes("one.md, whole"), true);
  git("commit", "-qm", "change one");
  check("a branch review includes committed and local changes", rules("--base", "HEAD^").match(/\w+\.md,/g)?.sort(), ["one.md,", "two.md,"]);
  git("add", "src/two words.ts");
  git("commit", "-qm", "change two");
  check("a clean PR still has rules", rules("--base", "HEAD^").includes("two.md, whole"), true);
  check("an unmatched parenthesis in a filename is literal", rules("src/sub/a(.ts").includes("one.md,"), true);
  write(".claude/rules/long.md", [
    "---", "paths:", "  - src/**", "---", "## Overview", "",
    "**Keep the short text.**", "", "A small paragraph.", "",
    "**Compare the values before saving.** The name", "is one.ts and the whole constraint matters.", "",
    "| Field | Rule |", "|---|---|", "| Size | one.ts needs this |", "| Limit | unrelated detail |", "",
    "A deliberately long statement", "does not need every word in its preview. ".repeat(125),
  ].join("\r\n"));
  const outline = rules("src/one.ts", "src/one.ts");
  check("the outline uses real line ranges and keeps a named passage", outline.includes("11-12: **Compare the values before saving.** The name is one.ts and the whole constraint matters."), true);
  check("a short statement keeps its last word", outline.includes("9: A small paragraph."), true);
  check("the table names its other rows without dumping them", [outline.includes("16: | Size | one.ts needs this |"), outline.includes("17: Limit"), outline.includes("unrelated detail")], [true, true, false]);
  check("one preview for overlapping paths, with the complete range", [outline.split("long.md,").length, outline.includes("19-20: A deliberately long statement"), outline.length < 600], [2, true, true]);
  write("names.ts", "firstName $cashValue firstName\nXtailPart2 @lateWord/FOO_ID");
  const mentions = mentionsIn([join(fixture, "names.ts")]);
  const samples = ["firstName", "stNam", "$cashValue", "tailPart", "FOO_ID", "firstNAME", "WordFOO", "idXtail"];
  check("indexed citations still match substrings within a word only", samples.filter(mentions), samples.slice(0, 5));
} finally {
  rmSync(fixture, { recursive: true, force: true });
}

process.stdout.write("\nwhat is kept and not run\n");

// `legacy/` is no workspace package and ships nowhere, so an import into it resolves on a laptop and nowhere else.
const LEGACY_IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["'](?:[^"'\n]*\blegacy\/|\.[^"'\n]*\brelay\/)/;
check("an import into legacy/ or a relay folder is seen", ['from "../legacy/a.js"', 'await import("../../legacy/b")', 'from "./relay/a.js"', 'from "./legacy.js"'].map((one) => LEGACY_IMPORT.test(one)), [true, true, true, false]);
check(
  "nothing that runs imports from legacy/ or a relay folder",
  allFiles.filter((p) => /\.(?:tsx?|mts|m?js|cjs)$/.test(p) && p !== SELF && LEGACY_IMPORT.test(textOf(p))).map((p) => relative(ROOT, p).replaceAll(sep, "/")),
  [],
);

process.stdout.write("\nhow long a comment is\n");

type CommentSyntax = { line: RegExp | null; open: RegExp | null; close: string };
const C_LIKE: CommentSyntax = { line: /^\/\//, open: /^\{?\/\*/, close: "*/" };
const HASH: CommentSyntax = { line: /^#(?!!)/, open: null, close: "" };
const MARKUP: CommentSyntax = { line: null, open: /^<!--/, close: "-->" };

function commentSyntax(path: string): CommentSyntax | null {
  const name = basename(path);
  if (/^(?:Dockerfile|\.dockerignore|\.gitignore|\.gitattributes)$|\.(?:sh|ya?ml|toml|pro|service\.in|timer\.in)$/.test(name)) return HASH;
  if (/\.(?:html|xml|plist|plist\.in)$/.test(name)) return MARKUP;
  if (/\.sql$/.test(name)) return { ...C_LIKE, line: /^--/ };
  if (/\.css$/.test(name)) return { ...C_LIKE, line: null };
  return /\.(?:tsx?|mts|m?js|cjs|rs|kts?)$/.test(name) ? C_LIKE : null;
}

/** The first line of every run of comment lines holding more than two lines of text; a bare delimiter and rustdoc's `# Safety` are not text. */
function longComments(text: string, { line, open, close }: CommentSyntax): number[] {
  const long: number[] = [];
  let start = 0;
  let count = 0;
  let inside = false;
  [...text.split("\n"), ""].forEach((raw, i) => {
    const s = raw.trim();
    const opens = !inside && open !== null && open.test(s);
    if (!inside && !opens && !(line !== null && line.test(s))) {
      if (count > 2) long.push(start);
      count = 0;
      start = 0;
      return;
    }
    if (start === 0) start = i + 1;
    if (/\w/.test(s) && !/^\/\/\/ # \w+$/.test(s)) count += 1;
    if (inside || opens) inside = !s.includes(close);
  });
  return long;
}

for (const [what, syntax, text, want] of [
  ["two lines pass", C_LIKE, "// a\n// b\ncode", []],
  ["a third does not", C_LIKE, "code\n// a\n// b\n// c\ncode", [2]],
  ["a block's delimiters are not text", C_LIKE, "/**\n * a\n * b\n */", []],
  ["nor is a docblock over a line comment a way round", C_LIKE, "/** a */\n// b\n// c", [1]],
  ["one in JSX counts", C_LIKE, "{/* a\n b\n c */}", [1]],
  ["a shebang is not a comment", HASH, "#!/bin/sh\n# a\n# b", []],
  ["a workflow's is", HASH, "      # a\n      #\n      # b\n      # c", [1]],
  ["and a plist's", MARKUP, "<!--\na\nb\nc\n-->", [1]],
] as const) {
  check(what, longComments(text, syntax), want);
}

const ROOT_CONFIG = [".dockerignore", ".gitattributes", ".gitignore", ".gitleaks.toml", "pnpm-workspace.yaml"];
// A build writes `dist-gate`, which git ignores and CI never has.
const commented = [...allFiles, ...ROOT_CONFIG.map((f) => join(ROOT, f))].filter(
  (p) => existsSync(p) && !/\/dist-gate\//.test(p),
);
const tooLong: string[] = [];
let commentFiles = 0;
for (const p of commented) {
  const syntax = commentSyntax(p);
  if (syntax === null) continue;
  commentFiles += 1;
  for (const at of longComments(textOf(p), syntax)) tooLong.push(`${relative(ROOT, p).replaceAll(sep, "/")}:${at}`);
}
check("the sweep read the tree", commentFiles > 400, true);
check("no comment runs past two lines (Q4.134)", tooLong, []);

process.stdout.write(failures === 0 ? "\nall green\n\n" : `\n${failures} FAILED\n\n`);
process.exit(failures === 0 ? 0 : 1);
