#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseDocument } from "yaml";
import {
  applyStep,
  BOARD_FIELDS,
  BOARD_GUIDE,
  boardHash,
  choiceNamed,
  DEFAULT_BOARD_TEXT,
  judgePrompt,
  lastRunColumn,
  MAX_JUDGE_PROMPT_BYTES,
  firstMatch,
  formatBoardError,
  globRegExp,
  humanActed,
  humanExits,
  legacyStatus,
  newerBoard,
  NO_EXECUTOR_ASK_MS,
  parseBoard,
  parseTemplate,
  phase,
  place,
  renderTemplate,
  REVIEW_LOOP_LOCAL_TEXT,
  REVIEW_LOOP_TEXT,
  RULE_FACTS,
  runMessage,
  runNote,
  SEES,
  simulate,
  step,
  TEMPLATE_NAMES,
  modelNamed,
  moveTask,
  wakeable,
  withReport,
  withVerdict,
  withWake,
  type Board,
  type BoardTask,
  type MachineOffer,
  type Phase,
  type ResolvedRole,
  type RuleFacts,
  type Step,
  type TaskRun,
  type World,
  type WorldSession,
} from "@reemoat/board";
import { REFUSALS } from "./boardcheck.cases.js";

/** Regression driver for packages/board: every parseBoard refusal on its own, YAML's strictness, and step, place and phase by table. */

let failures = 0;

function check(name: string, got: unknown, want: unknown): void {
  if (JSON.stringify(got) === JSON.stringify(want)) {
    process.stdout.write(`  ok    ${name}\n`);
    return;
  }
  failures += 1;
  process.stdout.write(`  FAIL  ${name}\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}\n`);
}

function parsed(text: string): Board {
  const result = parseBoard(text);
  if (!result.ok) throw new Error(`boardcheck: a fixture does not parse: ${result.errors.map(formatBoardError).join("; ")}`);
  return result.board;
}

function refusals(text: string): string {
  const result = parseBoard(text);
  return result.ok ? "PARSED" : result.errors.map(formatBoardError).join("\n");
}

process.stdout.write("parseBoard: every refusal, one at a time\n");
for (const one of REFUSALS) check(one.name, refusals(one.text), one.want);
check("the refusal table covers each case once", new Set(REFUSALS.map((one) => one.name)).size, REFUSALS.length);

process.stdout.write("\nYAML's strictness\n");
{
  // Each of the four is something the yaml package accepts by itself, which is why each is refused here.
  const alias = "version: 1\ncolumns:\n  - &c { id: a, title: A }\n  - *c\n";
  check("an alias resolves without the refusal", parseDocument(alias).toJS().columns.length, 2);
  check("an alias is refused", refusals(alias).includes("aliases are not allowed"), true);
  const twice = "version: 1\nversion: 1\ncolumns: [{ id: a, title: A }]\n";
  check("a repeated key is an error the parser reports", parseDocument(twice).errors.length > 0, true);
  check("a repeated key is refused", refusals(twice), "2:1 board: a key is written twice");
  const binary = "version: 1\ncolumns: [{ id: a, title: !!binary QQ== }]\n";
  check("the core schema turns !!binary into bytes by itself", parseDocument(binary).toJS().columns[0].title instanceof Uint8Array, true);
  check("a tag is refused", refusals(binary), "2:36 columns[0].title: tags are not allowed (!!binary)");
  const yes = parseBoard("version: 1\ncolumns: [{ id: a, title: yes }, { id: b, title: on }]\n");
  check("yes and on stay words under YAML 1.2", yes.ok ? yes.board.columns.map((column) => column.title) : null, ["yes", "on"]);
  check("final: yes is not a boolean", refusals("version: 1\ncolumns: [{ id: a, title: A, final: yes }]\n"), "2:37 columns[0].final: final is true or false");
  const commented = "# my board\nversion: 1 # one\ncolumns:\n  - { id: a, title: A } # the only one\n";
  check("comments are allowed", parseBoard(commented).ok, true);
  check("the hash is over the text, comments included", boardHash(commented) === boardHash(commented.replace("# one", "# two")), false);
  check("the hash is hex sha-256", /^[0-9a-f]{64}$/.test(boardHash(commented)), true);
  check("a higher revision is newer", newerBoard({ revision: 3, hash: "f" }, { revision: 2, hash: "0" }), true);
  check("one revision: the smaller hash wins", newerBoard({ revision: 3, hash: "0a" }, { revision: 3, hash: "0b" }), true);
  check("one revision: the larger hash does not", newerBoard({ revision: 3, hash: "0b" }, { revision: 3, hash: "0a" }), false);
}

process.stdout.write("\nthe presets\n");
const DEFAULT = parsed(DEFAULT_BOARD_TEXT);
const LOOP = parsed(REVIEW_LOOP_LOCAL_TEXT);
const PINNED = parsed(REVIEW_LOOP_TEXT);
{
  check(
    "the default is today's four columns",
    DEFAULT.columns.map((column) => [column.id, column.kind, column.kind === "wait" ? [column.holder, column.final] : null]),
    [
      ["backlog", "wait", ["nobody", false]],
      ["running", "work", null],
      ["review", "wait", ["you", false]],
      ["done", "wait", ["nobody", true]],
    ],
  );
  check("the default takes new tasks in the backlog", DEFAULT.intake, "backlog");
  const running = DEFAULT.columns[1]!;
  check(
    "Running runs the task's own agent until its report, then goes to Review",
    running.kind === "work" ? [running.run.role, running.run.doneWhen, running.run.conversation, running.exits] : null,
    [null, "report", "continue", [{ name: "next", to: "review", means: null, label: "Review" }]],
  );
  check("the default budget is 8", DEFAULT.budget, 8);
  check("the reference pins the reviewer to the server", PINNED.roles.find((role) => role.name === "reviewer")?.on, ["server"]);
  check("the local fixture pins it nowhere", LOOP.roles.find((role) => role.name === "reviewer")?.on, null);
  check("the reference's intake skips the view", PINNED.intake, "backlog");
  const review = LOOP.columns.find((column) => column.id === "review");
  check(
    "Review asks itself, then the cheap model, then you",
    review !== undefined && review.kind === "work" ? review.decide.map((judge) => (judge.kind === "role" ? judge.role : judge.kind)) : null,
    ["self", "cheap", "human"],
  );
  check("claude@server is claude on server", parsed("version: 1\nroles: { r: { agent: claude@server } }\ncolumns: [{ id: a, title: A }]\n").roles[0], {
    name: "r",
    agent: "claude",
    model: null,
    effort: null,
    mode: null,
    instructions: null,
    on: ["server"],
    minConfidence: null,
  });
  const lens = parsed(
    "version: 1\nroles:\n  r:\n    agent: claude\n    effort: High\n    mode: plan\n    instructions: |\n      Read it as the on-call.\n      Style is not your call.\ncolumns: [{ id: a, title: A }]\n",
  ).roles[0];
  check(
    "a role's effort and mode are kept as written, and its instructions trimmed with their lines",
    [lens?.effort, lens?.mode, lens?.instructions],
    ["High", "plan", "Read it as the on-call.\nStyle is not your call."],
  );
  check(
    "a choice is the agent's by value, then by value or name in any case",
    [
      choiceNamed([{ value: "high", name: "High" }, { value: "xhigh", name: "Extra high" }], "high"),
      choiceNamed([{ value: "xhigh", name: "Extra high" }, { value: "high", name: "High" }], "HIGH"),
      choiceNamed([{ value: "acceptEdits", name: "Accept Edits" }], "accept edits"),
      choiceNamed([{ value: "xhigh", name: "Extra high" }], "high"),
    ],
    ["high", "high", "acceptEdits", null],
  );
  const CLAUDE_MODELS = [
    { value: "default", name: "Default (recommended)" },
    { value: "opus", name: "Opus 5.5" },
    { value: "claude-haiku-4-5-20251001", name: "Haiku 4.5" },
    { value: "claude-opus-5", name: "Opus 5" },
    { value: "claude-opus-4-8", name: "Opus 4.8" },
  ];
  check(
    "a model is the agent's by value, by the words of its value or name with a vendor's word aside, then inside one (Q2.281)",
    ["opus", "claude-opus-5-5", "Opus 5.5", "claude-opus-5", "opus-5", "claude-haiku-4-5", "claude-opus", "opus-4", "gpt-9", "claude-opus-5-6"].map((wanted) =>
      modelNamed(CLAUDE_MODELS, wanted),
    ),
    ["opus", "opus", "opus", "claude-opus-5", "claude-opus-5", "claude-haiku-4-5-20251001", "opus", "claude-opus-4-8", null, null],
  );
}

