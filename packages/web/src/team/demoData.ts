import { localDay } from "./ties";
import type { Agent, Chat, Comment, HistoryEvent, Label, LabelColor, Machine, Notice, Priority, Project, Run, RunEvent, Task, TaskStatus } from "./types";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const T0 = Date.now();
export const ME = "Rin";

export const MACHINES: Machine[] = [
  { id: "m_studio", name: "studio", online: true, mine: true, harnesses: [{ id: "claude", name: "Claude Code" }, { id: "codex", name: "Codex" }] },
  { id: "m_attic", name: "attic-box", online: false, mine: true, harnesses: [{ id: "kimi", name: "Kimi" }] },
];

export const AGENTS: Agent[] = [
  { id: "g_builder", name: "Builder", machineId: "m_studio", harness: "claude", cwd: "/srv/reemoat", instructions: "Small commits, run the checks.", online: true, busy: true, mode: "worktree", maxRuns: 6 },
  { id: "g_reviewer", name: "Reviewer", machineId: "m_studio", harness: "codex", cwd: "/srv/reemoat", instructions: "Read the diff and say what breaks.", online: true, busy: false },
  { id: "g_scout", name: "Scout", machineId: "m_attic", harness: "kimi", cwd: "/home/rin/notes", instructions: "Investigate and report. Change nothing.", online: false, busy: false },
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
  { n: 12, title: "Voice input in the composer", status: "backlog", project: "Web app", age: 12 },
  { n: 13, title: "Weekly digest of finished tasks by mail", status: "backlog", priority: "low", age: 14 },
  { n: 14, title: "Trim the cold-start bundle of the board", status: "todo", agent: "g_reviewer", priority: "medium", project: "Web app", labels: ["performance"], age: 1 },
  { n: 15, title: "Support a second relay region", status: "cancelled", project: "Relay", age: 20 },
];

const project = (id: string, name: string, access: Project["access"] = "workspace"): Project => ({ id, name, access, mine: access === "private", manager: access === "private" ? ME : null });

export const DEMO_PROJECTS: Project[] = [
  project("p_web", "Web app"),
  project("p_daemon", "Daemon", "private"),
  project("p_cp", "Control plane"),
  project("p_relay", "Relay"),
  project("p_docs", "Docs"),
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
  makeRun("r_fail3", 3, "g_builder", "failed", 28 * HOUR, 6 * 60_000, {
    text: "partial",
    error: { code: "agent_exited", message: "The agent's process exited before the turn finished." },
  }),
  makeRun("r_live3", 3, "g_builder", "running", 4 * 60_000, null),
  makeRun("r_done7", 7, "g_reviewer", "succeeded", 5 * HOUR, 11 * 60_000, { text: "Limit is in place: 10 attempts a minute per address, with a test for the 429." }),
  makeRun("r_done4", 4, "g_builder", "succeeded", 2 * DAY, 9 * 60_000, { text: "Stored the last acknowledged sequence beside the session." }),
  makeRun("r_wait5", 5, "g_builder", "waiting_folder", 3 * 60_000, null, { startedAt: null, waiting: { folder: "reemoat", by: "Reviewer" }, sessionId: null }),
  makeRun("r_branch6", 6, "g_reviewer", "succeeded", 2 * HOUR, 14 * 60_000, {
    text: "The divider is drawn where the turn was cut.", try: 2, retryOf: "r_first6", handover: { branch: "agent/reviewer/6", commits: 3, leftovers: null, kept: null },
  }),
  makeRun("r_q14", 14, "g_reviewer", "queued", 90_000, null),
  makeRun("r_q9", 9, "g_scout", "queued", 2 * HOUR, null),
  makeRun("r_done10", 10, "g_builder", "succeeded", 9 * HOUR, 23 * 60_000, { text: "Twelve screens checked in both palettes; two contrast fixes." }),
];

const LABEL_COLOR: LabelColor[] = ["blue", "green", "orange", "purple", "red", "teal", "pink"];

export const demoLabels = (): Label[] =>
  [...new Set(SEEDS.flatMap((seed) => seed.labels ?? []))].sort().map((name, index) => ({ id: `l_${name}`, name, color: LABEL_COLOR[index % LABEL_COLOR.length]! }));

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
      labelIds: (seed.labels ?? []).map((name) => `l_${name}`),
      startOn: null,
      dueOn: seed.due === undefined ? null : localDay(T0 + seed.due * DAY),
      position: seed.n,
      children: { total: 0, closed: 0 },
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

