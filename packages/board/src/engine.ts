import {
  columnById,
  columnCode,
  isFlow,
  LAST_RUN,
  roleByName,
  SHORTHAND_EXIT,
  STAY,
  type Board,
  type Exit,
  type FlowColumn,
  type Judge,
  type Role,
  type WaitColumn,
  type WorkColumn,
} from "./config.js";
import { firstMatch, type RuleFacts } from "./rules.js";
import { renderTemplate, RETURN_BY_HAND_TEMPLATE, RETURN_TEMPLATE, type TemplateValues } from "./template.js";

export type MachineKey = string;

export const NO_EXECUTOR_ASK_MS = 24 * 60 * 60 * 1000;
export const MAX_STEPS_PER_EVENT = 16;

export interface Executor {
  agent: string;
  customAgent: string | null;
  machine: MachineKey;
}

export interface AgentOffer {
  id: string;
  name: string;
  kind: "harness" | "custom" | "classifier";
  harness: string | null;
}

export interface MachineOffer {
  key: MachineKey;
  name: string;
  online: boolean;
  agents: readonly AgentOffer[];
  projects: readonly string[] | null;
  running: number;
}

export type RunState = "pending" | "working" | "ended" | "failed";

export interface DiffStat {
  files: number;
  lines: number;
  paths: string[];
}

export interface TaskRun {
  n: number;
  column: string;
  state: RunState;
  executor: Executor | null;
  session: string | null;
  startedAt: number | null;
  startSeq: number;
  logFrom: number;
  startHead: string | null;
  reported: boolean;
  outcome: string | null;
  report: string | null;
  stoppedAt: number | null;
  endedAt: number | null;
  diff: DiffStat | null;
}

export type AskReason =
  | "no_agent"
  | "judge_only"
  | "no_executor"
  | "run_failed"
  | "no_report"
  | "choose_exit"
  | "budget"
  | "code_dirty"
  | "code_diverged"
  | "code_not_portable"
  | "handoff_failed";

export const STICKY_ASKS: readonly AskReason[] = ["run_failed", "code_dirty", "code_diverged", "code_not_portable", "handoff_failed"];

export type WaitReason = "no_executor" | "limit" | "code_holder_offline";

export type Actor =
  | { kind: "auto" }
  | { kind: "self" }
  | { kind: "rules"; index: number }
  | { kind: "role"; role: string; confidence: number | null }
  | { kind: "human" }
  | { kind: "config" };

export interface Verdict {
  entry: number;
  judge: string;
  exit: string | null;
  confidence: number | null;
  at: number;
  wake?: string;
}

export interface Woken {
  comment: string;
  text: string;
  entry: number;
  at: number;
}

export interface TaskCode {
  repo: string;
  branch: string;
  base: string;
  head: string | null;
  holder: MachineKey;
}

export interface TaskSessionLink {
  id: string;
  column: string | null;
  executor: Executor;
  attachedAt: number;
}

export interface LastRun {
  column: string;
  outcome: string | null;
  report: string | null;
  diff: DiffStat | null;
  agent: string | null;
  message: string | null;
  range: { from: string; to: string } | null;
}

export interface BoardTask {
  id: string;
  title: string;
  brief: string;
  summary: string | null;
  column: string;
  entry: number;
  enteredAt: number;
  epoch: number;
  budget: number;
  own: { agent: string; customAgent: string | null } | null;
  labels: readonly string[];
  visits: Readonly<Record<string, number>>;
  project: string | null;
  code: TaskCode | null;
  run: TaskRun | null;
  runs: number;
  verdicts: readonly Verdict[];
  ask: { reason: AskReason; entry: number; at: number; detail: string } | null;
  wait: { reason: WaitReason; entry: number; since: number; detail: string } | null;
  judging: { judge: string; entry: number; since: number; wake?: string } | null;
  moving: { kind: "handoff" | "sync"; since: number } | null;
  woken?: Woken | null;
  sessions: readonly TaskSessionLink[];
  from: { column: string; exit: string | null } | null;
  last: LastRun | null;
  notes: readonly string[];
}