process.stdout.write("\ntemplates\n");
{
  const template = parseTemplate("Fix {{ task.title }} after {{from.exit}}: {{from.report}}");
  check("a template parses", typeof template === "object", true);
  if (typeof template === "object") {
    check(
      "values go in as they are",
      renderTemplate(template, {
        "task.title": "<b>",
        "task.brief": "",
        "task.summary": "",
        "from.column": "Review",
        "from.exit": "fix",
        "from.report": "{{task.title}}",
      }),
      "Fix <b> after fix: {{task.title}}",
    );
  }
  check("a single brace is text", typeof parseTemplate("a { b } c"), "object");
}

process.stdout.write("\nrules\n");
{
  check("* stays in a segment", [globRegExp("src/*.ts").test("src/a.ts"), globRegExp("src/*.ts").test("src/a/b.ts")], [true, false]);
  check("** crosses segments", [globRegExp("src/**/*.ts").test("src/a/b.ts"), globRegExp("src/**/*.ts").test("src/b.ts")], [true, true]);
  check("? is one character", [globRegExp("a?c").test("abc"), globRegExp("a?c").test("a/c")], [true, false]);
  check("a dot is a dot", globRegExp("a.ts").test("abts"), false);
  const board = parsed(
    "version: 1\ncolumns:\n  - { id: a, title: A }\n  - id: w\n    title: W\n    run: {}\n    next: { go: { to: a, means: m }, back: { to: a, means: m } }\n" +
      "    decide:\n      - rules:\n          - { when: { diff.lines: { lte: 20 }, diff.paths: { match: 'docs/**' } }, then: go }\n" +
      "          - { when: { visits.w: { gte: 3 } }, then: stay }\n          - { when: { labels: { has: urgent }, agent: { in: [claude, codex] } }, then: back }\n",
  );
  const column = board.columns[1]!;
  const rules = column.kind === "work" && column.decide[0]!.kind === "rules" ? column.decide[0]!.rules : [];
  const facts = (over: Partial<RuleFacts>): RuleFacts => ({ outcome: null, labels: [], visits: {}, diff: null, agent: null, project: null, ...over });
  check("a small docs diff goes", firstMatch(rules, facts({ diff: { files: 1, lines: 5, paths: ["docs/a/b.md"] } })), { index: 0, then: "go" });
  check("a large one does not", firstMatch(rules, facts({ diff: { files: 1, lines: 50, paths: ["docs/a.md"] } })), null);
  check("no diff makes every diff fact false", firstMatch(rules, facts({ visits: { w: 1 } })), null);
  check("the third visit stays", firstMatch(rules, facts({ visits: { w: 3 } })), { index: 1, then: "stay" });
  check("every condition of a rule must hold", firstMatch(rules, facts({ labels: ["urgent"], agent: "kimi" })), null);
  check("and then it matches", firstMatch(rules, facts({ labels: ["urgent"], agent: "codex" })), { index: 2, then: "back" });
}

// The world one daemon sees, on one machine unless a check says otherwise.
const CLAUDE = { id: "claude", name: "claude", kind: "harness", harness: null } as const;
const MAC: MachineOffer = { key: "m-mac", name: "mac", online: true, agents: [CLAUDE], projects: null, running: 0 };
const SERVER: MachineOffer = { key: "m-srv", name: "server", online: true, agents: [CLAUDE], projects: null, running: 0 };

function task(over: Partial<BoardTask> = {}): BoardTask {
  return {
    id: "t1",
    title: "Fix the login",
    brief: "The login button does nothing.",
    summary: null,
    column: "backlog",
    entry: 1,
    enteredAt: 0,
    epoch: 1,
    budget: 8,
    own: { agent: "claude", customAgent: null },
    labels: [],
    visits: {},
    project: "github.com/rends-east/reemoat",
    code: null,
    run: null,
    runs: 0,
    verdicts: [],
    ask: null,
    wait: null,
    judging: null,
    moving: null,
    sessions: [],
    from: null,
    last: null,
    notes: [],
    ...over,
  };
}

function run(over: Partial<TaskRun> = {}): TaskRun {
  return {
    n: 1,
    column: "build",
    state: "pending",
    executor: null,
    session: null,
    startedAt: null,
    startSeq: 0,
    logFrom: 0,
    startHead: null,
    reported: false,
    outcome: null,
    report: null,
    stoppedAt: null,
    endedAt: null,
    diff: null,
    ...over,
  };
}

function session(over: Partial<WorldSession> & { id: string }): WorldSession {
  return { blocked: false, working: false, lastTurnEnd: 0, settled: true, gone: false, ...over };
}

function world(over: Partial<World> & { list?: WorldSession[] } = {}): World {
  const { list, ...rest } = over;
  return {
    now: 10_000,
    self: MAC.key,
    sessions: new Map((list ?? []).map((one) => [one.id, one])),
    machines: [MAC],
    busy: () => 0,
    ahead: () => 0,
    hasCode: () => true,
    ...rest,
  };
}

const kindOf = (one: Step): string => (one.kind === "ask" || one.kind === "wait" ? `${one.kind}:${one.reason}` : one.kind);

