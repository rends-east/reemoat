#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import type { Server } from "node:http";
import { homedir, uptime } from "node:os";
import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import {
  CompositeVerifier,
  SharedSecretVerifier,
  SignedTokenVerifier,
  enrollmentIgnored,
  type TokenVerifier,
} from "../src/auth.js";
import type { AgentId } from "../src/acp/agents.js";
import { systemSecretFor } from "../src/acp/systems.js";
import { SystemCredentials } from "../src/gateway/credentials.js";
import { ModelGatewayEndpoint } from "../src/gateway/endpoint.js";
import { SIGN_IN_FLOWS } from "../src/gateway/signin/flows.js";
import { REAL_IDENTITY } from "../src/gateway/signin/identity.js";
import { SystemSignInRuns } from "../src/gateway/signin/runs.js";
import { REAL_UPSTREAM } from "../src/gateway/upstream.js";
import { AgentAskRuns } from "../src/agentask.js";
import { AgentLoginRuns } from "../src/agentauth.js";
import { AgentInstallRuns } from "../src/agentinstall.js";
import { AgentScriptGate } from "../src/agentscript.js";
import { AgentUpdates, agentChannelFrom, agentSourceFrom } from "../src/agentupdate.js";
import { IdleParking } from "../src/idlepark.js";
import { LocalRuntime } from "../src/runtime/local.js";
import { resolveRoots } from "../src/browse.js";
import { codeFingerprint, enroll, EnrollError } from "../src/enroll.js";
import { boundedInt } from "../src/http.js";
import {
  GIT_MAX_STRUCTURAL_BYTES,
  GIT_TIMEOUT_STRUCTURAL_MS,
  gitTooOld,
  hostGit,
  parseGitVersion,
  textOf,
  tooOldGit,
} from "../src/git.js";
import { atOrUnder, expandHome, resolveStateRoot } from "../src/paths.js";
import {
  IDLE_PARK_MS,
  MAX_LIVE_SESSIONS,
  SESSION_CREATE_BURST,
  SESSION_CREATE_REFILL_MS,
  SessionRegistry,
  TURN_SILENCE_MS,
  type WorktreePolicy,
} from "../src/registry.js";
import { CommandRuns } from "../src/runs.js";
import { createApp } from "../src/server.js";
import { ensureMachineKey } from "../src/machinekey.js";
import { LocalOnly } from "../src/localonly.js";
import { bindIsLoopback } from "../src/origin.js";
import { openStores, type StoreBundle, type StoredIdentity } from "../src/store/sqlite.js";
import { Contributions } from "../src/plugins/contributions.js";
import { PluginHost } from "../src/plugins/host.js";
import { PeerHub } from "../src/peers/hub.js";
import { PeerMcpEndpoint } from "../src/peers/mcp.js";
import { TaskDesk } from "../src/tasks/desk.js";
import { Folders } from "../src/team/folders.js";
import { endLeftServers } from "../src/team/ext.js";
import { Given } from "../src/team/given.js";
import { Launches } from "../src/team/launches/launches.js";
import { TeamLink } from "../src/team/link.js";
import { Plans } from "../src/team/plans.js";
import { FinishedRuns } from "../src/team/finished.js";
import { TeamRunner, toldHandover } from "../src/team/runner.js";
import { Disk } from "../src/team/disk.js";
import type { TeamRecovered } from "@reemoat/protocol";
import { SelfUpdate } from "../src/selfupdate.js";
import { TeamDesk } from "../src/team/tools.js";
import { ServerPeers } from "../src/peers/server.js";
import { resolveUploadRoot, Uploads } from "../src/uploads.js";
import { DAEMON_VERSION } from "../src/version.js";
import { TaskFiles } from "../src/tasks/files.js";
import { DEFAULT_BRANCH_PREFIX, resolveWorktreeRoot } from "../src/worktree.js";

const DEFAULT_PORT = 7887;

// libuv reads this once, lazily, so it must be set before any threadpool work; the shell exports it too, the only placement that cannot be outrun.
process.env["UV_THREADPOOL_SIZE"] ??= "64";

function threadpoolNote(): string {
  const configured = (process.env["UV_THREADPOOL_SIZE"] ?? "").trim();
  const size = Number(configured);
  if (Number.isInteger(size) && size > 0) return `threadpool: ${size}`;
  return (
    "threadpool: 4 (default) — UV_THREADPOOL_SIZE is unset.\n" +
    "  Every fs call shares those 4 slots and a stalled network mount holds one for ever."
  );
}

// Loopback: the team server is reached over a link this daemon dials, and what arrives there is spliced to a loopback connection (Q7.148).
const DEFAULT_HOST = "127.0.0.1";
const SHUTDOWN_HARD_LIMIT_MS = 25_000;

/** The enrollment code was refused: the only failure a fresh code fixes. */
const EXIT_CODE_REFUSED = 3;

/** The control plane could not be reached or did not answer. Wait, do not re-mint. */
const EXIT_CONTROL_PLANE_UNREACHABLE = 4;

/** The OS refused a connection on this network: nothing is down, somebody has to grant a permission. See localNetworkBlocked. */
const EXIT_LOCAL_NETWORK_BLOCKED = 5;

// Every default below derives from this root; the desktop app sets one per server.
let stateHome: string;
try {
  stateHome = resolveStateRoot(process.env["REEMOAT_HOME"]);
} catch (error) {
  console.error(describe(error));
  process.exit(2);
}
const DEFAULT_DB = join(stateHome, "reemoat.db");
const DAY_MS = 86_400_000;

/** How a switch in the environment says no. */
const SWITCHED_OFF: ReadonlySet<string> = new Set(["off", "0", "false", "no", "never"]);

const authMode = resolveAuthMode(process.env["REEMOAT_AUTH"]);