export interface WorldSession {
  id: string;
  blocked: boolean;
  working: boolean;
  lastTurnEnd: number;
  settled: boolean;
  gone: boolean;
}

export interface World {
  now: number;
  self: MachineKey;
  sessions: ReadonlyMap<string, WorldSession>;
  machines: readonly MachineOffer[];
  busy(column: string, machine: MachineKey, task: string): number;
  ahead(task: BoardTask, column: string, machine: MachineKey): number;
  hasCode(task: BoardTask): boolean;
}

export type Step =
  | { kind: "nothing" }
  | { kind: "wait"; reason: WaitReason; detail: string }
  | { kind: "handoff"; to: MachineKey; executor: Executor; reason: string }
  | { kind: "sync" }
  | {
      kind: "start";
      executor: Executor;
      session: string | null;
      model: string | null;
      effort: string | null;
      mode: string | null;
      message: string;
      note: string;
      reason: string;
      fresh: string | null;
    }
  | { kind: "end" }
  | { kind: "judge"; judge: string; role: Role; exits: Exit[]; wake?: string }
  | { kind: "move"; to: string; exit: string | null; by: Actor }
  | { kind: "stay"; by: Actor }
  | { kind: "ask"; reason: AskReason; detail: string; turn?: number };

export type Phase = "needs_you" | "working" | "judging" | "moving" | "queued" | "waiting";
export const PHASES: readonly Phase[] = ["needs_you", "working", "judging", "moving", "queued", "waiting"];
export type LegacyStatus = "ready" | "running" | "needs_you" | "review" | "done";

const NOTHING: Step = { kind: "nothing" };

export function step(task: BoardTask, board: Board, world: World): Step {
  const column = columnById(board, task.column);
  if (!isFlow(column)) return { kind: "move", to: board.intake, exit: null, by: { kind: "config" } };
  if (task.ask !== null && task.ask.entry === task.entry && STICKY_ASKS.includes(task.ask.reason)) return NOTHING;
  if (column.kind === "work") {
    const run = task.run;
    if (run === null || run.n !== task.entry || run.column !== column.id) return NOTHING;
    switch (run.state) {
      case "pending":
        return startStep(task, board, column, world);
      case "working":
        return workingStep(task, column, world) ?? { kind: "end" };
      case "failed":
        return NOTHING;
      case "ended":
        return exitStep(task, board, column);
    }
  }
  if (task.woken != null && task.woken.entry === task.entry) return wakeStep(task, board, column);
  if (column.final) return NOTHING;
  return exitStep(task, board, column);
}

function workingStep(task: BoardTask, column: WorkColumn, world: World): Step | null {
  const run = task.run!;
  const session = run.session === null ? undefined : world.sessions.get(run.session);
  if (session === undefined || session.gone) return { kind: "ask", reason: "run_failed", detail: "the run's conversation was stopped or cannot come back" };
  if (session.blocked || session.working) return NOTHING;
  if (session.lastTurnEnd <= run.startSeq || !session.settled) return NOTHING;
  if (column.run.doneWhen === "turn" || run.reported) return null;
  if (run.stoppedAt === session.lastTurnEnd) return NOTHING;
  return { kind: "ask", reason: "no_report", detail: "the agent ended its turn without a report", turn: session.lastTurnEnd };
}

export interface ResolvedRole {
  name: string | null;
  agent: string;
  customAgent: string | null;
  model: string | null;
  effort: string | null;
  mode: string | null;
  instructions: string | null;
  on: string[] | null;
}

export function runRole(task: BoardTask, board: Board, column: WorkColumn): ResolvedRole | null {
  if (column.run.role !== null) {
    const role = roleByName(board, column.run.role);
    return role === null ? null : fromRole(role);
  }
  if (task.own !== null) {
    return { name: null, agent: task.own.agent, customAgent: task.own.customAgent, model: null, effort: null, mode: null, instructions: null, on: null };
  }
  const fallback = roleByName(board, "default");
  return fallback === null ? null : fromRole(fallback);
}