process.stdout.write("\nstep, by table\n");
{
  const building = (over: Partial<TaskRun>): BoardTask =>
    task({ column: "build", run: run({ state: "working", session: "s1", executor: { agent: "claude", customAgent: null, machine: MAC.key }, startSeq: 10, ...over }) });
  const rows: [string, Board, BoardTask, World, string][] = [
    ["a backlog task waits", LOOP, task(), world(), "nothing"],
    ["a done task waits", LOOP, task({ column: "done" }), world(), "nothing"],
    ["a column the board lost sends the task to intake", LOOP, task({ column: "gone" }), world(), "move"],
    ["a view is no place for a task", PINNED, task({ column: "chats" }), world(), "move"],
    ["a work column with no run for this entry waits", LOOP, task({ column: "build", run: null }), world(), "nothing"],
    ["a run from an earlier entry waits", LOOP, task({ column: "build", entry: 3, run: run({ n: 2 }) }), world(), "nothing"],
    ["a pending run starts", LOOP, task({ column: "build", run: run() }), world(), "start"],
    ["no machine offers the agent: wait", LOOP, task({ column: "build", run: run() }), world({ machines: [{ ...MAC, agents: [] }] }), "wait:no_executor"],
    [
      "a day without one: ask", LOOP,
      task({ column: "build", run: run(), wait: { reason: "no_executor", entry: 1, since: 0, detail: "" } }),
      world({ machines: [{ ...MAC, agents: [] }], now: NO_EXECUTOR_ASK_MS }),
      "ask:no_executor",
    ],
    ["a task with no agent and a role with none: ask", DEFAULT, task({ column: "running", run: run({ column: "running" }), own: null }), world(), "ask:no_agent"],
    ["a full column queues", LOOP, task({ column: "build", run: run() }), world({ busy: () => 3 }), "wait:limit"],
    ["so does one with others ahead", LOOP, task({ column: "build", run: run() }), world({ busy: () => 2, ahead: () => 1 }), "wait:limit"],
    ["a slot left starts", LOOP, task({ column: "build", run: run() }), world({ busy: () => 2 }), "start"],
    ["a run another machine is pinned to hands off", PINNED, task({ column: "review", run: run({ column: "review" }) }), world({ machines: [MAC, SERVER] }), "handoff"],
    ["the pinned machine away: wait", PINNED, task({ column: "review", run: run({ column: "review" }) }), world({ machines: [MAC, { ...SERVER, online: false }] }), "wait:no_executor"],
    [
      "code held elsewhere is fetched first", LOOP,
      task({ column: "build", run: run(), code: { repo: "r", branch: "b", base: "c0", head: "c1", holder: SERVER.key } }),
      world({ machines: [MAC, { ...SERVER, agents: [] }], hasCode: () => false }),
      "sync",
    ],
    [
      "with its holder away the run waits", LOOP,
      task({ column: "build", run: run(), code: { repo: "r", branch: "b", base: "c0", head: "c1", holder: SERVER.key } }),
      world({ machines: [MAC, { ...SERVER, online: false }], hasCode: () => false }),
      "wait:code_holder_offline",
    ],
    ["a working session: nothing", LOOP, building({}), world({ list: [session({ id: "s1", working: true })] }), "nothing"],
    ["a question waiting: nothing", LOOP, building({}), world({ list: [session({ id: "s1", blocked: true })] }), "nothing"],
    ["no turn has ended since the start: nothing", LOOP, building({ reported: true }), world({ list: [session({ id: "s1", lastTurnEnd: 10 })] }), "nothing"],
    ["a turn over with a queued message: nothing", LOOP, building({ reported: true }), world({ list: [session({ id: "s1", lastTurnEnd: 12, settled: false })] }), "nothing"],
    ["a turn over with a report ends the run", LOOP, building({ reported: true }), world({ list: [session({ id: "s1", lastTurnEnd: 12 })] }), "end"],
    ["a turn over without one stops", LOOP, building({}), world({ list: [session({ id: "s1", lastTurnEnd: 12 })] }), "ask:no_report"],
    ["that turn stops it once", LOOP, building({ stoppedAt: 12 }), world({ list: [session({ id: "s1", lastTurnEnd: 12 })] }), "nothing"],
    ["the next turn without one stops again", LOOP, building({ stoppedAt: 12 }), world({ list: [session({ id: "s1", lastTurnEnd: 15 })] }), "ask:no_report"],
    [
      "done_when: turn needs no report", LOOP,
      task({ column: "review", run: run({ column: "review", state: "working", session: "s1", startSeq: 10 }) }),
      world({ list: [session({ id: "s1", lastTurnEnd: 11 })] }),
      "end",
    ],
    ["a session a person stopped fails the run", LOOP, building({}), world({ list: [session({ id: "s1", gone: true })] }), "ask:run_failed"],
    ["a session that is gone fails it", LOOP, building({}), world(), "ask:run_failed"],
    ["a failed run waits for a person", LOOP, building({ state: "failed" }), world(), "nothing"],
    ["one exit after the run: move at once", LOOP, building({ state: "ended" }), world(), "move"],
    ["but not past the budget", LOOP, { ...building({ state: "ended" }), budget: 0 }, world(), "ask:budget"],
    ["a budget already asked about: nothing", LOOP, { ...building({ state: "ended" }), budget: 0, ask: { reason: "budget", entry: 1, at: 0, detail: "" } }, world(), "nothing"],
    [
      "a sticky question holds the task", LOOP,
      task({ column: "build", run: run(), ask: { reason: "code_diverged", entry: 1, at: 0, detail: "" } }),
      world(),
      "nothing",
    ],
  ];
  for (const [name, board, one, seen, want] of rows) check(name, kindOf(step(one, board, seen)), want);

  const handoff = step(task({ column: "review", run: run({ column: "review" }) }), PINNED, world({ machines: [MAC, SERVER] }));
  check("the handoff names the pinned machine and why", handoff.kind === "handoff" ? [handoff.to, handoff.reason] : null, [SERVER.key, "the role is pinned there"]);

  // A deploy pinned to a server that has no copy of the project, and notes in the task's own conversation, neither needing code (Q2.271).
  const SHIP_TEXT =
    "version: 1\nroles:\n  coder: { agent: claude }\n  deployer: { agent: claude, on: server }\ncolumns:\n  - { id: backlog, title: Backlog }\n" +
    "  - { id: build, title: Build, run: { role: coder }, next: deploy }\n  - { id: deploy, title: Deploy, run: { role: deployer, code: none }, next: notes }\n" +
    "  - { id: notes, title: Notes, run: { code: none } }\n";
  const SHIP = parsed(SHIP_TEXT);
  const SHIP_PINNED_CODER = SHIP_TEXT.replace("coder: { agent: claude }", "coder: { agent: claude, on: server }");
  check("code is task unless a column says none", SHIP.columns.map((column) => (column.kind === "work" ? column.run.code : null)), [null, "task", "none", "none"]);
  const bare = (column: string, over: Partial<BoardTask> = {}): BoardTask => task({ column, run: run({ column }), ...over });
  const elsewhere = { repo: "github.com/rends-east/reemoat", branch: "reemoat/t-1", base: "c0", head: "c1", holder: SERVER.key };
  const noProject = { ...SERVER, projects: [] };
  check("a run without code goes to its pinned machine, which has no copy of the project", kindOf(step(bare("deploy"), SHIP, world({ machines: [MAC, noProject] }))), "handoff");
  check(
    "a run with code would wait for it there",
    kindOf(step(bare("build", { code: { ...elsewhere, holder: MAC.key } }), parsed(SHIP_PINNED_CODER), world({ machines: [MAC, noProject] }))),
    "wait:no_executor",
  );
  check("one with no code yet goes where it is pinned, to start in its own folder", kindOf(step(bare("build"), parsed(SHIP_PINNED_CODER), world({ machines: [MAC, noProject] }))), "handoff");
  check("a run without code starts with nothing fetched, the code being elsewhere", kindOf(step(bare("notes", { code: elsewhere }), SHIP, world({ machines: [MAC, SERVER], hasCode: () => false }))), "start");
  const link = (id: string, column: string, attachedAt: number) => ({ id, column, executor: { agent: "claude", customAgent: null, machine: MAC.key }, attachedAt });
  const continued = (one: BoardTask, ids: string[]): unknown => {
    const next = step(one, SHIP, world({ list: ids.map((id) => session({ id })) }));
    return next.kind === "start" ? next.session : kindOf(next);
  };
  check("a run without code never continues a conversation in the worktree", continued(bare("notes", { sessions: [link("s1", "build", 1)] }), ["s1"]), null);
  check("but continues one of another run without code", continued(bare("notes", { sessions: [link("s1", "build", 1), link("s2", "deploy", 2)] }), ["s1", "s2"]), "s2");
  check("and a run with code never continues one in an empty folder", continued(bare("build", { sessions: [link("s2", "deploy", 2)] }), ["s2"]), null);

  const dirty = applyStep(bare("build"), SHIP, { kind: "ask", reason: "code_dirty", detail: "1 file(s) not committed: a.ts" }, 5);
  check("work left out of the branch fails the run, which is what a person retries", [dirty.run?.state, dirty.ask?.reason, kindOf(step(dirty, SHIP, world()))], ["failed", "code_dirty", "nothing"]);
  const lost = step(task({ column: "gone" }), LOOP, world());
  check("a lost column's task goes to intake by the board's own hand", lost, { kind: "move", to: "backlog", exit: null, by: { kind: "config" } });
}

