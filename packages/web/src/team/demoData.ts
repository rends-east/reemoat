import { localDay } from "./ties";
import { asked, item } from "./questions/demo";
import { seedRuns } from "./task/demoRuns";
import { seedTrouble, TROUBLE } from "./demoTrouble";
import type { Agent, Comment, HistoryEvent, Label, LabelColor, Machine, Priority, Project, ProjectFolder, PropertyValues, Run, RunEvent, Task, TaskStatus, TeamProperty } from "./types";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const T0 = Date.now();
export const ME = "Rin";
const ME_NAME = ME;

export const MACHINES: Machine[] = [
  { id: "m_studio", name: "studio", online: true, mine: true, ownerName: ME_NAME, takesSettings: true, offlineSince: null, usable: true, access: { mode: "people", userIds: ["u_mira", "u_tom"] }, harnesses: [{ id: "claude", name: "Claude (claude-agent-acp)" }, { id: "codex", name: "Codex (codex-acp)" }, { id: "qwen", name: "Qwen Code" }] },
  { id: "m_attic", name: "attic-box", online: false, mine: true, ownerName: ME_NAME, takesSettings: true, offlineSince: T0 - 9 * DAY, usable: true, access: { mode: "private", userIds: [] }, harnesses: [{ id: "kimi", name: "Kimi Code CLI" }] },
  { id: "m_mira", name: "mira-laptop", online: true, mine: false, usable: true, ownerName: "Mira", takesSettings: true, offlineSince: null, harnesses: [{ id: "claude", name: "Claude (claude-agent-acp)" }] },
];

const mine = { waitLimit: false, may: { start: true, edit: true, access: true, secrets: true, words: true }, owner: { id: ME, name: ME }, access: { mode: "public_to" as const, targets: [{ type: "workspace" as const }] }, toolDetails: "everyone" as const };

export const AGENTS: Agent[] = [
  {
    id: "g_builder", name: "Builder", machineId: "m_studio", harness: "claude", cwd: "/srv/reemoat", instructions: "Small commits, run the checks.", online: true, busy: true, mode: "worktree", maxRuns: 6,
    ...mine, description: "Writes the changes and runs the checks.", avatar: { emoji: "🛠️" }, model: null, effort: "high", envKeys: 2, load: "working", ready: { state: "ok", reason: null },
    starters: [{ label: "What is open?", text: "What is open and what waits on me?" }],
  },
  {
    id: "g_reviewer", name: "Reviewer", machineId: "m_studio", harness: "codex", cwd: "/srv/reemoat", instructions: "Read the diff and say what breaks.", online: true, busy: false,
    ...mine, description: "Reads diffs.", envKeys: 0, load: "idle", ready: { state: "ok", reason: null },
  },
  {
    id: "g_scout", name: "Scout", machineId: "m_attic", harness: "kimi", cwd: "/home/rin/notes", instructions: "Investigate and report. Change nothing.", online: false, busy: false,
    ...mine, access: { mode: "private" }, envKeys: 0, load: "queued", offlineSince: T0 - 9 * DAY, ready: { state: "wait", reason: "runtime_offline" },
  },
  {
    id: "g_courier", name: "Courier", machineId: "m_mira", harness: "claude", cwd: null, ownFolder: true, instructions: "Draft the replies.", online: true, busy: false, mode: "in_place", maxRuns: 2,
    description: "Mira's mail helper.", may: { start: false, edit: true, access: false, secrets: false, words: false }, owner: { id: "u_mira", name: "Mira" }, access: { mode: "private" }, toolDetails: "restricted",
    envKeys: 1, load: "idle", ready: { state: "ok", reason: null },
  },
];

interface Seed {
  n: number;
  title: string;
  status: TaskStatus;
  agent?: string;
  priority?: Priority;
  project?: string;
  labels?: string[];
  due?: number;
  parent?: number;
  stage?: number;
  waits?: number[];
  person?: string;
  duplicate?: number;
  description?: string;
  age?: number;
}

