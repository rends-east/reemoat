#!/usr/bin/env node
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);
const ROOT = fileURLToPath(root);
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
  return readFileSync(join(ROOT, rel), "utf8");
}

const MAX_CLAUDE_MD_CHARS = 150_000;

const MAX_RULE_CHARS: number | null = 15_000;

const SOURCE_DIRS = ["src", "scripts", "deploy", "packages", ".github", "plugins"];
const SOURCE_EXT = /\.(ts|tsx|js|mjs|rs|sql|sh|yml|yaml|json|in|md)$/;
const SKIP_DIR = /^(node_modules|dist|target|\.git|\.gstack)$/;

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

const SELF = join(ROOT, "scripts/docscheck.ts");

const allFiles = [
  ...SOURCE_DIRS.flatMap((d) => walk(join(ROOT, d))),
  ...ROOT_FILES.map((f) => join(ROOT, f)).filter((p) => existsSync(p)),
];
const sourceFiles = allFiles.filter((p) => SOURCE_EXT.test(p) && !p.includes("/docs/") && p !== SELF);
const kept = walk(join(ROOT, "legacy")).filter((p) => SOURCE_EXT.test(p));
const corpus = [...sourceFiles, ...kept].map((p) => readFileSync(p, "utf8")).join("\n");

const decisions = read("docs/DECISIONS.md");
const claudeMd = read("CLAUDE.md");
const readme = read("README.md");

const RULES_DIR = join(ROOT, ".claude/rules");
const ruleFiles = existsSync(RULES_DIR)
  ? readdirSync(RULES_DIR).filter((f) => f.endsWith(".md")).sort()
  : [];

process.stdout.write("\nthe budget, and the one place it is written down\n");

const chars = claudeMd.length;
const pct = Math.round((chars / MAX_CLAUDE_MD_CHARS) * 100);
process.stdout.write(
  `  note  CLAUDE.md is ${chars.toLocaleString("en-US")} chars, ${pct}% of ${MAX_CLAUDE_MD_CHARS.toLocaleString("en-US")}\n`,
);
check(`CLAUDE.md is within ${MAX_CLAUDE_MD_CHARS.toLocaleString("en-US")} chars`, chars <= MAX_CLAUDE_MD_CHARS, true);

const forms = [
  String(MAX_CLAUDE_MD_CHARS),
  MAX_CLAUDE_MD_CHARS.toLocaleString("en-US"),
  `${MAX_CLAUDE_MD_CHARS / 1000}k`,
  `${(MAX_CLAUDE_MD_CHARS / 1000).toFixed(1)}k`,
];
const restated = forms.filter((f) => claudeMd.includes(f));
check("CLAUDE.md does not restate the budget as a literal", restated, []);