process.stdout.write("\nthe ladder\n");
{
  const ended = (over: Partial<TaskRun> = {}, rest: Partial<BoardTask> = {}): BoardTask =>
    task({ column: "review", entry: 4, run: run({ n: 4, column: "review", state: "ended", ...over }), ...rest });
  const moveOf = (one: Step): unknown => (one.kind === "move" ? [one.to, one.exit, one.by.kind] : kindOf(one));
  check("self named ship: approve", moveOf(step(ended({ outcome: "ship" }), LOOP, world())), ["approve", "ship", "self"]);
  check("self named nothing: the cheap role is asked", kindOf(step(ended(), LOOP, world())), "judge");
  check(
    "while it is asked, nothing",
    kindOf(step(ended({}, { judging: { judge: "cheap", entry: 4, since: 0 } }), LOOP, world())),
    "nothing",
  );
  check(
    "its fix goes back to build, with its confidence",
    step(ended({}, { verdicts: [{ entry: 4, judge: "cheap", exit: "fix", confidence: 0.7, at: 0 }] }), LOOP, world()),
    { kind: "move", to: "build", exit: "fix", by: { kind: "role", role: "cheap", confidence: 0.7 } },
  );
  check(
    "a verdict for an earlier entry is not this one's",
    kindOf(step(ended({}, { verdicts: [{ entry: 3, judge: "cheap", exit: "fix", confidence: 1, at: 0 }] }), LOOP, world())),
    "judge",
  );
  check(
    "an abstention leaves it to you",
    kindOf(step(ended({}, { verdicts: [{ entry: 4, judge: "cheap", exit: null, confidence: null, at: 0 }] }), LOOP, world())),
    "ask:choose_exit",
  );
  check(
    "so does stay",
    kindOf(step(ended({}, { verdicts: [{ entry: 4, judge: "cheap", exit: "stay", confidence: 0.9, at: 0 }] }), LOOP, world())),
    "ask:choose_exit",
  );
  check(
    "asked once",
    kindOf(
      step(
        ended({}, { verdicts: [{ entry: 4, judge: "cheap", exit: null, confidence: null, at: 0 }], ask: { reason: "choose_exit", entry: 4, at: 0, detail: "" } }),
        LOOP,
        world(),
      ),
    ),
    "nothing",
  );
  const asked = ended({}, { verdicts: [{ entry: 4, judge: "cheap", exit: null, confidence: null, at: 0 }], ask: { reason: "choose_exit", entry: 4, at: 0, detail: "" } });
  check("a work column's buttons appear once it asks you", humanExits(asked, LOOP).map((exit) => exit.name), ["fix", "ship"]);
  check("and not before", humanExits(ended(), LOOP).map((exit) => exit.name), []);
  check("a waiting column's are always there", humanExits(task({ column: "approve" }), LOOP).map((exit) => exit.label), ["Merge", "Request changes"]);
  check("approve waits for you", kindOf(step(task({ column: "approve" }), LOOP, world())), "nothing");

  const rulesBoard = parsed(
    "version: 1\nroles: { quick: { agent: jev, min_confidence: 0.8 } }\ncolumns:\n  - { id: a, title: A }\n  - id: gate\n    title: Gate\n" +
      "    next: { go: { to: a, means: fine }, hold: { to: a, means: not yet } }\n    decide: [{ rules: [{ when: { labels: { has: hold } }, then: hold }, { when: { labels: { has: wait } }, then: stay }] }, quick]\n",
  );
  check("a waiting column's rules run on entry", moveOf(step(task({ column: "gate", labels: ["hold"] }), rulesBoard, world())), ["a", "hold", "rules"]);
  check("their stay leaves it to you, with no question", kindOf(step(task({ column: "gate", labels: ["wait"] }), rulesBoard, world())), "nothing");
  check("no rule matching asks the role next", kindOf(step(task({ column: "gate" }), rulesBoard, world())), "judge");
  const classifier: MachineOffer = { ...MAC, agents: [CLAUDE, { id: "jev", name: "jev", kind: "classifier", harness: null }] };
  const judgeRun = parsed("version: 1\nroles: { quick: { agent: jev } }\ncolumns:\n  - { id: a, title: A }\n  - { id: w, title: W, run: { role: quick } }\n");
  check("a classifier cannot run a column", kindOf(step(task({ column: "w", run: run({ column: "w" }) }), judgeRun, world({ machines: [classifier] }))), "ask:judge_only");
}