function fromRole(role: Role): ResolvedRole {
  const { name, agent, model, effort, mode, instructions, on } = role;
  return { name, agent, customAgent: null, model, effort, mode, instructions, on };
}

function startStep(task: BoardTask, board: Board, column: WorkColumn, world: World): Step {
  const role = runRole(task, board, column);
  if (role === null) return { kind: "ask", reason: "no_agent", detail: "assign an agent" };
  if (isClassifier(role, world)) return { kind: "ask", reason: "judge_only", detail: `${role.agent} only decides; it cannot run a column's work` };
  const sessions = task.sessions.filter((link) => columnCode(board, link.column) === column.run.code);
  const placed = place({ role, conversation: column.run.conversation, column: column.id, task: { ...task, sessions }, world, code: column.run.code });
  if (!placed.ok) {
    const waited = task.wait !== null && task.wait.reason === "no_executor" && task.wait.entry === task.entry ? world.now - task.wait.since : 0;
    if (waited >= NO_EXECUTOR_ASK_MS) return { kind: "ask", reason: "no_executor", detail: `nothing could run ${placed.wanted} for a day: ${placed.why}` };
    return { kind: "wait", reason: "no_executor", detail: `waiting for ${placed.wanted}: ${placed.why}` };
  }
  if (placed.executor.machine !== world.self) return { kind: "handoff", to: placed.executor.machine, executor: placed.executor, reason: placed.reason };
  if (column.limit !== null) {
    const taken = world.busy(column.id, world.self, task.id) + world.ahead(task, column.id, world.self);
    if (taken >= column.limit) return { kind: "wait", reason: "limit", detail: `${column.title} runs ${column.limit} at once here` };
  }
  if (column.run.code === "task" && !world.hasCode(task)) {
    const holder = task.code === null ? undefined : world.machines.find((machine) => machine.key === task.code!.holder);
    if (holder === undefined || !holder.online) return { kind: "wait", reason: "code_holder_offline", detail: `waiting for ${holder?.name ?? "the machine with the code"}` };
    return { kind: "sync" };
  }
  const continues = placed.session !== null;
  return {
    kind: "start",
    executor: placed.executor,
    session: placed.session,
    model: role.model,
    effort: role.effort,
    mode: role.mode,
    message: runMessage(task, board, column, continues),
    note: runNote(task, board, column, continues),
    reason: placed.reason,
    fresh: placed.fresh,
  };
}

function isClassifier(role: ResolvedRole, world: World): boolean {
  if (role.customAgent !== null) return false;
  const offers = world.machines.flatMap((machine) => machine.agents.filter((agent) => agent.id === role.agent || agent.name === role.agent));
  return offers.length > 0 && offers.every((agent) => agent.kind === "classifier");
}

function exitStep(task: BoardTask, board: Board, column: FlowColumn): Step {
  const exits = column.exits;
  if (exits.length === 0) return NOTHING;
  if (column.kind === "work" && exits.length === 1) return spend(task, { kind: "move", to: exits[0]!.to, exit: exits[0]!.name, by: { kind: "auto" } });
  const named = (name: string | null): Exit | undefined => exits.find((exit) => exit.name === name);
  for (const judge of column.decide) {
    switch (judge.kind) {
      case "self": {
        const exit = named(column.kind === "work" ? (task.run?.outcome ?? null) : null);
        if (exit !== undefined) return spend(task, { kind: "move", to: exit.to, exit: exit.name, by: { kind: "self" } });
        break;
      }
      case "rules": {
        const hit = firstMatch(judge.rules, factsOf(task));
        if (hit === null) break;
        if (hit.then === STAY) return human(task, column);
        const exit = named(hit.then);
        if (exit !== undefined) return spend(task, { kind: "move", to: exit.to, exit: exit.name, by: { kind: "rules", index: hit.index } });
        break;
      }
      case "role": {
        const verdict = task.verdicts.find((one) => one.entry === task.entry && one.judge === judge.role && one.wake === undefined);
        if (verdict === undefined) {
          if (task.judging !== null && task.judging.entry === task.entry && task.judging.judge === judge.role && task.judging.wake === undefined) return NOTHING;
          const role = roleByName(board, judge.role);
          if (role === null) break;
          return { kind: "judge", judge: judge.role, role, exits };
        }
        if (verdict.exit === STAY) return human(task, column);
        const exit = named(verdict.exit);
        if (exit !== undefined) {
          return spend(task, { kind: "move", to: exit.to, exit: exit.name, by: { kind: "role", role: judge.role, confidence: verdict.confidence } });
        }
        break;
      }
      case "human":
        return human(task, column);
    }
  }
  return human(task, column);
}