for (const f of ruleFiles) {
  const n = readFileSync(join(RULES_DIR, f), "utf8").length;
  if (MAX_RULE_CHARS === null) continue;
  check(`.claude/rules/${f} is within ${MAX_RULE_CHARS} chars`, n <= MAX_RULE_CHARS, true);
}
if (ruleFiles.length > 0) {
  const total = ruleFiles.reduce((a, f) => a + readFileSync(join(RULES_DIR, f), "utf8").length, 0);
  const sized = ruleFiles
    .map((f) => [f, readFileSync(join(RULES_DIR, f), "utf8").length] as const)
    .sort((a, b) => b[1] - a[1]);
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

const headingList = [...decisions.matchAll(/^#{3,4} (Q\d+\.\d+[a-z]?)(?= |$)/gm)]
  .map((m) => m[1])
  .filter((q): q is string => q !== undefined);
const headings = new Set(headingList);

const KNOWN_DUPLICATE_NUMBERS: string[] = [];

const citers: Array<[string, string]> = [
  ["CLAUDE.md", claudeMd],
  ["docs/RELEASING.md", read("docs/RELEASING.md")],
  ...ROOT_FILES.filter((f) => existsSync(join(ROOT, f))).map((f) => [f, read(f)] as [string, string]),
  ...ruleFiles.map((f) => [`.claude/rules/${f}`, readFileSync(join(RULES_DIR, f), "utf8")] as [string, string]),
  ...sourceFiles
    .filter((p) => /\.(ts|tsx)$/.test(p))
    .map((p) => [relative(ROOT, p), readFileSync(p, "utf8")] as [string, string]),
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

const FOREIGN = new Set([
  "ACTION_CREATE_DOCUMENT",
  "GtkBox",
  "WKWebsiteDataStore",
  "API_KEY_INVALID",
  "AvailableCommandInput",
  "CLAUDE_CONFIG_DIR",
  "CLAUDE_JOB_DIR",
  "isSubagentTask",
  "replaySessionHistory",
  "toolUseId",
  "PreToolUse",
  "TodoWrite",
  "WINDOW_UPDATE",
  "approvalPolicy",
  "sandboxPolicy",
  "clientWidth",
  "FileSystemDirectoryHandle",
  "translateY",
  "isSelectionRoot",
  "inlineCode",
  "recvBuf",
  "resOnFinish",
  "sendWindowUpdate",
  "readStart",
  "readStop",
  "isTaskTool",
  "applyExitPlanModeSelection",
  "REEMOAT_AGENTS",
  "ResumeSessionRequest",
  "LoadSessionRequest",
  "turnQueue",
  "activePrompt",
  "AUTONOMOUS_RESULT_ORIGINS",
  "isAutonomousResult",
  "pendingExitPlanContextReset",
  "continuePlanInFreshContext",
  "teardownSession",
  "backgroundTasksChanged",
  "finishLifecycle",
  "takeSnapshot",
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
  "GROK_CONFIG",
  "GROK_CONFIG_PATH",
  "canUseTool",
  "turnAwaitingSubagents",
  "recommendedValue",
  "forceCancelGraceMs",
  "OPENAI_BASE_URL",
  "KIMI_LOOP_MAX_RETRIES_PER_STEP",
  "ERR_INTERNAL_ASSERTION",
  "emailChangeNeedsProof",
  "proveCurrentPassword",
  "selfProof",
]);

const DELETED = [
  "BackToSignIn", "noModelCalled", "pairFailure", "withoutProviderLabel", "BUTTON_LABEL_MAX", "MACHINE_SETTING_KEYS",
  "PLAN_SHAPES", "attachedEnd", "chooseEffort", "probeContained",
];

const CITED_BUT_UNRESOLVED = [
  "PrefixPattern", "SPINNER_AFTER_MS", "adaptiveLabel", "checkAndFail", "completeCommandExecutionEvent",
  "detectSlashIntent", "elapsedTimeSeconds", "formatUserCode", "looksBinary", "nextStep",
  "remainingText", "scheduleAvailableCommandsUpdate", "subagentRetry",
  "supportsEffort", "totalDurationMs",
];

const ONLY_COMMENTS_NAMED = [
  "AgentInfo", "AsyncTaskRuntime", "CLAUDE_MODEL_CONFIG", "ClientApp", "MAX_ELICITATION_DESCRIPTION_CHARS",
  "MAX_ELICITATION_TITLE_CHARS", "MAX_PERMISSION_OPTION_NAME_CHARS", "MAX_PERMISSION_TITLE_CHARS",
  "SessionUpdateRouter", "SourceNotice", "StreamDot", "applyAvailableModelsAllowlist", "applyMessageId",
  "askUserQuestionsToCreateRequest", "atOrUnderReal", "checkUpgrade", "convertUserInputResponse", "embeddedContext",
  "foldedInto", "forwardSubagentText", "getOrCreateSession", "handleAskUserQuestion", "looksLikeAsset",
  "minimumReleaseAgeExclude", "nativeSubagentSessions", "pendingResponses", "proveSelf", "registerAppNotification",
  "sendNoTunnel", "toAcpNotifications", "toHost", "totalToolUseCount", "zSessionUpdate",
];

const IDENT = /^(?:[A-Za-z_$][A-Za-z0-9_$]*)$/;
const looksLikeSymbol = (s: string) =>
  s.length >= 5 && IDENT.test(s) && (/[a-z][A-Z]/.test(s) || (/^[A-Z0-9_]+$/.test(s) && s.includes("_")));

const symbols = new Set<string>();
for (const m of decisions.matchAll(/`([^`\n]+)`/g)) {
  const t = (m[1] ?? "").trim();
  if (looksLikeSymbol(t)) symbols.add(t);
}

const unresolved = [...symbols].filter((s) => !FOREIGN.has(s) && !corpus.includes(s)).sort();
process.stdout.write(`  note  ${symbols.size} symbols cited, ${sourceFiles.length} source files searched\n`);
check("no symbol cited in DECISIONS.md greps to nothing, beyond the known set", unresolved, [...CITED_BUT_UNRESOLVED, ...DELETED, ...ONLY_COMMENTS_NAMED].sort());
if (unresolved.length > 0) {
  process.stdout.write(`  debt  ${unresolved.length} cited symbols still resolve to nothing; see CITED_BUT_UNRESOLVED\n`);
}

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

const indexed = new Map<string, number>();
for (const m of decisions.matchAll(/^\|\s*\[?\*\*(Q\d+)\*\*\]?(?:\([^)]*\))?\s*\|[^|]*\|\s*(\d+)\s*\|/gm)) {
  if (m[1] !== undefined) indexed.set(m[1], Number(m[2]));
}

check("the index names every group that has entries", [...perGroup.keys()].sort(), [...indexed.keys()].sort());
for (const [g, n] of [...indexed].sort()) check(`the index count for ${g}`, n, perGroup.get(g) ?? 0);

const statedTotal = /\|\s*\|\s*\|\s*\*\*(\d+)\*\*\s*\|/.exec(decisions);
check("the index states a total", statedTotal !== null, true);
if (statedTotal) check("the stated total is the real one", Number(statedTotal[1] ?? -1), headingList.length);

const shallowHeadings = [...decisions.matchAll(/^### (Q\d+\.\d+[a-z]?)(?= |$)/gm)].length;
const explained = /it says (\d+) rather than the (\d+)\b/.exec(decisions);
check("the paragraph under the table explains a total", explained !== null, true);
if (explained) {
  check("the explained total is the real one", Number(explained[1] ?? -1), headingList.length);
  check("the one-depth count it contrasts with is the real one", Number(explained[2] ?? -1), shallowHeadings);
}

const inClaudeMd = /`docs\/DECISIONS\.md`\*\*\s*—\s*(\d+)\s*entries/.exec(claudeMd);
check("CLAUDE.md quotes an entry count", inClaudeMd !== null, true);
if (inClaudeMd) check("CLAUDE.md's entry count is the real one", Number(inClaudeMd[1] ?? -1), headingList.length);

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

{
  const appSource = read("packages/control-plane/src/app.ts");
  const sourceUrl = /^const SOURCE_URL = "([^"]+)";$/m.exec(appSource)?.[1] ?? "";
  check("app.ts still declares SOURCE_URL as a plain literal", sourceUrl.length > 0, true);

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

const repoFiles = allFiles.map((p) => relative(ROOT, p));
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
  const text = readFileSync(join(RULES_DIR, f), "utf8");
  const fm = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!fm) {
    failures += 1;
    process.stdout.write(`  FAIL  .claude/rules/${f} has no frontmatter\n`);
    continue;
  }
  const globs = [...(fm[1] ?? "").matchAll(/^\s*-\s+(.+?)\s*$/gm)]
    .map((m) => m[1])
    .filter((g): g is string => g !== undefined);
  if (globs.length === 0) {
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
check("every paths: glob matches a real file", deadGlobs, []);

process.stdout.write("\nwhat is kept and not run\n");

const LEGACY_IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["'](?:[^"'\n]*\blegacy\/|\.[^"'\n]*\brelay\/)/;
check("an import into legacy/ or a relay folder is seen", ['from "../legacy/a.js"', 'await import("../../legacy/b")', 'from "./relay/a.js"', 'from "./legacy.js"'].map((one) => LEGACY_IMPORT.test(one)), [true, true, true, false]);
check(
  "nothing that runs imports from legacy/ or a relay folder",
  allFiles.filter((p) => /\.(?:tsx?|mts|m?js|cjs)$/.test(p) && p !== SELF && LEGACY_IMPORT.test(readFileSync(p, "utf8"))).map((p) => relative(ROOT, p)),
  [],
);

process.stdout.write("\nno comments\n");

type Parsed = { comments: { start: number }[]; errors: unknown[] };
const { parseSync } = (await import(pathToFileURL(createRequire(join(ROOT, "packages/web/package.json")).resolve("vite")).href)) as {
  parseSync: (file: string, text: string) => Parsed;
};
const CODE_FILE = /\.(?:tsx?|mts|cts|m?js|cjs)$/;
const FOR_A_PROGRAM = /^# ?(?:!|shellcheck \S+$|syntax=)/;
const FOR_WHO_SETS_IT_UP = /(?:^|\/)\.env\.example$|^deploy\/docker\/team\.yml$/;

function commentMark(path: string): RegExp | null {
  const name = basename(path);
  if (/^(?:Dockerfile|\.dockerignore|\.gitignore|\.gitattributes)$|\.(?:sh|ya?ml|toml|service\.in|timer\.in)$/.test(name)) return /^\s*#/;
  if (/\.(?:html|xml|svg|plist|plist\.in)$/.test(name)) return /<!--/;
  if (/\.sql$/.test(name)) return /^(?:[^']|'[^']*')*?--/;
  return /\.css$/.test(name) ? /\/\*/ : null;
}

function commentsIn(path: string, text: string): number[] {
  if (CODE_FILE.test(path)) return parseSync(path, text).comments.map((one) => text.slice(0, one.start).split("\n").length);
  const mark = commentMark(path);
  if (mark === null) return [];
  return text.split("\n").flatMap((line, i) => (mark.test(line) && !FOR_A_PROGRAM.test(line.trim()) ? [i + 1] : []));
}

for (const [what, path, text, want] of [
  ["a line comment is one", "a.ts", "const a = 1; // b", [1]],
  ["so is a block, a docblock and one in JSX", "a.tsx", "/* a */\n/** b */\nconst c = <p>{/* d */}</p>;", [1, 2, 3]],
  ["two slashes in a string, a pattern or JSX's words are not", "a.tsx", "const a = 'http://b'; const c = /\\/\\/d/; const e = <p>// f</p>;", []],
  ["a shebang is not, in either language", "a.ts", "#!/usr/bin/env node\nconst a = 1;", []],
  ["nor what a linter reads", "a.sh", "#!/bin/sh\n# shellcheck disable=SC2086\nls", []],
  ["words after it are", "a.sh", "# shellcheck disable=SC2086 # on purpose", [1]],
  ["a script's, a workflow's and a list's are", "a.yml", "a:\n  # b\n  c: 1", [2]],
  ["an action's version beside its commit is not", "a.yml", "- uses: a/b@0123 # v1.2.3", []],
  ["a schema's are, at a line's end too", "a.sql", "CREATE TABLE a (\n  b TEXT, -- c\n  d TEXT DEFAULT '--'\n);", [2]],
  ["and a stylesheet's and a page's", "a.css", "a {}\n/* b */", [2]],
] as const) {
  check(what, commentsIn(path, text), want);
}

const ROOT_CONFIG = [".dockerignore", ".gitattributes", ".gitignore", ".gitleaks.toml", "pnpm-workspace.yaml"];
const swept = [...allFiles, ...ROOT_CONFIG.map((f) => join(ROOT, f))].filter(
  (p) => existsSync(p) && !/\/dist(?:-gate|-team)?\//.test(p) && !FOR_WHO_SETS_IT_UP.test(relative(ROOT, p)),
);
const found: string[] = [];
let sweptFiles = 0;
for (const p of swept) {
  if (!CODE_FILE.test(p) && commentMark(p) === null) continue;
  sweptFiles += 1;
  for (const line of commentsIn(p, readFileSync(p, "utf8"))) found.push(`${relative(ROOT, p)}:${line}`);
}
check("the sweep read the tree", sweptFiles > 1_000, true);
check(
  "no comment in the code (Q4.134): say it with a name, a type or a check, or put it in .claude/rules or docs/DECISIONS.md",
  found.length > 20 ? [...found.slice(0, 20), `and ${found.length - 20} more`] : found,
  [],
);

process.stdout.write(failures === 0 ? "\nall green\n\n" : `\n${failures} FAILED\n\n`);
process.exit(failures === 0 ? 0 : 1);