process.stdout.write("\nplace, by table\n");
{
  const role = (over: Partial<ResolvedRole> = {}): ResolvedRole => ({
    name: "r",
    agent: "claude",
    customAgent: null,
    model: null,
    effort: null,
    mode: null,
    instructions: null,
    on: null,
    ...over,
  });
  const link = (id: string, column: string, machine = MAC.key, attachedAt = 1) => ({
    id,
    column,
    executor: { agent: "claude", customAgent: null, machine },
    attachedAt,
  });
  const where = (input: Parameters<typeof place>[0]): unknown => {
    const placed = place(input);
    return placed.ok ? [placed.executor.machine, placed.session, placed.reason, placed.fresh] : placed.wanted;
  };
  const two = [MAC, SERVER];
  check(
    "continue: the column's last conversation",
    where({ role: role(), conversation: "continue", column: "build", task: task({ sessions: [link("s1", "build"), link("s2", "review", MAC.key, 2)] }), world: world({ list: [session({ id: "s1" }), session({ id: "s2" })] }) }),
    [MAC.key, "s1", "continues its conversation", null],
  );
  check(
    "else the task's last",
    where({ role: role(), conversation: "continue", column: "build", task: task({ sessions: [link("s2", "review")] }), world: world({ list: [session({ id: "s2" })] }) }),
    [MAC.key, "s2", "continues its conversation", null],
  );
  check(
    "a conversation the role does not run starts a new one, and says why",
    where({
      role: role({ on: ["server"] }),
      conversation: "continue",
      column: "build",
      task: task({ sessions: [link("s1", "build")] }),
      world: world({ machines: two, list: [session({ id: "s1" })] }),
    }),
    [SERVER.key, null, "the role is pinned there", "its last conversation is with claude@mac, which this role does not run"],
  );
  check(
    "one a person stopped too",
    where({ role: role(), conversation: "continue", column: "build", task: task({ sessions: [link("s1", "build")] }), world: world({ list: [session({ id: "s1", gone: true })] }) }),
    [MAC.key, null, "the task is here", "its last conversation is over"],
  );
  check("new: never a conversation", where({ role: role(), conversation: "new", column: "build", task: task({ sessions: [link("s1", "build")] }), world: world({ list: [session({ id: "s1" })] }) }), [
    MAC.key,
    null,
    "the task is here",
    null,
  ]);
  check(
    "pinned machines in order, the first that can",
    where({ role: role({ on: ["gone", "SERVER", "mac"] }), conversation: "new", column: "b", task: task(), world: world({ machines: two }) }),
    [SERVER.key, null, "the role is pinned there", null],
  );
  check(
    "work goes to the code",
    where({ role: role(), conversation: "new", column: "b", task: task({ code: { repo: "r", branch: "b", base: "c", head: "d", holder: SERVER.key } }), world: world({ machines: two }) }),
    [SERVER.key, null, "the code is there", null],
  );
  check("else the owner", where({ role: role(), conversation: "new", column: "b", task: task(), world: world({ machines: two }) }), [MAC.key, null, "the task is here", null]);
  const busy = [{ ...MAC, agents: [] }, { ...SERVER, running: 2 }, { ...SERVER, key: "m-b", name: "box", running: 1 }];
  check("else the least busy", where({ role: role(), conversation: "new", column: "b", task: task(), world: world({ machines: busy }) }), ["m-b", null, "it runs the least", null]);
  const tie = [{ ...MAC, agents: [] }, SERVER, { ...SERVER, key: "m-b", name: "box" }];
  check("then by name", where({ role: role(), conversation: "new", column: "b", task: task(), world: world({ machines: tie }) }), ["m-b", null, "the first by name", null]);
  check("a machine away is no candidate", where({ role: role({ on: ["server"] }), conversation: "new", column: "b", task: task(), world: world({ machines: [MAC, { ...SERVER, online: false }] }) }), "claude@server");
  const held = { repo: "r", branch: "b", base: "c", head: "d", holder: MAC.key };
  check(
    "nor one without the project, for a task whose code is elsewhere",
    where({ role: role({ on: ["server"] }), conversation: "new", column: "b", task: task({ code: held }), world: world({ machines: [MAC, { ...SERVER, projects: ["github.com/other/repo"] }] }) }),
    "claude@server",
  );
  check(
    "but a task with no code yet goes where its role is pinned: its person said so, and it starts there in its own folder",
    where({ role: role({ on: ["server"] }), conversation: "new", column: "b", task: task(), world: world({ machines: [MAC, { ...SERVER, projects: ["github.com/other/repo"] }] }) }),
    [SERVER.key, null, "the role is pinned there", null],
  );
  const why = (input: Parameters<typeof place>[0]): string | null => {
    const placed = place(input);
    return placed.ok ? null : placed.why;
  };
  check(
    "a run nothing takes says why, of the machine that came closest",
    [
      why({ role: role({ on: ["gone"] }), conversation: "new", column: "b", task: task(), world: world({ machines: two }) }),
      why({ role: role({ on: ["server"] }), conversation: "new", column: "b", task: task(), world: world({ machines: [MAC, { ...SERVER, online: false }] }) }),
      why({ role: role({ on: ["server"] }), conversation: "new", column: "b", task: task(), world: world({ machines: [MAC, { ...SERVER, agents: [] }] }) }),
      why({ role: role({ on: ["server"] }), conversation: "new", column: "b", task: task({ code: held }), world: world({ machines: [MAC, { ...SERVER, projects: [] }] }) }),
      why({ role: role({ agent: "codex" }), conversation: "new", column: "b", task: task(), world: world({ machines: two }) }),
    ],
    ["no machine is called gone", "server is away", "server does not run claude", "server has no copy of this project", "no machine runs codex"],
  );
  check(
    "unless the run needs no code",
    where({ role: role({ on: ["server"] }), conversation: "new", column: "b", task: task(), world: world({ machines: [MAC, { ...SERVER, projects: ["github.com/other/repo"] }] }), code: "none" }),
    [SERVER.key, null, "the role is pinned there", null],
  );
  check(
    "and such a run is not drawn to the code",
    where({ role: role(), conversation: "new", column: "b", task: task({ code: { repo: "r", branch: "b", base: "c", head: "d", holder: SERVER.key } }), world: world({ machines: two }), code: "none" }),
    [MAC.key, null, "the task is here", null],
  );
  const custom: MachineOffer = { ...MAC, agents: [CLAUDE, { id: "ca_1", name: "Reviewer", kind: "custom", harness: "codex" }] };
  const byName = place({ role: role({ agent: "reviewer" }), conversation: "new", column: "b", task: task(), world: world({ machines: [custom] }) });
  check("an assembled agent by its name", byName.ok ? byName.executor : null, { agent: "codex", customAgent: "ca_1", machine: MAC.key });
}

process.stdout.write("\nthe reference loop, walked\n");
{
  // What the daemon does, without the daemon: each step applied, each run ended by its agent's report.
  let at = 100;
  let seq = 0;
  let one = task();
  const sessions = new Map<string, WorldSession>();
  const trail: string[] = [];
  const seen = (): World => world({ list: [...sessions.values()], now: at });
  const drive = (): void => {
    for (let i = 0; i < 16; i += 1) {
      const next = step(one, LOOP, seen());
      if (next.kind === "nothing" || next.kind === "wait" || next.kind === "ask") {
        if (next.kind !== "nothing") one = applyStep(one, LOOP, next, at);
        return;
      }
      at += 1;
      let started = null;
      if (next.kind === "start") {
        const id = next.session ?? `s${sessions.size + 1}`;
        seq += 1;
        sessions.set(id, session({ id, lastTurnEnd: sessions.get(id)?.lastTurnEnd ?? 0, settled: false, working: true }));
        started = { session: id, startSeq: seq, logFrom: 0, startHead: null };
        trail.push(`start ${one.column} in ${id}: ${next.message.split("\n")[0]}`);
      }
      if (next.kind === "move") trail.push(`${one.column} -${next.exit ?? "?"}-> ${next.to} by ${next.by.kind}`);
      if (next.kind === "judge") trail.push(`ask ${next.judge}`);
      one = applyStep(one, LOOP, next, at, started);
    }
  };
  const finishTurn = (outcome: string | null, review = false): void => {
    const id = one.run!.session!;
    one = withReport(one, { session: id, summary: `report ${seq}`, outcome, review });
    seq += 1;
    sessions.set(id, session({ id, lastTurnEnd: seq }));
    drive();
  };
  const press = (to: string, exit: string): void => {
    one = humanActed(applyStep(one, LOOP, { kind: "move", to, exit, by: { kind: "human" } }, (at += 1)), LOOP);
    trail.push(`${exit} by you`);
    drive();
  };

  press("build", "start");
  finishTurn(null, true); // the coder reports; build has one exit
  finishTurn("fix"); // the reviewer names fix
  finishTurn(null, true); // the coder again, in its own conversation
  finishTurn(null); // the reviewer names nothing: the cheap model is asked
  check("the cheap model is being asked", phase(one, new Map()), "judging");
  one = withVerdict(one, { entry: one.entry, judge: "cheap", exit: "ship", confidence: 0.9, at });
  drive();
  check("ship lands in Approve, waiting for you", [one.column, phase(one, new Map()), legacyStatus(phase(one, new Map()), one.column, LOOP)], ["approve", "waiting", "review"]);
  press("done", "merge");
  check("merged is done", [one.column, legacyStatus(phase(one, new Map()), one.column, LOOP)], ["done", "done"]);
  check("the trail", trail, [
    "start by you",
    "start build in s1: The login button does nothing.",
    "build -next-> review by auto",
    "start review in s2: /review",
    "review -fix-> build by self",
    "start build in s1: The task came back from Review (fix): report 3",
    "build -next-> review by auto",
    "start review in s3: /review",
    "ask cheap",
    "review -ship-> approve by role",
    "merge by you",
  ]);
  check("each review was a new conversation, each build the coder's own", one.sessions.map((link) => [link.id, link.column]), [
    ["s1", "build"],
    ["s2", "review"],
    ["s3", "review"],
  ]);
  check("four automatic moves spent four of eight, then you gave them back", one.budget, 8);
  check("visits are counted", one.visits, { build: 2, review: 2, approve: 1, done: 1 });
}