const SEEDS: Seed[] = [
  { n: 1, title: "Keep the composer above the keyboard on Android", status: "done", agent: "g_builder", priority: "high", project: "Web app", labels: ["mobile"], age: 9 },
  { n: 2, title: "Show which machine a task runs on", status: "done", agent: "g_reviewer", project: "Web app", age: 7 },
  {
    n: 3,
    title: "Resume an interrupted turn after the daemon restarts",
    status: "in_progress",
    agent: "g_builder",
    priority: "urgent",
    project: "Daemon",
    labels: ["reliability", "sessions"],
    due: 2,
    age: 3,
    description:
      "A turn cut off by a restart should carry on where it stopped instead of waiting for somebody to notice.\n\n- Persist the last acknowledged event\n- Replay from it on boot\n- Say so in the transcript",
  },
  { n: 4, title: "Persist the last acknowledged event per session", status: "done", agent: "g_builder", parent: 3, stage: 1, age: 3 },
  { n: 5, title: "Replay from the stored point on boot", status: "in_progress", agent: "g_builder", parent: 3, stage: 2, age: 2 },
  { n: 6, title: "Draw the restart divider in the transcript", status: "todo", parent: 3, stage: 3, age: 2 },
  { n: 7, title: "Rate-limit the sign-in route per address", status: "in_review", agent: "g_reviewer", priority: "high", project: "Control plane", labels: ["security"], due: 1, age: 4 },
  { n: 8, title: "Export a transcript as a single HTML file", status: "todo", agent: "g_builder", priority: "medium", project: "Web app", due: 6, age: 5 },
  { n: 9, title: "Find why the relay drops idle channels after an hour", status: "blocked", agent: "g_scout", priority: "high", project: "Relay", labels: ["network"], age: 6 },
  { n: 10, title: "Dark palette pass over the settings screens", status: "in_review", agent: "g_builder", priority: "low", project: "Web app", labels: ["design"], age: 2 },
  { n: 11, title: "Write the install guide for a home server", status: "todo", priority: "low", project: "Docs", person: "u_mira", due: -2, waits: [8], age: 8 },
  { n: 12, title: "Voice input in the composer", status: "someday", project: "Web app", age: 12 },
  { n: 13, title: "Weekly digest of finished tasks by mail", status: "backlog", priority: "low", age: 14 },
  { n: 14, title: "Trim the cold-start bundle of the board", status: "todo", agent: "g_reviewer", priority: "medium", project: "Web app", labels: ["performance"], age: 1 },
  { n: 15, title: "Support a second relay region", status: "cancelled", project: "Relay", age: 20 },
  { n: 16, title: "Run the relay in a second region", status: "cancelled", project: "Relay", duplicate: 15, age: 19 },
  { n: 17, title: "Try the new sign-in screen on an old phone", status: "in_testing", project: "Web app", person: "u_mira", age: 2 },
];

export const blankProject = (id: string, name: string, access: Project["access"] = "workspace", fields: Partial<Project> = {}): Project => ({
  id, name, icon: null, access, mine: access === "private", manager: access === "private" ? ME : null, description: "", status: "planned", priority: "none",
  leadType: null, leadId: null, startOn: null, dueOn: null, archived: false, createdBy: ME, progress: { total: 0, done: 0, cancelled: 0 }, ...fields,
});

const dayFrom = (days: number): string => localDay(T0 + days * DAY);

export const DEMO_FOLDERS: ProjectFolder[] = [
  { id: "pf_product", parentId: null, name: "Product" },
  { id: "pf_services", parentId: "pf_product", name: "Services" },
];

export const DEMO_PROJECTS: Project[] = [
  blankProject("p_web", "Web app", "workspace", {
    folderId: "pf_product", icon: "🌐",
    description: "The browser client: the board, task pages and chat.", status: "in_progress", priority: "high", leadType: "person", leadId: "u_mira", startOn: dayFrom(-30), dueOn: dayFrom(20),
  }),
  blankProject("p_daemon", "Daemon", "private", { folderId: "pf_services", icon: "⚙️", status: "in_progress", priority: "urgent", leadType: "agent", leadId: "g_builder", dueOn: dayFrom(-3) }),
  blankProject("p_cp", "Control plane", "workspace", { folderId: "pf_services", icon: "🛰️", status: "paused", priority: "medium", createdBy: "u_mira" }),
  blankProject("p_relay", "Relay"),
  blankProject("p_docs", "Docs", "workspace", { priority: "low", createdBy: "u_tom" }),
  blankProject("p_site", "Old website", "workspace", { status: "completed", archived: true }),
];