/** Steps a working agent takes, played one at a time. */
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
  said("c_2", builder, 26 * HOUR, "Agreed. I will store the acknowledged sequence first (RMT-4), then replay from it.", { parentId: "c_1", runId: "r_fail3" }),
  said("c_3", mira, 25 * HOUR, "Please also cover a restart while a permission is pending.", { parentId: "c_1", editedAt: T0 - 24 * HOUR }),
  said("c_s", { type: "system", id: "system" }, 24 * HOUR, "", { parentId: "c_1", kind: "system", system: { code: "run_failed", runId: "r_fail3", detail: { code: "agent_exited", message: "the agent's process exited" } } }),
  said("c_4", reviewer, 2 * HOUR, "One thing to watch: a replayed tool call must not run twice.", { kind: "progress_update" }),
  said("c_5", mira, 8 * HOUR, "Should the divider say why it restarted?", { resolved: { at: T0 - 7 * HOUR, by: rin } }),
  said("c_6", rin, 7 * HOUR, "Yes, one short line.", { parentId: "c_5" }),
  said("c_7", mira, 90 * 60_000, "", { deleted: true }),
  said("c_8", rin, 80 * 60_000, "Noted, I kept the question in the description.", { parentId: "c_7" }),
];

export const HISTORY: (HistoryEvent & { taskId: string })[] = [
  { type: "event", id: "h_1", taskId: taskId(3), at: T0 - 3 * DAY, kind: "created", actor: rin, data: {} },
  { type: "event", id: "h_2", taskId: taskId(3), at: T0 - 28 * HOUR, kind: "agent", actor: rin, data: { from: null, to: "g_builder" } },
  { type: "event", id: "h_3", taskId: taskId(3), at: T0 - 5 * 60_000, kind: "status", actor: rin, data: { from: "todo", to: "in_progress" } },
];

export const NOTICES: Notice[] = [
  { id: "n_1", taskId: taskId(7), text: "Reviewer finished and asks you to look", at: T0 - 5 * HOUR, unread: true },
  { id: "n_2", taskId: taskId(10), text: "Builder moved it to review", at: T0 - 9 * HOUR, unread: true },
  { id: "n_3", taskId: taskId(3), text: "Mira replied in a thread", at: T0 - 25 * HOUR, unread: false },
];

export function chats(): Chat[] {
  return [
    {
      id: "h_release",
      agentId: "g_builder",
      title: "What is left before the release?",
      unread: 0,
      pinned: true,
      messages: [
        { id: "m_1", role: "you", at: T0 - 50 * 60_000, text: "What is left before we can cut the release?" },
        {
          id: "m_2",
          role: "agent",
          at: T0 - 49 * 60_000,
          working: false,
          workedMs: 42_000,
          text: "Three things are open.\n\n1. **RMT-3**, resuming an interrupted turn, is in progress.\n2. **RMT-7**, the sign-in rate limit, waits for your review.\n3. **RMT-10**, the dark palette pass, also waits for review.\n\nNothing else blocks `v0.16`.",
          steps: [
            { id: "s1", verb: "search", title: "Search for open tasks", detail: "status: in_progress, in_review, blocked" },
            { id: "s2", verb: "read", title: "Read CHANGELOG.md", detail: "lines 1-40" },
            { id: "s3", verb: "run", title: "Run git log --oneline v0.15.0..", detail: "37 commits" },
          ],
        },
        { id: "m_3", role: "you", at: T0 - 20 * 60_000, text: "Draft the release notes from those commits." },
        {
          id: "m_4",
          role: "agent",
          at: T0 - 19 * 60_000,
          working: false,
          workedMs: 96_000,
          text: "Here is a draft.\n\n### Added\n- A board of tasks across your machines\n- Live steps while an agent works\n\n### Fixed\n- The composer stays above the Android keyboard",
          steps: [
            { id: "s4", verb: "run", title: "Run git log --stat", detail: "37 commits, 112 files" },
            { id: "s5", verb: "edit", title: "Edit CHANGELOG.md", detail: "+14 lines" },
          ],
        },
      ],
    },
    {
      id: "h_relay",
      agentId: "g_reviewer",
      title: "Idle channels on the relay",
      unread: 1,
      pinned: false,
      messages: [
        { id: "m_5", role: "you", at: T0 - 6 * HOUR, text: "Where would an idle channel be closed?" },
        {
          id: "m_6",
          role: "agent",
          at: T0 - 6 * HOUR + 30_000,
          working: false,
          workedMs: 28_000,
          text: "Most likely the proxy in front of the relay: its read timeout is one hour and no ping is sent in between.",
          steps: [{ id: "s6", verb: "search", title: "Search for timeout in deploy/", detail: "4 matches" }],
        },
      ],
    },
  ];
}