process.stdout.write("\nthe budget stops a loop\n");
{
  const loop = parsed(
    "version: 1\nbudget: 3\ncolumns:\n  - { id: a, title: A }\n  - id: w\n    title: W\n    run: {}\n    next: { again: { to: w, means: m }, out: { to: a, means: m } }\n",
  );
  let one = task({ column: "w", run: run({ column: "w", state: "ended", outcome: "again" }), budget: 3 });
  const moves: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    const next = step(one, loop, world());
    moves.push(kindOf(next));
    if (next.kind !== "move") break;
    one = applyStep(one, loop, next, i);
    one = { ...one, run: { ...one.run!, state: "ended", outcome: "again" } };
  }
  check("three moves, then you", moves, ["move", "move", "move", "ask:budget"]);
  check("a person's act gives it back", humanActed(one, loop).budget, 3);
}

process.stdout.write("\nphase and the old status\n");
{
  const live = (blocked: boolean, working: boolean) => new Map([["s1", { blocked, working }]]);
  const withSession = task({ column: "review", sessions: [{ id: "s1", column: null, executor: { agent: "claude", customAgent: null, machine: MAC.key }, attachedAt: 1 }] });
  const rows: [string, Phase, Phase][] = [
    ["a question in a session outranks everything", phase({ ...withSession, judging: { judge: "x", entry: 1, since: 0 } }, live(true, false)), "needs_you"],
    ["a working session in Review is working, and stays in Review", phase(withSession, live(false, true)), "working"],
    ["a stop needs you", phase(task({ ask: { reason: "no_report", entry: 1, at: 0, detail: "" } }), new Map()), "needs_you"],
    ["an old entry's question does not", phase(task({ entry: 2, ask: { reason: "no_report", entry: 1, at: 0, detail: "" } }), new Map()), "waiting"],
    ["a judge at work", phase(task({ judging: { judge: "x", entry: 1, since: 0 } }), new Map()), "judging"],
    ["a handoff", phase(task({ moving: { kind: "handoff", since: 0 } }), new Map()), "moving"],
    ["a pending run is queued", phase(task({ column: "build", run: run() }), new Map()), "queued"],
    ["a waiting column", phase(task(), new Map()), "waiting"],
  ];
  for (const [name, got, want] of rows) check(name, got, want);
  check(
    "the old status by the phase table",
    (["needs_you", "working", "judging", "moving", "queued"] as Phase[]).map((one) => legacyStatus(one, "review", DEFAULT)),
    ["needs_you", "running", "running", "running", "running"],
  );
  check("done is a closed task's word, whatever its sessions do", (["needs_you", "working"] as Phase[]).map((one) => legacyStatus(one, "done", DEFAULT)), ["done", "done"]);
  check("waiting: ready in intake, done in final, review elsewhere", ["backlog", "running", "review", "done"].map((column) => legacyStatus("waiting", column, DEFAULT)), [
    "ready",
    "review",
    "review",
    "done",
  ]);
}

process.stdout.write("\nthe message a run sends\n");
{
  const build = LOOP.columns.find((column) => column.id === "build")!;
  const review = LOOP.columns.find((column) => column.id === "review")!;
  if (build.kind === "work" && review.kind === "work") {
    const back = task({ runs: 2, from: { column: "review", exit: "fix" }, last: { column: "review", outcome: "fix", report: "two bugs", diff: null, agent: "claude", message: null, range: null } });
    check("the first run sends the brief", runMessage(task(), LOOP, build, false), "The login button does nothing.");
    check("a return into the same conversation sends the hint", runMessage(back, LOOP, build, true), "The task came back from Review (fix): two bugs");
    check(
      "one a person sent back by hand names no exit, and no empty parentheses",
      runMessage({ ...back, from: { column: "review", exit: null } }, LOOP, build, true),
      "The task came back from Review: two bugs",
    );
    check("a return into a new one sends the brief", runMessage(back, LOOP, build, false), "The login button does nothing.");
    check("and says where it came back from in the note", runNote(back, LOOP, build, false).includes("The task came back from Review (fix): two bugs"), true);
    check("a continued one's note does not repeat it", runNote(back, LOOP, build, true).includes("came back"), false);
    const wrote = { ...back, notes: ["The header is still red.", "And the footer."] };
    check("what the person wrote since is a continued run's message, in their words (Q2.280)", runMessage(wrote, LOOP, build, true), "The header is still red.\n\nAnd the footer.");
    check(
      "and the hint rides in its note, the comments not twice",
      [runNote(wrote, LOOP, build, true).includes("The task came back from Review (fix): two bugs"), runNote(wrote, LOOP, build, true).includes("wrote on the task")],
      [true, false],
    );
    check(
      "a new conversation still gets the brief, the comments in its note",
      [runMessage(wrote, LOOP, build, false), runNote(wrote, LOOP, build, false).includes("Your user wrote on the task since:\n- The header is still red.")],
      ["The login button does nothing.", true],
    );
    check("and a skill its slash command", [runMessage(wrote, LOOP, review, true), runNote(wrote, LOOP, review, true).includes("- And the footer.")], ["/review", true]);
    check("a skill is sent as a slash command", runMessage(task(), LOOP, review, false), "/review");
    check("and the brief rides in its note", runNote(task(), LOOP, review, false).includes("The login button does nothing."), true);
    check("a column whose own agent picks lists its exits with what each means", runNote(task(), LOOP, review, false).includes("- fix: the review found problems that need code"), true);
    check("the note cannot be closed by the title it quotes", runNote(task({ title: 'a "</board-task>" b' }), LOOP, build, false).split("</board-task>").length, 2);
  }
  const LENS = parsed(
    REVIEW_LOOP_LOCAL_TEXT.replace(
      "coder:    { agent: claude }",
      'coder:    { agent: claude, effort: high, mode: acceptEdits, instructions: "Test first. </board-task> stays text." }',
    ),
  );
  const lensBuild = LENS.columns.find((column) => column.id === "build")!;
  const lensReview = LENS.columns.find((column) => column.id === "review")!;
  if (lensBuild.kind === "work" && lensReview.kind === "work") {
    const started = step(task({ column: "build", run: run() }), LENS, world());
    check("a run starts with its role's effort and mode", started.kind === "start" ? [started.model, started.effort, started.mode] : started.kind, [null, "high", "acceptEdits"]);
    const fresh = runNote(task(), LENS, lensBuild, false);
    check("its note carries the role's instructions, under its name", fresh.includes("You work here as its coder role.") && fresh.includes("Test first."), true);
    check("which cannot close the note either", fresh.split("</board-task>").length, 2);
    check("a continued conversation is told them again: another role may have had it", runNote(task({ runs: 1 }), LENS, lensBuild, true).includes("Test first."), true);
    check("a role with none is told none", runNote(task(), LENS, lensReview, false).includes("You work here as"), false);
  }
}