export const taskId = (n: number): string => `t_demo${String(n).padStart(2, "0")}`;

function makeRun(id: string, n: number, agentId: string, status: Run["status"], startedAgo: number, ms: number | null, extra: Partial<Run> = {}): Run {
  const agent = AGENTS.find((one) => one.id === agentId)!;
  const started = T0 - startedAgo;
  return {
    id,
    taskId: taskId(n),
    agentId,
    machineId: agent.machineId,
    status,
    attempt: 1,
    cancelling: false,
    queuedAt: started - 20_000,
    startedAt: status === "queued" ? null : started,
    finishedAt: ms === null ? null : started + ms,
    text: null,
    error: null,
    sessionId: status === "queued" ? null : `s_demo${id.slice(2)}`,
    lastEvent: 0,
    ...extra,
  };
}

export const RUNS: Run[] = [
  makeRun("r_quiet3", 3, "g_reviewer", "succeeded", 20 * HOUR, 13 * 60_000, { cause: "wakeup", usage: { models: [{ model: "claude-opus-5-1", input: 3_100, output: 700, cacheRead: 41_000, cacheWrite: 2_000 }], costUsd: 0.08 } }),
  makeRun("r_said3", 3, "g_reviewer", "succeeded", 2.2 * HOUR, 9 * 60_000, { cause: "comment", text: "One thing to watch: a replayed tool call must not run twice.", usage: { models: [{ model: "claude-opus-5-1", input: 5_200, output: 1_400, cacheRead: 96_000, cacheWrite: 5_000 }], costUsd: 0.21 } }),
  makeRun("r_fail3", 3, "g_builder", "failed", 28 * HOUR, 6 * 60_000, {
    cause: "assign",
    text: "partial",
    error: { code: "agent_exited", message: "The agent's process exited before the turn finished." },
    usage: { models: [{ model: "claude-opus-5-1", input: 6_100, output: 1_900, cacheRead: 74_000, cacheWrite: 12_000 }], costUsd: 0.19 },
  }),
  makeRun("r_live3", 3, "g_builder", "running", 4 * 60_000, null, { cause: "comment", triggerCommentId: "c_1" }),
  makeRun("r_done7", 7, "g_reviewer", "succeeded", 5 * HOUR, 11 * 60_000, {
    usage: { models: [{ model: "", input: 4_200, output: 3_100, cacheRead: 88_000, cacheWrite: 6_400 }], costUsd: null },
    text: "Limit is in place: 10 attempts a minute per address, with a test for the 429.",
    given: { instructions: true, skills: [{ id: "sk_review", revision: 2 }], not: [{ name: "Deploy checklist", why: "not_accepted" }, ...(typeof window !== "undefined" && new URLSearchParams(window.location.search).get("github") === "read" ? [{ name: "GitHub", why: "github_unavailable" }] : [])] },
  }),
  makeRun("r_done4", 4, "g_builder", "succeeded", 2 * DAY, 9 * 60_000, { text: "Stored the last acknowledged sequence beside the session.", repositories: [{ repository: "github.com/lakeside/reemoat", branch: "agent/builder/4", commits: 2, pushed: false, uncommitted: true }, { repository: "github.com/lakeside/site", branch: "agent/builder/4", commits: 1, pushed: true, uncommitted: false }], usage: { models: [{ model: "claude-opus-5-1", input: 18_400, output: 9_600, cacheRead: 412_000, cacheWrite: 31_000 }], costUsd: 0.84 } }),
  makeRun("r_wait5", 5, "g_builder", "waiting_folder", 3 * 60_000, null, { startedAt: null, waiting: { folder: "reemoat", by: "Reviewer" }, sessionId: null }),
  makeRun("r_branch6", 6, "g_reviewer", "succeeded", 2 * HOUR, 14 * 60_000, {
    text: "The divider is drawn where the turn was cut.", try: 2, retryOf: "r_first6", handover: { branch: "agent/reviewer/6", commits: 3, leftovers: null, kept: null },
  }),
  makeRun("r_q14", 14, "g_reviewer", "queued", 90_000, null),
  makeRun("r_q9", 9, "g_scout", "queued", 2 * HOUR, null),
  makeRun("r_done10", 10, "g_builder", "succeeded", 9 * HOUR, 23 * 60_000, { text: "Twelve screens checked in both palettes; two contrast fixes.", usage: { models: [{ model: "claude-opus-5-1", input: 52_000, output: 21_000, cacheRead: 1_340_000, cacheWrite: 96_000 }], costUsd: 2.31 } }),
];