const token = process.env["REEMOAT_TOKEN"];
if (authMode !== "signed" && (!token || token.length === 0)) {
  console.error(
    "REEMOAT_TOKEN is not set.\n" +
      "The daemon exposes agent sessions over the network and refuses to start without a token.\n" +
      "  export REEMOAT_TOKEN=$(openssl rand -hex 16)\n" +
      "Or run against a control plane instead with REEMOAT_AUTH=signed.",
  );
  process.exit(2);
}
if (authMode === "signed" && token && token.length > 0) {
  console.error(
    "warning: REEMOAT_AUTH=signed, so REEMOAT_TOKEN is ignored — the shared secret is not accepted.",
  );
}

const port = Number.parseInt(process.env["REEMOAT_PORT"] ?? String(DEFAULT_PORT), 10);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(`REEMOAT_PORT must be a valid port, or 0 to be assigned one, got "${process.env["REEMOAT_PORT"]}"`);
  process.exit(2);
}
const host = process.env["REEMOAT_HOST"] ?? DEFAULT_HOST;

const roots = resolveRoots(process.env["REEMOAT_ROOTS"]);

if ((process.env["REEMOAT_USER_ROOT"] ?? "").trim().length > 0) {
  console.error(
    "warning: REEMOAT_USER_ROOT is set and no longer does anything.\n" +
      "  Agents run as this user, on this filesystem. Sessions and worktrees under\n" +
      "  that path belong to the multi-tenant layout and are not read. Use\n" +
      "  REEMOAT_ROOTS to choose where browsing starts.",
  );
}
const deadContainerVars = [
  "REEMOAT_CONTAINER_IMAGE",
  "REEMOAT_CONTAINER_HOME",
  "REEMOAT_CONTAINER_USER",
  "REEMOAT_CONTAINER_MEMORY",
  "REEMOAT_CONTAINER_CPUS",
  "REEMOAT_CONTAINER_PIDS",
  "REEMOAT_MAX_CONTAINERS",
].filter((key) => (process.env[key] ?? "").trim().length > 0);
if (deadContainerVars.length > 0) {
  console.error(
    `warning: ${deadContainerVars.join(", ")} set and ignored — agents no longer run in containers.`,
  );
}

const instanceId = `i_${randomBytes(4).toString("hex")}`;
const startedAt = Date.now();
const dbPath = resolveDbPath(process.env["REEMOAT_DB"]);

// Strict at startup: never fall back to a memory store after durability was asked for.
let stores: StoreBundle;
try {
  stores = openStores({
    path: dbPath,
    instanceId,
    // These must stay under the outbound queue bound in server.ts.
    maxEventsPerSession: positiveInt(process.env["REEMOAT_LOG_EVENTS"]),
    maxBytesPerSession: positiveInt(process.env["REEMOAT_LOG_BYTES"]),
    retainSessionsMs: (positiveInt(process.env["REEMOAT_SESSION_TTL_DAYS"]) ?? 7) * DAY_MS,
    maxSessions: positiveInt(process.env["REEMOAT_MAX_SESSIONS"]),
    minSessions: positiveInt(process.env["REEMOAT_MIN_SESSIONS"]),
    // Each store's message names its own subject, so this prefix must not name one.
    onDegraded: (detail) => console.error(`store degraded: ${detail}`),
    // A routine prune is reported on stdout, never as a degradation.
    onPruned: (detail) => console.log(`store: ${detail}`),
  });
} catch (error) {
  console.error(
    `could not open ${dbPath}: ${error instanceof Error ? error.message : String(error)}\n` +
      "  Set REEMOAT_DB to a writable path, or REEMOAT_DB=:memory: to run without durability.",
  );
  process.exit(2);
}

// Before serving: enrollment announces it, and a message link's capability is bound to it.
const machineKey = ensureMachineKey(stores.machineKeys);
console.log(`machine key: ${machineKey.kth}`);
const liveMachineKey = (): string | null => stores.machineKeys.active()?.publicKey ?? null;
const localOnly = LocalOnly.over(stores.localOnly);
if (localOnly.on) console.log("kept to this computer: no server is linked to, and no other machine is called");
const listensOn = bindIsLoopback(host) ? "loopback" : "beyond";
if (localOnly.on && listensOn === "beyond") {
  console.error(
    `warning: this machine is kept to its owner's computer, but REEMOAT_HOST=${host} lets this daemon be reached from elsewhere.\n` +
      "  Bind it to 127.0.0.1.",
  );
}

const enrollmentWarning = enrollmentIgnored(process.env["REEMOAT_AUTH"], stores.identity.load());
if (enrollmentWarning !== null) console.error(`warning: ${enrollmentWarning}`);

// Said here once, where an operator reads it; a start says it again to whoever pressed. A missing git is a plain session, not this.
const gitAtStart = await hostGit
  .run(["--version"], { dir: process.cwd(), timeoutMs: GIT_TIMEOUT_STRUCTURAL_MS, maxBytes: GIT_MAX_STRUCTURAL_BYTES })
  .then((run) => parseGitVersion(textOf(run)))
  .catch(() => null);
if (gitAtStart !== null && gitTooOld(gitAtStart)) {
  console.error(`warning: ${tooOldGit([], gitAtStart.text).message}. Until it is updated, none will start.`);
}

interface AuthSetup {
  verifier: TokenVerifier;
  /** `null` under the shared secret, which has no machine and no control plane. */
  machineId: string | null;
  /** What enrollment handed over for the team server to know this machine by. */
  machineSecret: string | null;
}

const { verifier, machineId, machineSecret } = await buildVerifier();

let workspacePolicy;
try {
  workspacePolicy = {
    worktreeRoot: resolveWorktreeRoot(process.env["REEMOAT_WORKTREE_ROOT"], stateHome),
    branchPrefix: (process.env["REEMOAT_BRANCH_PREFIX"] ?? DEFAULT_BRANCH_PREFIX).trim() || DEFAULT_BRANCH_PREFIX,
    defaultMode: worktreeMode(process.env["REEMOAT_WORKTREE"]),
  };
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}