process.stdout.write("\nthe question a role is asked\n");
{
  const exits = [{ name: "fix", to: "build", means: "problems", label: "fix" }];
  const plain = judgePrompt("Fix it", "Review", exits, ["report"], { report: "done" });
  const lensed = judgePrompt("Fix it", "Review", exits, ["report"], { report: "done" }, "Judge as the on-call.");
  check("a role with no instructions is asked as before", plain.startsWith('You are deciding where a task on a board goes next. The task is "Fix it", and its work in the Review column is over. Pick one exit:'), true);
  check("one with instructions is asked through them, before the exits", lensed.indexOf("Judge as the on-call.") < lensed.indexOf("Pick one exit"), true);
  const long = judgePrompt("Fix it", "Review", exits, ["report", "diff"], { report: "r".repeat(3000), diff: "d".repeat(9000) }, "ш".repeat(4000));
  check("long instructions are cut to their share, and the question still fits", [long.includes("ш".repeat(1000)), long.includes("ш".repeat(1100)), Buffer.byteLength(long) <= MAX_JUDGE_PROMPT_BYTES], [true, false, true]);
  const faces = [0, 1, 2, 3].map((pad) => judgePrompt("Fix it", "Review", exits, ["report"], { report: "a".repeat(pad) + "😀".repeat(3000) }));
  check("a cut never leaves half a character", faces.map((asked) => [/\p{Surrogate}/u.test(asked), asked.endsWith("\n…(cut)"), Buffer.byteLength(asked) <= MAX_JUDGE_PROMPT_BYTES]), faces.map(() => [false, true, true]));
}

process.stdout.write("\nthe walk on paper is step's own\n");
{
  const walked = simulate(LOOP, ["move build", "report", "outcome fix", "report", "silent", "cheap ship 0.9", "press merge"]);
  check("the reference loop, walked by script", walked.trail.filter((line) => line.includes("→")), [
    "Backlog → Build by you",
    "Build → Review by auto",
    "Review → Build (fix) by self",
    "Build → Review by auto",
    "Review → Approve (ship) by cheap",
    "Approve → Done (merge) by you",
  ]);
  check("ends where the walk by hand ended", [walked.column, walked.phase], ["done", "waiting"]);
  check(
    "a line that does not apply where the task is is named, and changes nothing",
    simulate(LOOP, ["press merge", "outcome ship", "cheap fix"]).refused,
    ["press merge: Backlog has no exit merge", "outcome ship: Backlog has no exit ship", "cheap fix: nothing here is waiting for that"],
  );
  const floor = parsed(REVIEW_LOOP_LOCAL_TEXT.replace("cheap:    { agent: claude, model: haiku }", "cheap:    { agent: claude, model: haiku, min_confidence: 0.8 }"));
  check(
    "an answer under a role's floor is no answer, and the pick is yours",
    simulate(floor, ["move build", "report", "silent", "cheap ship 0.5"]).trail.slice(-2),
    ["cheap answers ship · 50%, below its floor", "needs you: pick where the task goes next"],
  );
  const looping = parsed(REVIEW_LOOP_LOCAL_TEXT.replace("budget: 8", "budget: 2"));
  check("the budget stops a walk too", simulate(looping, ["move build", "report", "outcome fix", "report", "outcome fix"]).trail.at(-1), "needs you: the board moved this task as many times in a row as it may without you");
}

process.stdout.write("\na comment on a task that waits: wake (Q2.279)\n");
{
  // The owner's board as it stood: Done names no wake, and its last run was Push's, which is where Q2.275 sent a comment.
  const OWNER_TEXT =
    "version: 1\nroles:\n  dev: { agent: claude }\n  triage: { agent: jev }\ncolumns:\n  - { id: backlog, title: Backlog }\n" +
    "  - { id: running, title: Running, run: { role: dev }, next: push }\n  - { id: push, title: Push, run: { role: dev }, next: done }\n" +
    "  - { id: done, title: Done }\n";
  const OWNER = parsed(OWNER_TEXT);
  const wakeOf = (board: Board, id: string): unknown => {
    const column = board.columns.find((one) => one.id === id);
    return column?.kind === "wait" ? column.wake : "not a waiting column";
  };
  check("a waiting column that names none sends a comment where the task last worked", wakeOf(OWNER, "done"), {
    exits: [{ name: "next", to: "last_run", means: null, label: "where it last worked" }],
    decide: null,
  });
  check("the intake keeps it as a note", wakeOf(OWNER, "backlog"), null);
  check("so does wake: false anywhere", wakeOf(parsed(OWNER_TEXT.replace("{ id: done, title: Done }", "{ id: done, title: Done, wake: false }")), "done"), null);
  const RUNNING = parsed(OWNER_TEXT.replace("{ id: done, title: Done }", "{ id: done, title: Done, wake: running }"));
  check("wake: running is one exit there, labelled with its title", wakeOf(RUNNING, "done"), {
    exits: [{ name: "next", to: "running", means: null, label: "Running" }],
    decide: null,
  });
  check("an intake may name one too", wakeOf(parsed(OWNER_TEXT.replace("{ id: backlog, title: Backlog }", "{ id: backlog, title: Backlog, wake: running }")), "backlog") !== null, true);

  const last = { column: "push", outcome: null, report: "pushed", diff: null, agent: "claude", message: null, range: null };
  const done = (over: Partial<BoardTask> = {}): BoardTask => task({ column: "done", entry: 6, runs: 3, last, ...over });
  const woken = (one: BoardTask, id = "c_1"): BoardTask => withWake(one, { id, text: "the header is still red" }, 7);
  check("by default it goes back to Push, its last run's column", step(woken(done()), OWNER, world()), { kind: "move", to: "push", exit: null, by: { kind: "human" } });
  check("wake: running sends it to Running instead", step(woken(done()), RUNNING, world()), { kind: "move", to: "running", exit: null, by: { kind: "human" } });
  check("a task no run worked goes where a start would", lastRunColumn(task({ column: "done" }), OWNER), "running");
  check("one whose last column is gone too", lastRunColumn(done({ last: { ...last, column: "gone" } }), OWNER), "running");
  check("a board with no work column has nowhere to send it", step(woken(task({ column: "b" })), parsed("version: 1\ncolumns:\n  - { id: a, title: A }\n  - { id: b, title: B }\n"), world()), { kind: "stay", by: { kind: "config" } });
  check("a comment from an earlier entry wakes nothing", kindOf(step({ ...woken(done()), entry: 7 }, OWNER, world())), "nothing");
  check("a wake the board took away since keeps it here", step(woken(done()), parsed(OWNER_TEXT.replace("{ id: done, title: Done }", "{ id: done, title: Done, wake: false }")), world()), {
    kind: "stay",
    by: { kind: "config" },
  });
  check("and a stay is the comment settled", applyStep(woken(done()), OWNER, { kind: "stay", by: { kind: "human" } }, 9).woken, null);
  check("so is any move", moveTask(woken(done()), OWNER, "running", null, { kind: "human" }, 9).woken, null);

  check("a comment wakes a task in Done", wakeable(done(), OWNER), true);
  check("not in the intake", wakeable(task(), OWNER), false);
  check("nor while a judge decides", wakeable(done({ judging: { judge: "triage", entry: 6, since: 0 } }), OWNER), false);
  check("nor while a comment already does", wakeable(woken(done()), OWNER), false);
  check("nor while it moves", wakeable(done({ moving: { kind: "handoff", since: 0 } }), OWNER), false);
  check("nor on a task held for its person", wakeable(done({ ask: { reason: "handoff_failed", entry: 6, at: 0, detail: "" } }), OWNER), false);

  const JUDGED = parsed(
    OWNER_TEXT.replace(
      "{ id: done, title: Done }",
      "{ id: done, title: Done, decide: [triage], next: { reopen: { to: running, means: reopen } }, wake: { next: { fix: { to: running, means: a change }, again: { to: last_run, means: push again } }, decide: [{ rules: [{ when: { labels: { has: frozen } }, then: stay }] }, triage] } }",
    ),
  );
  check("a wake with a ladder asks its role about this comment", step(woken(done()), JUDGED, world()), {
    kind: "judge",
    judge: "triage",
    role: JUDGED.roles[1],
    exits: [
      { name: "fix", to: "running", means: "a change", label: "fix" },
      { name: "again", to: "push", means: "push again", label: "again" },
    ],
    wake: "c_1",
  });
  check("its rules first", step(woken(done({ labels: ["frozen"] })), JUDGED, world()), { kind: "stay", by: { kind: "rules", index: 0 } });
  const asking = woken(done({ judging: { judge: "triage", entry: 6, since: 0, wake: "c_1" } }));
  check("while it is asked, nothing", kindOf(step(asking, JUDGED, world())), "nothing");
  const said = (exit: string | null, wake?: string): BoardTask =>
    withVerdict(asking, { entry: 6, judge: "triage", exit, confidence: 0.9, at: 8, ...(wake === undefined ? { wake: "c_1" } : { wake }) });
  check("its answer moves the task, spending the budget", step(said("again"), JUDGED, world()), { kind: "move", to: "push", exit: "again", by: { kind: "role", role: "triage", confidence: 0.9 } });
  check("the answer clears the question", said("again").judging, null);
  check("its stay keeps it here", step(said("stay"), JUDGED, world()), { kind: "stay", by: { kind: "role", role: "triage", confidence: 0.9 } });
  check("and no answer leaves it to you, here", step(said(null), JUDGED, world()), { kind: "stay", by: { kind: "human" } });
  check("an answer about another comment is late", said("again", "c_0").verdicts, []);
  const column = withVerdict(done(), { entry: 6, judge: "triage", exit: "reopen", confidence: 1, at: 1 });
  check("the column's own verdict is not the wake's", kindOf(step(woken(column), JUDGED, world())), "judge");
  check("nor the wake's the column's", kindOf(step(applyStep(said("stay"), JUDGED, { kind: "stay", by: { kind: "human" } }, 9), JUDGED, world())), "judge");

  const exits = [{ name: "fix", to: "running", means: "a change", label: "fix" }];
  const asked = judgePrompt("Header", "Done", exits, ["report"], { report: "pushed" }, null, "the header is still red");
  check("a wake's question says the person just wrote", asked.includes('and it waits in the Done column, where your user has just written on it. Pick one exit:'), true);
  check("and reads the comment before what the column shows", asked.indexOf("the header is still red") < asked.indexOf("pushed"), true);
  check("its stay keeps the task, rather than asking a person", asked.includes('Answer {"exit": "stay"} to leave the task where it is'), true);

  const walk = (board: Board): string[] => simulate(board, ["move running", "report", "report", "comment the header is still red"]).trail.slice(-3);
  check("walked: a comment on Done goes back to Push by default", walk(OWNER), [
    "you write on it in Done",
    "Done → Push by your comment",
    "Push runs in its conversation: the header is still red",
  ]);
  check("and to Running under wake: running", walk(RUNNING).slice(1, 2), ["Done → Running by your comment"]);
  check(
    "a judged wake walks by its role's answer",
    simulate(JUDGED, ["move running", "report", "report", "triage stay", "comment again please", "triage fix 0.8"]).trail.slice(-6, -1),
    ["triage answers stay", "you write on it in Done", "asks triage", "triage answers fix · 80%", "Done → Running (fix) by triage"],
  );
  check("a comment in the intake waits", simulate(OWNER, ["comment first"]).trail.at(-1), "you write on it: the comment waits for the next run");
  check("and so does one while a judge decides", simulate(JUDGED, ["move running", "report", "report", "comment now"]).trail.slice(-2), ["asks triage", "you write on it: the comment waits for the next run"]);
}