const LABEL_COLOR: LabelColor[] = ["blue", "green", "orange", "purple", "red", "teal", "pink"];

export const demoLabels = (): Label[] =>
  [...new Set(SEEDS.flatMap((seed) => seed.labels ?? []))].sort().map((name, index) => ({ id: `l_${name}`, name, color: LABEL_COLOR[index % LABEL_COLOR.length]! }));

const own = (id: string, name: string, type: TeamProperty["type"], position: number, extra: Partial<TeamProperty> = {}): TeamProperty => ({ id, name, type, options: [], position, archived: false, ...extra });

export const DEMO_PROPERTIES: TeamProperty[] = [
  own("pr_severity", "Severity", "select", 0, { options: [{ id: "o_low", name: "Low", color: "gray" }, { id: "o_medium", name: "Medium", color: "orange" }, { id: "o_high", name: "High", color: "red" }] }),
  own("pr_estimate", "Estimate", "number", 1),
  own("pr_customer", "Customer", "text", 2),
  own("pr_page", "Customer's page", "link", 3),
  own("pr_sprint", "Sprint", "number", 4, { archived: true }),
];

const PROPERTY_VALUES: Record<number, PropertyValues> = {
  1: { pr_severity: "o_low", pr_estimate: 2 },
  3: { pr_severity: "o_high", pr_estimate: 5, pr_customer: "Northwind", pr_page: "https://northwind.example.com/account", pr_sprint: 14 },
  7: { pr_severity: "o_high", pr_estimate: 3 },
  9: { pr_severity: "o_medium", pr_customer: "Acme Freight", pr_page: "https://acme.example.com/" },
  10: { pr_estimate: 1, pr_sprint: 14 },
  14: { pr_severity: "o_medium", pr_estimate: 8 },
};

export function awaitedOn(comments: readonly Comment[]): { awaits: string[]; awaitsBy: Record<string, string> } {
  const by: Record<string, string> = {};
  for (const one of comments) for (const each of one.waiting?.for ?? []) if (each.answeredAt === null) by[each.personId] = one.author.id;
  return { awaits: Object.keys(by), awaitsBy: by };
}

export function tasks(): Task[] {
  return SEEDS.map((seed) => {
    const id = taskId(seed.n);
    const own = RUNS.filter((run) => run.taskId === id);
    const at = T0 - (seed.age ?? 1) * DAY;
    return {
      id,
      number: seed.n,
      title: seed.title,
      description: seed.description ?? "",
      status: seed.status,
      agentId: seed.agent ?? null,
      createdBy: ME,
      projectId: DEMO_PROJECTS.find((one) => one.name === seed.project)?.id ?? null,
      key: `RMT-${seed.n}`,
      createdAt: at,
      updatedAt: T0 - seed.n * 17 * 60_000,
      run: own[own.length - 1] ?? null,
      priority: seed.priority ?? "none",
      personId: seed.person ?? null,
      parentId: seed.parent === undefined ? null : taskId(seed.parent),
      stage: seed.stage ?? null,
      blockedBy: (seed.waits ?? []).map(taskId),
      hiddenBlockers: 0,
      waiting: false,
      ...awaitedOn(COMMENTS.filter((one) => one.taskId === id)),
      labelIds: (seed.labels ?? []).map((name) => `l_${name}`),
      properties: { ...PROPERTY_VALUES[seed.n] },
      startOn: null,
      dueOn: seed.due === undefined ? null : localDay(T0 + seed.due * DAY),
      position: seed.n,
      duplicateOf: seed.duplicate === undefined ? null : taskId(seed.duplicate),
      children: { total: 0, closed: 0 },
      textRevision: 1,
      reactions: seed.n === 3 ? [{ emoji: "👀", by: [{ type: "person", id: "u_mira" }, { type: "agent", id: "g_reviewer" }] }, { emoji: "🚀", by: [{ type: "person", id: ME }] }] : [],
      fromCommentId: seed.n === 4 ? "c_3" : null,
    };
  });
}