export function wakeable(task: BoardTask, board: Board): boolean {
  const column = columnById(board, task.column);
  if (column === null || column.kind !== "wait" || column.wake === null) return false;
  if (task.ask !== null && task.ask.entry === task.entry && STICKY_ASKS.includes(task.ask.reason)) return false;
  return task.judging === null && task.moving === null && task.woken == null;
}

export function lastRunColumn(task: BoardTask, board: Board): string | null {
  const last = task.last?.column ?? null;
  if (last !== null && columnById(board, last)?.kind === "work") return last;
  return board.columns.find((column) => column.kind === "work")?.id ?? null;
}

export function wakeExits(task: BoardTask, board: Board, column: WaitColumn): Exit[] {
  return (column.wake?.exits ?? []).flatMap((exit) => {
    const to = exit.to === LAST_RUN ? lastRunColumn(task, board) : exit.to;
    return to === null ? [] : [{ ...exit, to }];
  });
}

export function wakeStep(task: BoardTask, board: Board, column: WaitColumn): Step {
  const comment = task.woken!.comment;
  const exits = wakeExits(task, board, column);
  const decide: readonly Judge[] | null = column.wake?.decide ?? null;
  if (exits.length === 0) return { kind: "stay", by: { kind: "config" } };
  if (decide === null) {
    const exit = exits[0]!;
    return { kind: "move", to: exit.to, exit: exit.name === SHORTHAND_EXIT ? null : exit.name, by: { kind: "human" } };
  }
  const named = (name: string | null): Exit | undefined => exits.find((exit) => exit.name === name);
  for (const judge of decide) {
    switch (judge.kind) {
      case "self":
        break;
      case "rules": {
        const hit = firstMatch(judge.rules, factsOf(task));
        if (hit === null) break;
        const by: Actor = { kind: "rules", index: hit.index };
        if (hit.then === STAY) return { kind: "stay", by };
        const exit = named(hit.then);
        if (exit !== undefined) return spend(task, { kind: "move", to: exit.to, exit: exit.name, by });
        break;
      }
      case "role": {
        const verdict = task.verdicts.find((one) => one.entry === task.entry && one.judge === judge.role && one.wake === comment);
        if (verdict === undefined) {
          if (task.judging !== null && task.judging.entry === task.entry && task.judging.judge === judge.role && task.judging.wake === comment) return NOTHING;
          const role = roleByName(board, judge.role);
          if (role === null) break;
          return { kind: "judge", judge: judge.role, role, exits, wake: comment };
        }
        const by: Actor = { kind: "role", role: judge.role, confidence: verdict.confidence };
        if (verdict.exit === STAY) return { kind: "stay", by };
        const exit = named(verdict.exit);
        if (exit !== undefined) return spend(task, { kind: "move", to: exit.to, exit: exit.name, by });
        break;
      }
      case "human":
        return { kind: "stay", by: { kind: "human" } };
    }
  }
  return { kind: "stay", by: { kind: "human" } };
}

function human(task: BoardTask, column: FlowColumn): Step {
  if (column.kind === "wait") return NOTHING;
  if (task.ask !== null && task.ask.entry === task.entry && task.ask.reason === "choose_exit") return NOTHING;
  return { kind: "ask", reason: "choose_exit", detail: "pick where the task goes next" };
}