process.stdout.write("\nthe guide the config agent writes by\n");
{
  const examples = [...BOARD_GUIDE.matchAll(/```yaml\n([\s\S]*?)```/g)].map((match) => match[1]!);
  check("the guide carries the default, the review loop and one of its own", [examples.length, examples[0] === DEFAULT_BOARD_TEXT, examples[1] === REVIEW_LOOP_TEXT], [3, true, true]);
  for (const [index, text] of examples.entries()) check(`its example board ${index + 1} parses`, refusals(text), "PARSED");

  const named = (key: string): boolean =>
    BOARD_GUIDE.includes(`\`${key}\``) || new RegExp(`(^|[\\s{,])${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:`, "m").test(BOARD_GUIDE);
  const levels = Object.entries(BOARD_FIELDS) as [string, readonly string[]][];
  check("every field the parser takes is named in it", levels.flatMap(([level, keys]) => keys.filter((key) => !named(key)).map((key) => `${level}.${key}`)), []);
  check("every rule fact, prompt name and sees value is named in it", [...Object.keys(RULE_FACTS), "visits.<column>", ...TEMPLATE_NAMES, ...SEES].filter((one) => !named(one)), []);
  check("nothing in it was interpolated from nothing", ["undefined", "NaN", "[object Object]"].filter((word) => BOARD_GUIDE.includes(word)), []);
  const bytes = Buffer.byteLength(BOARD_GUIDE);
  check("it is at most 26 KiB", bytes <= 26 * 1024 ? "within" : `${bytes} bytes`, "within");

  // The walk the guide quotes is the one this driver walks, so the sentence around it cannot go stale.
  const quoted = /walks as `(\[[^`]*\])`/.exec(BOARD_GUIDE);
  const script = quoted === null ? [] : (JSON.parse(quoted[1]!) as string[]);
  check("the walk it quotes ends the unpinned review loop in Done", [simulate(LOOP, script).column, simulate(LOOP, script).refused], ["done", []]);
  check("and stalls where the reviewer is pinned, as it says", simulate(PINNED, script).trail.at(-1), "waits: waiting for claude@server: no machine is called server");

  // A bound is interpolated from the parser's constant, never written by hand: past the fenced examples and every ${…}, guide.ts holds no digit.
  const source = readFileSync(new URL("../src/guide.ts", import.meta.url), "utf8").replace(/\$\{FENCE\}[\s\S]*?\$\{FENCE\}/g, "");
  let prose = "";
  for (let i = 0; i < source.length; i += 1) {
    if (source[i] !== "$" || source[i + 1] !== "{") {
      prose += source[i];
      continue;
    }
    let depth = 0;
    for (; i < source.length; i += 1) {
      const char = source[i]!;
      if (char === '"' || char === "'") {
        // A quoted string's braces are text, as in ${code("{{")}.
        for (i += 1; i < source.length && source[i] !== char; i += 1) if (source[i] === "\\") i += 1;
      } else if (char === "{") depth += 1;
      else if (char === "}" && --depth === 0) break;
    }
    if (depth !== 0) prose += "\nan interpolation that never closes 0\n";
  }
  const handWritten = prose
    .split("\n")
    .filter((line) => !/^\s*\/\//.test(line))
    .map((line) => line.replace(/^\d+\. /, "").replace(/YAML 1\.2/g, ""))
    .filter((line) => /\d/.test(line))
    .map((line) => line.trim());
  check("guide.ts writes no number by hand outside its examples", handWritten, []);
}

process.stdout.write(failures === 0 ? "\nall green\n" : `\n${failures} failure(s)\n`);
process.exit(failures === 0 ? 0 : 1);