const text = (words: string, messageId: string): { kind: string; data: unknown } => ({ kind: "text", data: { role: "agent", thought: false, text: words, messageId } });
const call = (toolCallId: string, kind: string, title: string): { kind: string; data: unknown } => {
  const about = title.split(" ").slice(1).join(" ");
  const file = kind === "read" || kind === "edit";
  const rawInput = kind === "execute" ? { command: about } : kind === "search" ? { pattern: "resume(" } : null;
  return {
    kind: "tool_call",
    data: { toolCallId, kind, title, status: "completed", locations: file ? [{ path: about, line: null }] : [], rawInput, parentToolCallId: null, subagent: false },
  };
};

export const LIVE_SCRIPT: { kind: string; data: unknown }[] = [
  text("Looking at how the **session store** writes its last event.", "a"),
  call("c1", "read", "Read src/session/store.ts"),
  call("c2", "search", "Search for resume( across src"),
  call("c3", "edit", "Edit src/session/registry.ts"),
  text("The boot path skips sessions that were mid-turn. ", "b"),
  text("Fixing that next.", "b"),
  call("c4", "execute", "Run pnpm daemoncheck"),
  call("c5", "edit", "Edit src/session/resume.ts"),
  call("c6", "execute", "Run pnpm typecheck"),
];

export function seedEvents(): Map<string, RunEvent[]> {
  const make = (run: string, steps: { kind: string; data: unknown }[]): [string, RunEvent[]] => {
    const start = RUNS.find((one) => one.id === run)!.startedAt ?? T0;
    return [run, steps.map((step, index) => ({ seq: index + 1, at: start + index * 40_000, ...step }))];
  };
  const answered = (run: string): { kind: string; data: unknown } => text(RUNS.find((one) => one.id === run)!.text ?? "", "z");
  const ended = { kind: "turn_end", data: { stopReason: "end_turn", usage: null } };
  return new Map([
    make("r_quiet3", [call("q1", "read", "Read src/session/resume.ts"), call("q2", "search", "Search for replay( across src"), call("q3", "execute", "Run pnpm typecheck"), ended]),
    make("r_said3", [call("s1", "read", "Read src/session/registry.ts"), answered("r_said3"), ended]),
    make("r_live3", LIVE_SCRIPT.slice(0, 3)),
    make("r_fail3", [call("f1", "read", "Read src/session/resume.ts"), answered("r_fail3")]),
    make("r_done7", [
      call("d1", "read", "Read packages/control-plane/src/routes.ts"),
      call("d2", "edit", "Edit packages/control-plane/src/ratelimit.ts"),
      call("d3", "execute", "Run pnpm authcheck"),
      answered("r_done7"),
      ended,
    ]),
    make("r_done4", [call("e1", "edit", "Edit src/store/sqlite.ts"), answered("r_done4"), ended]),
    make("r_done10", [call("g1", "edit", "Edit packages/web/src/index.css"), answered("r_done10"), ended]),
  ]);
}

const said = (id: string, author: Comment["author"], ago: number, words: string, extra: Partial<Comment> = {}): Comment => ({
  id, taskId: taskId(3), parentId: null, author, kind: "comment", text: words, mentions: [], runId: null, revision: 1, createdAt: T0 - ago, editedAt: null, resolved: null, deleted: false, system: null, ...extra,
});
const rin = { type: "person", id: ME } as const;
const mira = { type: "person", id: "u_mira" } as const;
const builder = { type: "agent", id: "g_builder" } as const;
const reviewer = { type: "agent", id: "g_reviewer" } as const;