let uploadRoot: string;
try {
  uploadRoot = resolveUploadRoot(process.env["REEMOAT_UPLOAD_ROOT"], stateHome);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}

const pluginRoot = expandHome(process.env["REEMOAT_PLUGIN_ROOT"] ?? join(stateHome, "plugins"));
const taskFileRoot = join(stateHome, "task-files");

// No two remover trees may nest, or one remover can reach into another's tree.
const REMOVER_TREES: readonly { name: string; path: string }[] = [
  { name: "REEMOAT_UPLOAD_ROOT", path: uploadRoot },
  { name: "REEMOAT_WORKTREE_ROOT", path: workspacePolicy.worktreeRoot },
  { name: "REEMOAT_PLUGIN_ROOT", path: pluginRoot },
  { name: "the task files folder", path: taskFileRoot },
];
for (const [index, tree] of REMOVER_TREES.entries()) {
  for (const other of REMOVER_TREES.slice(index + 1)) {
    if (atOrUnder(tree.path, other.path) || atOrUnder(other.path, tree.path)) {
      console.error(`${tree.name} (${tree.path}) and ${other.name} (${other.path}) must not contain one another`);
      process.exit(2);
    }
  }
}

let uploads: Uploads;
try {
  uploads = await Uploads.open({
    root: uploadRoot,
    index: stores.uploads,
    onWarning: (detail: string) => console.error(`uploads: ${detail}`),
  });
} catch (error) {
  console.error(`cannot open the upload root: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}

if (stores.prunedSessions.length > 0) {
  void uploads.forgetSessions(stores.prunedSessions);
}

let taskFileStore: Uploads;
try {
  taskFileStore = await Uploads.open({
    root: taskFileRoot,
    index: stores.taskFiles,
    onWarning: (detail: string) => console.error(`task files: ${detail}`),
  });
} catch (error) {
  console.error(`cannot open the task files folder: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}

// Built before the runtime, registry and restore: with contributions unknown, restore would drop every preset on a plugin's harness.
const pluginsEnabled = process.env["REEMOAT_PLUGINS"] !== "0";
// Switched off means every row disabled, not gone: an empty list would make session creation blame a correct request.
// Off unless asked for: signing in to a ChatGPT plan here has not been driven with a real account, and whether this product may is OpenAI's to say (Q7.160).
const SWITCHED_ON: ReadonlySet<string> = new Set(["on", "1", "true", "yes"]);
const chatgptPlan = SWITCHED_ON.has((process.env["REEMOAT_CHATGPT_PLAN"] ?? "").trim().toLowerCase());
const contributions = new Contributions(
  stores.plugins.list().map((one) => (pluginsEnabled ? one : { ...one, enabled: false })),
  chatgptPlan ? new Set() : new Set(["chatgpt"]),
);

// Kept apart from an agent's secrets: this signs a request to a vendor and must never reach an agent's environment.
const systemSecret = (system: string): string | null =>
  systemSecretFor(
    system,
    stores.systemCredentials.get(system),
    (agent: AgentId) => stores.credentials.envFor(agent),
    contributions,
  );
// A pasted key, or the sign-in a system takes in place of one, renewed when it is due.
const systemCredentials = new SystemCredentials({
  machine: () => contributions,
  keyFor: systemSecret,
  signIns: stores.systemSignIns,
  flows: SIGN_IN_FLOWS,
  transport: REAL_IDENTITY,
});
const signInRuns = new SystemSignInRuns({
  machine: () => contributions,
  flows: SIGN_IN_FLOWS,
  signIns: stores.systemSignIns,
  transport: REAL_IDENTITY,
});
// Listening before anything launches: a routed agent is handed this address in place of its vendor's.
const MODEL_GATEWAY_OFF: ReadonlySet<string> = new Set(["off", "0", "false", "no", "never"]);
const modelGateway = MODEL_GATEWAY_OFF.has((process.env["REEMOAT_MODEL_GATEWAY"] ?? "").trim().toLowerCase())
  ? null
  : await ModelGatewayEndpoint.listen({
      secretFor: (system, signal) => systemCredentials.secretFor(system, signal),
      machine: () => contributions,
      transport: REAL_UPSTREAM,
    });

const runtime = new LocalRuntime({
  // Read at launch rather than captured, so a replaced token applies to the next session.
  secrets: (agent) => stores.credentials.envFor(agent),
  systemSecret,
  systemMissing: (system) => systemCredentials.missing(system),
  ...(modelGateway === null ? {} : { gateway: modelGateway }),
  doorHomes: join(stateHome, "harness-homes"),
  machine: contributions,
  onWarning: (detail: string) => console.error(`runtime: ${detail}`),
});

const agentLogins = new AgentLoginRuns({
  runtime,
  onWarning: (detail: string) => console.error(`agent login: ${detail}`),
});

// The cwd is an empty directory this daemon owns: whatever the agent gets is where it may look.
const askRoot = expandHome(process.env["REEMOAT_ASK_ROOT"] ?? join(stateHome, "ask"));
mkdirSync(askRoot, { recursive: true, mode: 0o700 });
const agentAsks = new AgentAskRuns({ runtime, cwd: askRoot });

const registry = new SessionRegistry(
  stores.events,
  stores.sessions,
  workspacePolicy,
  runtime,
  uploads,
  (detail: string) => console.error(`session: ${detail}`),
);
// Listening before anything launches: the endpoint is handed to every agent after its initialize.
const peerMessages = !SWITCHED_OFF.has((process.env["REEMOAT_PEER_MESSAGES"] ?? "").trim().toLowerCase());
// Off here is for good: no stored setting can lift it, and the settings screen shows it locked (Q1.664).
registry.setRunCommandsLocked(SWITCHED_OFF.has((process.env["REEMOAT_RUN_COMMANDS"] ?? "").trim().toLowerCase()));
const commandRuns = new CommandRuns();
const teamUrl = (process.env["REEMOAT_TEAM_URL"] ?? "").trim();
// The owner's other machines are reached through the team server; with none configured, none is.
const serverPeers =
  teamUrl.length === 0 || machineSecret === null
    ? null
    : ServerPeers.create({
        url: teamUrl,
        key: machineSecret,
        localOnly: () => localOnly.on,
        waiting: () => stores.peerOutbox.due(Number.MAX_SAFE_INTEGER, 1_000).map((entry) => ({ id: entry.targetMachineId, name: entry.targetName })),
        onWarning: (detail) => console.error(`peers: ${detail}`),
      });
const peers = new PeerHub({
  registry,
  enabled: peerMessages,
  machineId,
  network: serverPeers,
  outbox: stores.peerOutbox,
  seen: stores.peerSeen,
  // What the owner's app last delivered; the env above is a ceiling it never lifts (Q2.244).
  policy: stores.machineSettings,
  onWarning: (detail: string) => console.error(`peers: ${detail}`),
});
// Declared before the board, whose judges read it; opened after restore, below.
let pluginHost: PluginHost | null = null;
const tasks = new TaskDesk({
  registry,
  store: stores.tasks,
  peers,
  configs: stores.boards,
  // An empty folder this daemon owns, as the ask root is: the config agent writes a board, never a file (Q2.270).
  boardAgentRoot: join(stateHome, "board-agent"),
  codelessRoot: join(stateHome, "board-runs"),
  files: new TaskFiles(taskFileStore, uploads),
  customAgents: () => stores.customAgents.list().map((one) => ({ id: one.id, name: one.name, harness: one.harness })),
  onWarning: (detail: string) => console.error(`board: ${detail}`),
  // A role is asked on a bare session that belongs to no list, or by a plugin's classifier; the host opens below, so both are read late.
  judges: {
    ask: async (agent: string, prompt: string, choices: { model: string | null; effort: string | null }, signal: AbortSignal) =>
      (await agentAsks.ask(agent as AgentId, prompt, choices.model ?? undefined, signal, choices.effort ?? undefined)).text,
    classifiers: () => pluginHost?.classifiers() ?? [],
    classify: async (id: string, input: unknown) => {
      if (pluginHost === null) throw new Error("plugins are switched off on this machine");
      return pluginHost.classify(id, input);
    },
  },
});
peers.serveTasks();
// Before the copies are recovered: one that something still runs from stays.
const teamLaunches =
  teamUrl.length === 0
    ? null
    : Launches.open({
        dir: join(stateHome, "team-launches"),
        secrets: () => stores.credentials.list().flatMap((one) => Object.values(stores.credentials.envFor(one.agent))),
        warn: (detail) => console.error(`team: ${detail}`),
      });
const teamDesk = teamUrl.length === 0 ? null : TeamDesk.open({ url: teamUrl, files: join(stateHome, "team-run-files"), localOnly: () => localOnly.on, ...(teamLaunches === null ? {} : { launches: teamLaunches }) });
if (teamDesk !== null) peers.serveTeam();
const teamGiven = teamDesk === null ? null : Given.open({ root: join(stateHome, "team-runs") });
// A daemon no longer linked still ends what the last one started for its runs.
if (teamGiven === null) endLeftServers(join(stateHome, "team-runs"));
// Whatever the env and the policy say: ask_question and the board's tools need no messaging switch (Q2.250, Q2.259).
const peerEndpoint = await PeerMcpEndpoint.listen(peers, tasks, teamDesk);
peers.setEndpoint(peerEndpoint.url);
registry.setPeerMcpServers((sessionId, capabilities, launch) => peers.mcpServersFor(sessionId, capabilities, launch));
registry.setPeerMessagesOff((sessionId) => peers.conversationSwitchedOff(sessionId));
peers.startOutbox();
// Before restore, or a preset's sessions resume on the bare harness; the harness goes back so ManagedSession.assembled can spot a changed preset.
registry.setMachineCatalogue(contributions);
registry.setCustomAgents((id) => {
  const one = stores.customAgents.get(id);
  return one === null ? null : { harness: one.harness, system: one.system, model: one.model };
});
// Only after openStores claimed the daemon lock: orphan reaping would otherwise SIGKILL a live daemon's agents.
const restoringAt = Date.now();
const reapOrphans = process.env["REEMOAT_REAP_ORPHANS"] !== "0";
const restored = registry.restore({ reapOrphans });
const teamFolders = Folders.open({ root: join(stateHome, "team-copies"), warn: (detail) => console.error(`team: ${detail}`), busy: (dir) => teamLaunches?.holds(dir) === true, work: { keep: process.env["REEMOAT_TEAM_KEEP"] || "~/reemoat-files" } });
teamLaunches?.onChange(() => void teamFolders.sweep());
// Not awaited: a big repository holds up only the taking of team runs.
const teamRecovered = reapOrphans ? recoverTeamCopies() : Promise.resolve([]);
// The startup prune removed sessions before any task was read: what was attached to them names nobody now.
tasks.sweep();
// Every task looked at once: a run a restart cut reads as its turn's end, and ends or stops by its report (Q2.264).
tasks.resume();
await tasks.boardAgents?.settle();
const autoResume = process.env["REEMOAT_AUTO_RESUME"] !== "0";
registry.setAutoResume(autoResume);
const elicitation = process.env["REEMOAT_ELICITATION"] !== "0";
registry.setElicitation(elicitation);
const ultracode = process.env["REEMOAT_CLAUDE_ULTRACODE"] === "1";
registry.setUltracode(ultracode);

registry.setSessionLimits({
  live: boundedInt(process.env["REEMOAT_MAX_LIVE_SESSIONS"], MAX_LIVE_SESSIONS),
  burst: boundedInt(process.env["REEMOAT_SESSION_CREATE_BURST"], SESSION_CREATE_BURST),
  refillMs: boundedInt(process.env["REEMOAT_SESSION_CREATE_REFILL_MS"], SESSION_CREATE_REFILL_MS),
  // 0 is the only way to switch parking off: boundedInt treats a non-integer or a negative as unset.
  idleParkMs:
    boundedInt(process.env["REEMOAT_IDLE_PARK_MINUTES"], IDLE_PARK_MS / 60_000) * 60_000,
  turnSilenceMs:
    boundedInt(process.env["REEMOAT_TURN_SILENCE_MINUTES"], TURN_SILENCE_MS / 60_000) * 60_000,
});
// After setSessionLimits, because what the settings screen stores overrides the env values (Q2.225).
registry.setMachineSettingsStore(stores.machineSettings);

const idleParking = IdleParking.start({
  onWarning: (detail) => console.warn(detail),
  park: () => registry.parkIdleSessions(),
  enabled: () => registry.idleParkEnabled,
  onParked: (ids) => {
    console.log(
      `parked ${ids.length} idle session(s), agent(s) released: ${ids.join(", ")}`,
    );
  },
  reap: (awakeSince) => registry.abandonWedgedTurns(Date.now(), awakeSince),
  reapEnabled: () => registry.turnSilenceEnabled,
  onAbandoned: (ids) => {
    console.log(
      `gave up on ${ids.length} turn(s) the agent never answered: ${ids.join(", ")}`,
    );
  },
});

// deploycheck reads this list off the source so deploy.sh honours the same spellings.
const AGENT_UPDATES_OFF: ReadonlySet<string> = new Set(["off", "0", "false", "no", "never"]);

// Shared by the daily refresh and a pressed install, because the invalidations are an order a second copy would drift from.
const afterAgentsChanged = (agent?: string): void => {
  // First: it clears the findOnPath miss, so every later is-it-there verdict must follow it.
  runtime.forgetAvailability();
  // The capability cache, which forgetAvailability cannot reach, holds the model list with the build that published it.
  agentAsks.forget(agent);
  resumeInterrupted(agent === undefined ? "after the agent update" : `after installing ${agent}`);
};

// Serialises this daemon's own runs of deploy/agents.sh; the script's lock catches an orphan from a previous daemon.
const agentScriptGate = new AgentScriptGate();

const agentUpdates = AgentUpdates.start({
  gate: agentScriptGate,
  busy: () => [
    ...new Set(
      registry
        .list()
        .filter((session) => !session.terminal && session.agentHandle !== null)
        .map((session) => session.agent),
    ),
  ],
  onWarning: (detail: string) => console.error(`agent update: ${detail}`),
  onUpdated: (report: string | null) => {
    console.log(`agent update: ran deploy/agents.sh${report === null ? "" : `\n${report.replace(/^/gm, "    ")}`}`);
    afterAgentsChanged();
  },
  mode: AGENT_UPDATES_OFF.has((process.env["REEMOAT_AGENT_UPDATES"] ?? "").trim().toLowerCase()) ? "off" : "daily",
  source: agentSourceFrom(process.env["REEMOAT_AGENT_SOURCE"], (detail: string) => console.error(`agent update: ${detail}`)),
  // The env file decides the channel, not the script's default (Q4.115).
  channel: agentChannelFrom(process.env["REEMOAT_AGENT_CHANNEL"], (detail: string) => console.error(`agent update: ${detail}`)),
});

// verify runs after afterAgentsChanged, or it reads findOnPath's cached miss and reports a successful install as failed.
const agentInstalls =
  AGENT_UPDATES_OFF.has((process.env["REEMOAT_AGENT_UPDATES"] ?? "").trim().toLowerCase())
    ? undefined
    : new AgentInstallRuns({
        gate: agentScriptGate,
        verify: async (agent: string) => (await runtime.agentCli(agent)) !== null,
        onFinished: (agent: string) => afterAgentsChanged(agent),
        onWarning: (detail: string) => console.error(`agent install: ${detail}`),
        source: agentSourceFrom(process.env["REEMOAT_AGENT_SOURCE"], () => {}),
        channel: agentChannelFrom(process.env["REEMOAT_AGENT_CHANNEL"], () => {}),
      });

// Opened after restore so the host sees every restored session; plugin starts are not awaited.
if (pluginsEnabled) {
  try {
    pluginHost = await PluginHost.open({
      root: pluginRoot,
      records: stores.plugins,
      data: stores.pluginData,
      registry,
      api: {
        git: registry.sessionRuntime.git(),
        maxChangedFiles: positiveInt(process.env["REEMOAT_CHANGES_MAX_FILES"]),
        maxDiffBytes: positiveInt(process.env["REEMOAT_DIFF_MAX_BYTES"]),
        ask: agentAsks,
      },
      onWarning: (detail: string) => console.error(`plugins: ${detail}`),
      contributions,
      secrets: {
        // Swept off the stores rather than the manifest, so rows an earlier version declared or an unparseable manifest owns go too.
        forgetPrefix: (prefix) => {
          for (const row of stores.credentials.list()) {
            if (row.agent.startsWith(prefix)) stores.credentials.remove(row.agent, row.envName);
          }
          for (const row of stores.systemCredentials.list()) {
            if (row.system.startsWith(prefix)) stores.systemCredentials.remove(row.system);
          }
        },
      },
    });
  } catch (error) {
    // Not fatal: running without plugins beats leaving sessions unreachable.
    console.error(`plugins: cannot open ${pluginRoot}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const { app, injectWebSocket } = createApp({
  registry,
  verifier,
  instanceId,
  startedAt,
  maxChangedFiles: positiveInt(process.env["REEMOAT_CHANGES_MAX_FILES"]),
  maxDiffBytes: positiveInt(process.env["REEMOAT_DIFF_MAX_BYTES"]),
  credentials: stores.credentials,
  systems: {
    credentials: stores.systemCredentials,
    signIns: stores.systemSignIns,
    customAgents: stores.customAgents,
    strip: stores.agentStrip,
  },
  signInRuns,
  machineSettings: stores.machineSettings,
  asks: agentAsks,
  logins: agentLogins,
  installs: agentInstalls,
  uploads,
  roots,
  plugins: pluginHost,
  peers: { hub: peers, links: stores.peerLinks },
  ...(serverPeers === null ? {} : { serverPeers }),
  tasks,
  localOnly,
  machineKey: liveMachineKey,
  listensOn,
  runs: commandRuns,
  selfUpdate: () => selfUpdate,
});

let teamLink: TeamLink | null = null;
let teamPlans: Plans | null = null;
let teamRunner: TeamRunner | null = null;
let selfUpdate: SelfUpdate | null = null;
let listeningOn = 0;
let claimsHeld = false;

/** What an update would cut short; null when nothing works here. */
function workingHere(): string | null {
  if (teamRunner?.working === true || teamLink?.claimOut === true) return "a team run";
  const busy = registry.list().some((session) => ["starting", "running", "blocked"].includes(session.status));
  if (busy) return "a session in a turn";
  if (commandRuns.liveCount > 0) return "a command running in a session";
  if (agentScriptGate.holder !== null) return "an agent install";
  return teamLaunches?.launching === true ? "a launch that is starting" : null;
}

const server = serve({ fetch: app.fetch, hostname: host, port }, (info) => {
  console.log(`Reemoat daemon ${instanceId} listening on http://${host}:${info.port}`);
  console.log(`roots: ${roots.join(", ")}`);
  console.log(
    `worktrees: ${workspacePolicy.defaultMode === "never" ? "disabled" : workspacePolicy.worktreeRoot}`,
  );
  console.log(
    `agent login: ${
      runtime.loginSupported ? "available" : "unavailable (no `script` on PATH) — paste a token instead"
    }`,
  );
  console.log(`state: ${dbPath}`);
  console.log(threadpoolNote());
  console.log(`auth: ${authMode}${machineId === null ? "" : ` (machine ${machineId})`}`);
  console.log(`questions: ${elicitation ? "agents may ask" : "off (REEMOAT_ELICITATION=0)"}`);
  if (restored.restored > 0) {
    console.log(
      `restored ${restored.restored} session(s); ` +
        `${restored.interrupted} interrupted by the last restart` +
        (restored.reaped > 0 ? `, ${restored.reaped} orphaned agent(s) killed` : ""),
    );
  }
  // Inside the listening callback: the bound address is unknown until the bind completes, which REEMOAT_PORT=0 depends on.
  const local = localAddress(info, host, port);
  listeningOn = local.port;
  selfUpdate = SelfUpdate.start({
    root: fileURLToPath(new URL("..", import.meta.url)),
    dir: join(stateHome, "selfupdate"),
    version: DAEMON_VERSION,
    db: dbPath === ":memory:" ? null : dbPath,
    port: () => listeningOn,
    env: process.env,
    busy: workingHere,
    hold: (held) => {
      claimsHeld = held;
      if (!held) teamLink?.lookAgain();
    },
    log: (line) => console.log(line),
  });
  startTeamLink(local);
});

/** Hands over the copies of runs a dead daemon cut short, once their agents are confirmed gone. */
async function recoverTeamCopies(): Promise<TeamRecovered[]> {
  const bootedAt = Date.now() - uptime() * 1000;
  let left = registry.list().flatMap((session) => {
    const exit = session.teamRun && session.createdAt >= bootedAt ? session.exit : null;
    return exit !== null && exit.at >= restoringAt && !exit.agentConfirmedDead && exit.agentHandle?.kind === "local" ? [exit.agentHandle] : [];
  });
  for (let tries = 0; left.length > 0 && tries < 100; tries += 1) {
    const alive = await Promise.all(left.map(async (handle) => (await registry.sessionRuntime.alive(handle)) === "alive"));
    left = left.filter((_, at) => alive[at]);
    if (left.length > 0) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (left.length > 0) {
    console.error("team: an agent of the last daemon is still running, so the copies it may be in are left as they are");
    return [];
  }
  const { handed, kept, saved } = await teamFolders.recover();
  if (handed.length + kept.length > 0) console.log(`team: copies left by the last daemon: ${handed.length} handed over, ${kept.length} kept`);
  return saved.map(({ run, attempt, handover, origin }) => ({ run, attempt, handover: toldHandover(handover, origin) }));
}

function startTeamLink(local: { host: string; port: number }): void {
  const url = (process.env["REEMOAT_TEAM_URL"] ?? "").trim();
  if (url.length === 0) return;
  if (machineSecret === null || local.port === 0) {
    console.error("team: REEMOAT_TEAM_URL is set, but this machine has no enrolled key or no known port, so it does not link to it");
    return;
  }
  const plans = (teamPlans = Plans.start({ runtime: registry.sessionRuntime }));
  plans.watch(registry);
  const disk = Disk.start({
    // The team's folders and the database may be on two disks.
    paths: [stateHome, ...(dbPath === ":memory:" ? [] : [dirname(dbPath)])],
    onLow: () => {
      void teamRunner?.tidy();
      void teamFolders.sweep();
    },
    onWarning: (detail) => console.error(`team: ${detail}`),
  });
  teamLink = TeamLink.fromEnv(process.env, {
    plans,
    disk,
    key: machineSecret,
    version: DAEMON_VERSION,
    local,
    localOnly: () => localOnly.on,
    held: () => claimsHeld,
    ...(selfUpdate === null ? {} : { update: selfUpdate }),
    ...(teamLaunches === null ? {} : { launches: teamLaunches }),
    ...(serverPeers === null ? {} : { peers: serverPeers }),
    runner: (teamRunner = new TeamRunner({
      registry,
      ...(teamDesk === null ? {} : { tools: teamDesk }),
      ...(teamGiven === null ? {} : { given: teamGiven }),
      ...(teamLaunches === null ? {} : { launches: teamLaunches }),
      folders: teamFolders,
      finished: FinishedRuns.open({ root: join(stateHome, "team-finished"), server: url, warn: (detail) => console.error(`team: ${detail}`) }),
      after: teamRecovered,
      quota: (harness, run, signal) => plans.resetsAt(harness, run, signal),
      models: (harness, signal) => agentAsks.models(harness, signal),
      onWarning: (detail) => console.error(`team: ${detail}`),
    })),
    onEvent: (kind, detail) => {
      if (kind === "connected") console.log(`team: linked (${detail})`);
      else if (kind === "disconnected") console.error(`team: link down (${detail}); retrying`);
      else console.error(`team: ${detail}`);
    },
  });
  localOnly.onChange(() => teamLink?.reconsider());
  console.log(localOnly.on ? "team: not linking while this machine is kept to this computer" : `team: dialing ${url}`);
}

server.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") {
    console.error(
      `${host}:${port} is already in use.\n` +
        "Another process — very likely another Reemoat daemon — holds it.\n" +
        "Nothing outside this machine addresses this listener: browsers arrive through the\n" +
        "team server, over a link this daemon dials. So the port\n" +
        "only has to be free, and only has to be *known* to things running here —\n" +
        "`pnpm client` and deploy/deploy.sh's /health probe.\n" +
        "  • Pick another one:      REEMOAT_PORT=7888\n" +
        "  • Or let the kernel choose, and give up the two local callers above:\n" +
        "                           REEMOAT_PORT=0",
    );
    process.exit(2);
  }
  if (error.code === "EACCES") {
    console.error(
      `cannot bind ${host}:${port}: permission denied.\n` +
        "Ports below 1024 need privileges this daemon should not have. Use a higher port, or 0.",
    );
    process.exit(2);
  }
  throw error;
});