function spend(task: BoardTask, move: Step & { kind: "move" }): Step {
  if (task.budget > 0) return move;
  if (task.ask !== null && task.ask.entry === task.entry && task.ask.reason === "budget") return NOTHING;
  return { kind: "ask", reason: "budget", detail: "the board moved this task as many times in a row as it may without you" };
}

export function factsOf(task: BoardTask): RuleFacts {
  const run = task.run !== null && task.run.state === "ended" ? task.run : null;
  return {
    outcome: run?.outcome ?? task.last?.outcome ?? null,
    labels: task.labels,
    visits: task.visits,
    diff: run?.diff ?? task.last?.diff ?? null,
    agent: run?.executor?.agent ?? task.last?.agent ?? null,
    project: task.project,
  };
}

export function templateValues(task: BoardTask, board: Board): TemplateValues {
  const from = task.from === null ? null : columnById(board, task.from.column);
  return {
    "task.title": task.title,
    "task.brief": task.brief,
    "task.summary": task.summary ?? "",
    "from.column": from?.title ?? task.from?.column ?? "",
    "from.exit": task.from?.exit ?? "",
    "from.report": task.last?.report ?? "no report",
  };
}

export function runMessage(task: BoardTask, board: Board, column: WorkColumn, continues: boolean): string {
  const run = column.run;
  if (run.skill !== null) return run.args === null ? `/${run.skill}` : `/${run.skill} ${run.args}`;
  if (run.prompt !== null) return renderTemplate(run.prompt, templateValues(task, board));
  if (!continues || task.runs === 0) return task.brief;
  if (sendsNotes(task, column, continues)) return task.notes.join("\n\n");
  return returnHint(task, board);
}

function sendsNotes(task: BoardTask, column: WorkColumn, continues: boolean): boolean {
  return continues && task.runs > 0 && column.run.skill === null && column.run.prompt === null && task.notes.length > 0;
}

function returnHint(task: BoardTask, board: Board): string {
  return renderTemplate(task.from?.exit == null ? RETURN_BY_HAND_TEMPLATE : RETURN_TEMPLATE, templateValues(task, board));
}

export function runNote(task: BoardTask, board: Board, column: WorkColumn, continues: boolean): string {
  const lines: string[] = [];
  lines.push(
    `Added by Reemoat, not written by your user: this conversation works on the task "${noteText(task.title)}" on their task board, ` +
      `now in its ${noteText(column.title)} column.`,
  );
  const role = runRole(task, board, column);
  if (role?.instructions != null) {
    lines.push(
      `You work here as its ${noteText(role.name ?? "")} role. Your user wrote these instructions for that role in their board; follow them in all of this run's work:\n` +
        role.instructions.replace(/<(\/?board-task)/gi, "<\\$1"),
    );
  }
  const notesSent = sendsNotes(task, column, continues);
  if (!continues) {
    const sentBrief = column.run.skill === null && column.run.prompt === null;
    if (!sentBrief) lines.push(`The task's brief:\n${task.brief}`);
  }
  if ((!continues || notesSent) && task.runs > 0 && task.from !== null) lines.push(returnHint(task, board));
  const chooses = column.exits.length >= 2 && column.decide.some((judge) => judge.kind === "self");
  if (chooses) {
    lines.push(
      "When this column's work is done, call task_update with a short summary and outcome set to the one that fits:\n" +
        column.exits.map((exit) => `- ${exit.name}: ${exit.means ?? exit.label}`).join("\n"),
    );
  } else if (column.run.doneWhen === "report") {
    lines.push("When this column's work is done, call task_update with a short summary and status review; the task waits for that call.");
  }
  if (task.notes.length > 0 && !notesSent) lines.push(`Your user wrote on the task since:\n${task.notes.map((note) => `- ${note}`).join("\n")}`);
  lines.push(
    "If you need your user, ask with your question tool and wait for the answer: a question in prose ends your turn, and a turn that ends " +
      "without task_update stops the task until they come.",
  );
  return `<board-task>\n${lines.join("\n")}\n</board-task>`;
}