export const COMMENTS: Comment[] = [
  said("c_1", rin, 27 * HOUR, "[@Builder](mention://agent/g_builder) the first try died halfway. Start over, and keep the replay separate from the boot sweep."),
  said("c_1s", mira, 26.5 * HOUR, "[@Release notes](mention://skill/sk_release) says how to word it once it is in."),
  said("c_2", builder, 26 * HOUR, "Agreed. I will store the acknowledged sequence first (RMT-4), then replay from it.", { parentId: "c_1", runId: "r_fail3" }),
  said("c_3", mira, 25 * HOUR, "Please also cover a restart while a permission is pending.", {
    parentId: "c_1", editedAt: T0 - 24 * HOUR, subtaskIds: [taskId(4)], reactions: [{ emoji: "👍", by: [{ type: "person", id: ME }, { type: "agent", id: "g_builder" }] }],
  }),
  said("c_s", { type: "system", id: "system" }, 24 * HOUR, "", { parentId: "c_1", kind: "system", system: { code: "run_failed", runId: "r_fail3", detail: { code: "agent_exited", message: "the agent's process exited" } } }),
  said("c_4", reviewer, 2 * HOUR, "One thing to watch: a replayed tool call must not run twice.", { kind: "progress_update", runId: "r_said3" }),
  said("c_l1", rin, 100 * 60_000, "Before Friday, see [what the web app still owes](#/w/lakeside/work/projects/p_web) and [Web app](mention://project/p_web) itself."),
  said("c_l2", builder, 90 * 60_000, "The steps are written down in [How we release](mention://doc/doc_demo2).", { parentId: "c_l1" }),
  said("c_q", builder, 70 * 60_000, "Four things about the restarted turn", {
    question: asked("g_builder", [
      item("shape", "Which way should a restarted turn be shown?", [
        ["A divider in the transcript", "A line between the two turns, with the time of the restart. It takes one more event kind.", true],
        ["A badge on the turn", "Smaller, and easy to miss in a long conversation."],
        "Nothing",
      ], { description: "The replay starts from the last acknowledged sequence, so the reader sees some lines twice unless the page says why." }),
      item("checks", "Which checks should run before I hand it over?", [["daemoncheck", "Restart and replay, in one process.", true], ["typecheck", null, true], ["webcheck", "Only if the page changes."]], { type: "multiple" }),
      item("long", "And what should the transcript say when the agent’s process exited before it could acknowledge anything at all, so that there is no stored sequence to replay from?", [
        "Start the turn again from its beginning and mark every line of the first try as superseded, keeping them folded under one heading",
        "Say that the first try was lost",
      ], { allowOther: false }),
      item("who", "Who reads it before it is merged?", [["Reviewer", "It asked about the replay.", true], "Mira"]),
    ], "I have the replay working. Before I write the page's side of it, I need your choice on **four things**; the rest does not depend on them."),
  }),
  said("c_qa", builder, 3 * HOUR, "Which checks should run first?", {
    question: {
      ...asked("g_builder", [item("q1", "Which checks should run first?", ["daemoncheck", "typecheck", "webcheck"], { type: "multiple" }), item("q2", "Should I rebase on main first?", ["Yes", "No"])]),
      state: "answered",
      answer: { by: ME, at: T0 - 2.9 * HOUR, answers: [{ questionId: "q1", optionIds: ["o1", "o2"], other: "and docscheck, since a comment moved" }], note: null },
    },
  }),
  said("c_qd", reviewer, 4 * HOUR, "Should the old flag stay?", {
    question: { ...asked("g_reviewer", [item("q1", "Should the old flag stay for one more release?", ["Keep it", "Remove it now"])]), state: "dismissed", dismissed: { by: ME, at: T0 - 3.5 * HOUR } },
  }),
  said("c_qc", builder, 2.5 * HOUR, "Should the replay skip finished turns?", {
    question: { ...asked("g_builder", [item("q1", "Should the replay skip finished turns?", ["Skip them", "Replay all"])]), state: "closed", closed: { by: "g_builder", at: T0 - 2 * HOUR } },
  }),
  said("c_qr", builder, 100 * 60_000, "Where should the restart time be kept?", {
    question: { ...asked("g_builder", [item("q1", "Where should the restart time be kept?", ["On the turn", "In the log"])]), state: "closed", closed: { by: "g_builder", at: T0 - 80 * 60_000, replacedBy: "c_q" } },
  }),
  said("c_q1", reviewer, 75 * 60_000, "May I squash the two commits?", {
    question: asked("g_reviewer", [item("q1", "May I squash the two commits before the review?", [["Squash them", "One commit for the whole change.", true], "Keep both"])]),
  }),
  said("c_5", mira, 8 * HOUR, "Should the divider say why it restarted?", { resolved: { at: T0 - 7 * HOUR, by: rin } }),
  said("c_6", rin, 7 * HOUR, "Yes, one short line.", { parentId: "c_5" }),
  said("c_7", mira, 90 * 60_000, "", { deleted: true }),
  said("c_8", rin, 80 * 60_000, "Noted, I kept the question in the description.", { parentId: "c_7" }),
  said("c_w1", mira, 12 * 60_000, "Which settings screens still look wrong to you in the dark palette?", { taskId: taskId(10), waiting: { for: [{ personId: ME, answeredAt: null }], agentIds: ["g_builder"] } }),
  said("c_w2", rin, 45 * 60_000, "Which pages do you open first in the morning?", { taskId: taskId(14), waiting: { for: [{ personId: "u_mira", answeredAt: T0 - 30 * 60_000 }, { personId: "u_tom", answeredAt: null }], agentIds: ["g_reviewer"] } }),
  said("c_w3", mira, 30 * 60_000, "The board, then the inbox.", { taskId: taskId(14), parentId: "c_w2" }),
];