injectWebSocket(server as unknown as Server);

// Not awaited: deploy.sh gives /health 30 seconds, and the pass starts one agent per interrupted session.
resumeInterrupted("at boot");

function resumeInterrupted(when: string): void {
  void registry
    .autoResume({
      enabled: autoResume,
      onOutcome: (outcome) => {
        // Only the ends: a crash-looping agent would otherwise log every attempt.
        if (outcome.result === "resumed" || outcome.result === "failed") return;
        console.error(
          `auto-resume ${outcome.sessionId}: ${outcome.result}` +
            (outcome.detail === null ? "" : ` — ${outcome.detail}`),
        );
      },
    })
    .then((report) => {
      if (report.considered === 0) return;
      console.log(
        `auto-resume ${when}: ${report.resumed}/${report.considered} session(s) reattached` +
          (report.skipped > 0 ? `, ${report.skipped} skipped` : "") +
          (report.failed > 0 ? `, ${report.failed} failed` : "") +
          (report.deferred > 0
            ? `, ${report.deferred} waiting for an agent CLI — install it under Settings → Agents`
            : ""),
      );
    })
    .catch((error: unknown) => {
      console.error(`auto-resume ${when}: ${error instanceof Error ? error.message : String(error)}`);
    });
}

/** The bound address rather than the configured bind address; port 0 means could not tell, and nothing is then linked. */
function localAddress(info: unknown, configuredHost: string, configuredPort: number): { host: string; port: number } {
  if (typeof info === "object" && info !== null && "port" in info) {
    const bound = info as { address?: string; port: number; family?: string };
    const address = bound.address ?? "";
    const wildcard = address === "0.0.0.0" || address === "::" || address === "";
    const host = wildcard ? (bound.family === "IPv6" ? "::1" : "127.0.0.1") : address;
    if (bound.port > 0) return { host, port: bound.port };
  }
  const wildcard = configuredHost === "0.0.0.0" || configuredHost === "::" || configuredHost === "";
  return { host: wildcard ? "127.0.0.1" : configuredHost, port: configuredPort };
}