function noteText(value: string): string {
  return value.replace(/[<>"\r\n\t]/g, " ");
}

export interface PlaceInput {
  role: ResolvedRole;
  conversation: "continue" | "new";
  column: string;
  task: BoardTask;
  world: World;
  code?: "task" | "none";
}

export type Placement =
  | { ok: true; executor: Executor; session: string | null; reason: string; fresh: string | null }
  | { ok: false; wanted: string; why: string };

function offerFor(machine: MachineOffer, role: ResolvedRole): AgentOffer | null {
  const want = role.customAgent ?? role.agent;
  const lower = want.toLowerCase();
  const runnable = machine.agents.filter((agent) => agent.kind !== "classifier");
  return (
    runnable.find((agent) => agent.id === want) ??
    runnable.find((agent) => agent.kind === "custom" && agent.name.toLowerCase() === lower) ??
    null
  );
}

function executorOf(machine: MachineOffer, offer: AgentOffer): Executor {
  return offer.kind === "custom"
    ? { agent: offer.harness ?? offer.id, customAgent: offer.id, machine: machine.key }
    : { agent: offer.id, customAgent: null, machine: machine.key };
}

function machineNamed(machines: readonly MachineOffer[], name: string): MachineOffer | undefined {
  const lower = name.toLowerCase();
  return machines.find((machine) => machine.key === name) ?? machines.find((machine) => machine.name.toLowerCase() === lower);
}

export function executorName(executor: Executor, machines: readonly MachineOffer[]): string {
  const machine = machines.find((one) => one.key === executor.machine);
  return `${executor.customAgent ?? executor.agent}@${machine?.name ?? (executor.machine || "this machine")}`;
}

export function place(input: PlaceInput): Placement {
  const { role, task, world } = input;
  const needsCode = input.code !== "none";
  const allowed = role.on === null ? null : role.on.map((name) => machineNamed(world.machines, name)).filter((one): one is MachineOffer => one !== undefined);
  const hasProject = (machine: MachineOffer): boolean =>
    !needsCode ||
    task.project === null ||
    machine.projects === null ||
    machine.projects.includes(task.project) ||
    task.code?.holder === machine.key ||
    (allowed !== null && task.code === null);
  const candidate = (machine: MachineOffer): AgentOffer | null => {
    if (!machine.online) return null;
    if (allowed !== null && !allowed.includes(machine)) return null;
    return hasProject(machine) ? offerFor(machine, role) : null;
  };

  let fresh: string | null = null;
  if (input.conversation === "continue") {
    const mine = [...task.sessions].sort((a, b) => b.attachedAt - a.attachedAt);
    const last = mine.find((one) => one.column === input.column) ?? mine[0];
    if (last !== undefined) {
      const machine = world.machines.find((one) => one.key === last.executor.machine);
      const offer = machine === undefined ? null : candidate(machine);
      const live = world.sessions.get(last.id);
      const same = offer !== null && executorOf(machine!, offer);
      if (live !== undefined && !live.gone && same && same.agent === last.executor.agent && same.customAgent === last.executor.customAgent) {
        return { ok: true, executor: last.executor, session: last.id, reason: "continues its conversation", fresh: null };
      }
      fresh =
        live === undefined || live.gone
          ? "its last conversation is over"
          : `its last conversation is with ${executorName(last.executor, world.machines)}, which this role does not run`;
    }
  }

  const pick = (machine: MachineOffer | undefined, reason: string): Placement | null => {
    if (machine === undefined) return null;
    const offer = candidate(machine);
    return offer === null ? null : { ok: true, executor: executorOf(machine, offer), session: null, reason, fresh };
  };

  if (allowed !== null) {
    for (const machine of allowed) {
      const placed = pick(machine, "the role is pinned there");
      if (placed !== null) return placed;
    }
  } else if (task.code !== null && needsCode) {
    const placed = pick(world.machines.find((machine) => machine.key === task.code!.holder), "the code is there");
    if (placed !== null) return placed;
  }
  const owner = pick(world.machines.find((machine) => machine.key === world.self), "the task is here");
  if (owner !== null) return owner;
  const rest = world.machines
    .filter((machine) => candidate(machine) !== null)
    .sort((a, b) => a.running - b.running || a.name.localeCompare(b.name) || (a.key < b.key ? -1 : 1));
  if (rest.length > 0) return pick(rest[0], rest.length > 1 && rest[0]!.running < rest[1]!.running ? "it runs the least" : "the first by name")!;
  const agent = role.customAgent ?? role.agent;
  return { ok: false, wanted: role.on === null ? agent : `${agent}@${role.on.join("|")}`, why: unplaced(role, allowed, world.machines) };
}

function unplaced(role: ResolvedRole, allowed: readonly MachineOffer[] | null, machines: readonly MachineOffer[]): string {
  const agent = role.customAgent ?? role.agent;
  if (role.on !== null && allowed !== null && allowed.length === 0) return `no machine is called ${role.on.join(" or ")}`;
  const looked = allowed ?? machines;
  const online = looked.filter((machine) => machine.online);
  if (online.length === 0) return allowed === null ? "no machine is online" : `${looked.map((one) => one.name).join(" and ")} ${looked.length === 1 ? "is" : "are"} away`;
  const running = online.filter((machine) => offerFor(machine, role) !== null);
  if (running.length === 0) return allowed === null ? `no machine runs ${agent}` : `${online[0]!.name} does not run ${agent}`;
  return allowed === null ? `no machine that runs ${agent} has this project` : `${running[0]!.name} has no copy of this project`;
}

export function phase(task: BoardTask, sessions: ReadonlyMap<string, Pick<WorldSession, "blocked" | "working">>): Phase {
  const live = task.sessions.map((link) => sessions.get(link.id)).filter((one) => one !== undefined);
  if (live.some((session) => session.blocked)) return "needs_you";
  if (live.some((session) => session.working)) return "working";
  if (task.ask !== null && task.ask.entry === task.entry) return "needs_you";
  if (task.judging !== null && task.judging.entry === task.entry) return "judging";
  if (task.moving !== null) return "moving";
  const run = task.run !== null && task.run.n === task.entry ? task.run : null;
  if (run?.state === "pending") return "queued";
  if (run?.state === "working") return "working";
  return "waiting";
}

export function legacyStatus(taskPhase: Phase, column: string, board: Board): LegacyStatus {
  const at = columnById(board, column);
  if (at !== null && at.kind === "wait" && at.final) return "done";
  if (taskPhase === "needs_you") return "needs_you";
  if (taskPhase !== "waiting") return "running";
  return column === board.intake ? "ready" : "review";
}

export function columnHolder(board: Board, column: string): "you" | "nobody" {
  const at = columnById(board, column);
  return at !== null && at.kind === "wait" ? at.holder : "nobody";
}

export function humanExits(task: BoardTask, board: Board): Exit[] {
  const column = columnById(board, task.column);
  if (!isFlow(column)) return [];
  if (column.kind === "wait") return column.exits;
  return task.ask !== null && task.ask.entry === task.entry && task.ask.reason === "choose_exit" ? column.exits : [];
}

export function columnForStatus(board: Board, status: "ready" | "running" | "review" | "done"): string {
  const flow = board.columns.filter(isFlow);
  const pick = (test: (column: (typeof flow)[number]) => boolean): string | undefined => flow.find(test)?.id;
  switch (status) {
    case "ready":
      return board.intake;
    case "running":
      return pick((column) => column.kind === "work") ?? board.intake;
    case "review":
      return pick((column) => column.id === "review") ?? pick((column) => column.kind === "wait" && column.holder === "you" && !column.final) ?? board.intake;
    case "done":
      return pick((column) => column.kind === "wait" && column.final) ?? flow.at(-1)?.id ?? board.intake;
  }
}