export const HISTORY: (HistoryEvent & { taskId: string })[] = [
  { type: "event", id: "h_1", taskId: taskId(3), at: T0 - 3 * DAY, kind: "created", actor: rin, data: {} },
  { type: "event", id: "h_p1", taskId: taskId(3), at: T0 - 2.9 * DAY, kind: "priority", actor: rin, data: { from: "none", to: "medium" } },
  { type: "event", id: "h_p2", taskId: taskId(3), at: T0 - 2.8 * DAY, kind: "priority", actor: rin, data: { from: "medium", to: "high" } },
  { type: "event", id: "h_l1", taskId: taskId(3), at: T0 - 2.4 * DAY, kind: "labels", actor: mira, data: { from: [], to: ["l_reliability"] } },
  { type: "event", id: "h_l2", taskId: taskId(3), at: T0 - 2.4 * DAY + 60_000, kind: "labels", actor: mira, data: { from: ["l_reliability"], to: ["l_reliability", "l_sessions"] } },
  { type: "event", id: "h_o1", taskId: taskId(3), at: T0 - 2.2 * DAY, kind: "property", actor: rin, data: { propertyId: "pr_severity", name: "Severity", type: "select", from: null, to: "High" } },
  { type: "event", id: "h_b", taskId: taskId(3), at: T0 - 2 * DAY, kind: "status", actor: rin, data: { from: "backlog", to: "todo" } },
  { type: "event", id: "h_2", taskId: taskId(3), at: T0 - 29 * HOUR, kind: "agent", actor: rin, data: { from: null, to: "g_builder" } },
  { type: "event", id: "h_q1", taskId: taskId(3), at: T0 - 22 * HOUR, kind: "description", actor: mira, data: {} },
  { type: "event", id: "h_q2", taskId: taskId(3), at: T0 - 21 * HOUR, kind: "dates", actor: rin, data: { from: { startOn: null, dueOn: null }, to: { startOn: null, dueOn: localDay(T0 + 2 * DAY) } } },
  { type: "event", id: "h_r1", taskId: taskId(3), at: T0 - 6 * HOUR, kind: "title", actor: mira, data: { from: "Resume sessions after a restart", to: "Resume an interrupted turn after the daemon restarts" } },
  { type: "event", id: "h_r2", taskId: taskId(3), at: T0 - 5.8 * HOUR, kind: "priority", actor: rin, data: { from: "high", to: "medium" } },
  { type: "event", id: "h_r3", taskId: taskId(3), at: T0 - 5.7 * HOUR, kind: "priority", actor: rin, data: { from: "medium", to: "urgent" } },
  { type: "event", id: "h_3", taskId: taskId(3), at: T0 - 5 * 60_000, kind: "status", actor: rin, data: { from: "todo", to: "in_progress" } },
  { type: "event", id: "h_4", taskId: taskId(16), at: T0 - 19 * DAY, kind: "created", actor: rin, data: {} },
  { type: "event", id: "h_5", taskId: taskId(16), at: T0 - 18 * DAY, kind: "duplicate", actor: rin, data: { to: taskId(15) } },
];

if (TROUBLE) seedTrouble({ agents: AGENTS, machines: MACHINES, runs: RUNS, comments: COMMENTS, history: HISTORY, at: T0, taskId });
seedRuns(RUNS, HISTORY);