/** A crashed daemon orphans every agent it owns, so a stray rejection is reported rather than fatal. */
process.on("unhandledRejection", (reason) => {
  console.error("unhandled rejection:", reason);
});

/** The synchronous backstop: a daemon that owns live agents must not exit on a stray throw. */
process.on("uncaughtException", (error) => {
  console.error("uncaught exception (continuing):", error);
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    console.error(`${signal} again — exiting immediately`);
    process.exit(130);
  }
  shuttingDown = true;

  const live = registry.list().filter((session) => !session.terminal).length;
  console.error(`\n${signal}: stopping ${live} session(s)…`);

  const hard = setTimeout(() => {
    console.error("shutdown exceeded its budget — exiting");
    process.exit(130);
  }, SHUTDOWN_HARD_LIMIT_MS);
  hard.unref();

  selfUpdate?.close();
  // Before the sessions, so the team server stops handing this daemon new work.
  teamPlans?.close();
  await teamLink?.close();
  // What it started runs on, and is picked up by the next daemon.
  await teamLaunches?.close();
  server.close();
  await agentLogins.shutdown();
  // A run in flight is not killed: a SIGKILL partway through an npm install leaves a tree the next run must repair.
  agentInstalls?.shutdown();
  await agentUpdates.shutdown();
  await idleParking.shutdown();
  // Before the plugin host: an ask is started by a plugin, and nothing else would collect its agent.
  await agentAsks.shutdown();
  await pluginHost?.shutdown();
  await uploads.shutdown();
  await taskFileStore.shutdown();
  // Before the stores close, and writing nothing: a run with no exit row reads as interrupted.
  commandRuns.shutdown();
  // Begun first, so a team run stops its own agent and hands its folder over.
  const teamLeft = teamRunner?.close();
  await registry.shutdown();
  await teamLeft;
  // After the agents: a tool call in flight during their stop still gets an answer.
  peers.close();
  serverPeers?.close();
  await peerEndpoint.close();
  await modelGateway?.close();
  signInRuns.shutdown();
  // After registry shutdown: stopping a session writes its exit record.
  stores.close();
  clearTimeout(hard);
  console.error("stopped");
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

type AuthMode = "shared_secret" | "signed" | "both";

/** both is a migration and break-glass mode: the shared secret still bypasses every grant and scope. */
function resolveAuthMode(value: string | undefined): AuthMode {
  const raw = (value ?? "shared_secret").trim().toLowerCase();
  if (raw === "" || raw === "shared_secret" || raw === "secret") return "shared_secret";
  if (raw === "signed") return "signed";
  if (raw === "both") return "both";
  console.error(`REEMOAT_AUTH must be shared_secret, signed or both, got "${value}"`);
  process.exit(2);
}

/** Enrolls only when a code is set and differs from the one already redeemed. */
async function buildVerifier(): Promise<AuthSetup> {
  const shared = token && token.length > 0 ? new SharedSecretVerifier(token) : null;

  if (authMode === "shared_secret") {
    if (shared === null) {
      // Unreachable while the top-of-file check exits; written out so it fails closed if that check moves.
      console.error("REEMOAT_TOKEN is required for REEMOAT_AUTH=shared_secret.");
      process.exit(2);
    }
    return { verifier: shared, machineId: null, machineSecret: null };
  }

  const controlPlane = (process.env["REEMOAT_CONTROL_PLANE"] ?? "").trim();
  const code = (process.env["REEMOAT_ENROLL_CODE"] ?? "").trim();

  if (dbPath === ":memory:") {
    console.error(
      "warning: REEMOAT_DB=:memory: cannot persist this machine's identity.\n" +
        "  Every restart re-enrolls, and enrollment codes are single-use, so the next\n" +
        "  restart needs a fresh REEMOAT_ENROLL_CODE.",
    );
  }

  let identity: StoredIdentity | null;
  try {
    identity = stores.identity.load();
  } catch (error) {
    console.error(`could not read this machine's stored identity: ${describe(error)}`);
    process.exit(2);
  }

  const fingerprint = code.length > 0 ? codeFingerprint(code) : null;
  const needsEnrollment = fingerprint !== null && identity?.codeFp !== fingerprint;

  if (needsEnrollment) {
    if (controlPlane.length === 0) {
      console.error(
        "REEMOAT_ENROLL_CODE is set but REEMOAT_CONTROL_PLANE is not.\n" +
          "  export REEMOAT_CONTROL_PLANE=https://control-plane.example",
      );
      process.exit(2);
    }
    console.log(`enrolling with ${controlPlane}…`);
    try {
      // Announces the machine key generated before enrollment; announcing a later one would pin the wrong key.
      const result = await enroll({ controlPlane, code, machineKey: machineKey.publicKey });
      identity = {
        machineId: result.machineId,
        issuer: result.issuer,
        keys: result.keys,
        controlPlane,
        codeFp: fingerprint,
        enrolledAt: Date.now(),
        tunnelKey: result.tunnelKey,
        relayUrl: null,
        root: result.root,
        keysetVersion: result.keysetVersion,
      };
      stores.identity.save(identity);
      console.log(`enrolled as ${identity.machineId} (${identity.keys.length} key(s), issuer ${identity.issuer})`);
    } catch (error) {
      const rejected = error instanceof EnrollError && error.code === "code_rejected";
      const hint = rejected ? "\n  Enrollment codes are single-use and expire. Ask for a fresh one." : "";
      console.error(`enrollment failed: ${describe(error)}${hint}`);
      process.exit(
        rejected
          ? EXIT_CODE_REFUSED
          : error instanceof EnrollError && error.code === "local_network"
            ? EXIT_LOCAL_NETWORK_BLOCKED
            : error instanceof EnrollError && (error.code === "unreachable" || error.code === "timeout")
              ? EXIT_CONTROL_PLANE_UNREACHABLE
              : 2,
      );
    }
  }

  if (identity === null) {
    console.error(
      `REEMOAT_AUTH=${authMode} but this machine has never enrolled.\n` +
        "  Ask the control plane operator for an enrollment code, then start with:\n" +
        "  export REEMOAT_CONTROL_PLANE=https://control-plane.example\n" +
        "  export REEMOAT_ENROLL_CODE=ec_…",
    );
    process.exit(2);
  }

  const signed = new SignedTokenVerifier({
    identity,
    onSuspectedClockSkew: (detail) => console.error(`clock skew: ${detail}`),
  });
  if (signed.keyCount === 0) {
    console.error(
      "the stored machine identity holds no usable Ed25519 key, so no token could ever verify.\n" +
        "  Re-enroll with a fresh code to repair it.",
    );
    process.exit(2);
  }

  if (authMode === "both") {
    if (shared === null) {
      console.error("REEMOAT_AUTH=both requires REEMOAT_TOKEN to be set as well.");
      process.exit(2);
    }
    return {
      verifier: new CompositeVerifier(signed, shared),
      machineId: identity.machineId,
      machineSecret: identity.tunnelKey,
    };
  }
  return {
    verifier: signed,
    machineId: identity.machineId,
    machineSecret: identity.tunnelKey,
  };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function positiveInt(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

/** auto makes a worktree when the cwd is a git repository with a commit; never turns worktrees off. */
function worktreeMode(value: string | undefined): WorktreePolicy {
  const raw = (value ?? "auto").trim().toLowerCase();
  if (raw === "never" || raw === "0" || raw === "off" || raw === "false") return "never";
  if (raw === "require") return "require";
  return "auto";
}

/** Never relative to the cwd, so state does not depend on the launching terminal. */
function resolveDbPath(value: string | undefined): string {
  const raw = (value ?? "").trim();
  if (raw.length === 0) return DEFAULT_DB;
  if (raw === ":memory:") return raw;
  const expanded = raw === "~" ? homedir() : raw.startsWith(`~${sep}`) ? join(homedir(), raw.slice(2)) : raw;
  if (!isAbsolute(expanded)) {
    console.error(`REEMOAT_DB must be an absolute path or ":memory:", got "${raw}"`);
    process.exit(2);
  }
  return expanded;
}
