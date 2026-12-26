import type { Readable, Writable } from "node:stream";

import type { AgentId, AgentLaunchConfig } from "../acp/agents.js";
import type { SystemId } from "../acp/systems.js";
import type { AgentHandle } from "../events.js";
import type { GatewayGrant, GrantSpec } from "../gateway/types.js";
import type { GitExec } from "../git.js";

export type Liveness = "alive" | "dead" | "unknown";

export type { AgentHandle } from "../events.js";

/** One run's own environment and arguments, which the process alone is told. */
export interface RunLaunch {
  env: Record<string, string>;
  args: string[];
}

export interface AgentProcess {
  readonly stdin: Writable;
  readonly stdout: Readable;
  readonly stderr: Readable;
  readonly handle: AgentHandle | null;

  onceStartError(listener: (error: Error) => void): () => void;
  onceExit(listener: (code: number | null, signal: NodeJS.Signals | null) => void): () => void;

  readonly hasExited: boolean;
  waitForExit(timeoutMs: number): Promise<boolean>;

  endStdin(): void;

  /** Signals the whole process group, or the adapter's CLI child is stranded; never throws. */
  kill(signal: NodeJS.Signals): Promise<void>;
}

export interface LoginProcess extends Omit<AgentProcess, "stdin"> {
  readonly stdin: Writable | null;
}

export interface AgentLoginSupport {
  supported: boolean;
  blocked: "no_flow" | "no_script" | "no_cli" | "interactive_pty" | null;
  needsInput: boolean;
  canSignOut: boolean;
}

export interface StartRefusal {
  at: number;
  routed: boolean;
  message: string;
}

export interface AgentAvailability {
  id: AgentId;
  displayName: string;
  available: boolean;
  hint: string | null;
  /** Only a built-in's missing CLI, which the installer can fix. */
  installable: boolean;
  loggedIn: boolean | null;
  lastStartRefusal: StartRefusal | null;
  label?: string;
  contributedBy?: { pluginId: string; pluginName: string };
  /** Table harnesses only: whether the real program has answered this build (src/acp/more.ts). */
  proven?: "handshake" | "none";
}

export interface ReapDecision {
  killed: boolean;
  confirmedDead: boolean;
  detail: string | null;
}

export interface AgentCliChoice {
  path: string;
  version: string | null;
  source: "override" | "path";
}

export interface SessionRuntime {
  readonly clientFileIo: boolean;

  readonly loginSupported: boolean;

  describe(agent: AgentId): AgentLaunchConfig;

  agentCli(agent: AgentId): Promise<AgentCliChoice | null>;
  /** The CLI and environment this agent runs with; null where no CLI is found. */
  cliLaunch?(agent: AgentId): Promise<{ command: string; env: NodeJS.ProcessEnv } | null>;

  availability(): Promise<AgentAvailability[]>;

  forgetAvailability(): void;
  /** Told after each forgetAvailability, which is when what is installed may have moved. */
  onForgotten?(listener: () => void): () => void;

  /** Only on ACP auth_required at start, never on a mid-session authentication_failed (Q7.99). */
  noteStartRefusal(agent: AgentId, message: string, routed: boolean): void;

  forgetStartRefusal(agent?: AgentId): void;

  /** extra is daemon-table routing and the reemoat server's bearer, never a harness credential; routed omits the harness's own credentials; cwd is used only where the harness asks for it. */
  launch(agent: AgentId, extra?: NodeJS.ProcessEnv, routed?: boolean, cwd?: string, run?: RunLaunch | null): Promise<AgentProcess>;

  /** Null when no key is present: an id selects API-key auth and breaks a CLI login (Q6.110). */
  authMethod(agent: AgentId, routed?: boolean): string | null;

  systemSecret(system: SystemId): string | null;

  /** A sentence where nothing on this machine could sign a request for the system; null where something can. */
  systemMissing(system: SystemId): string | null;

  /** A loopback address and a credential good for one agent process, standing for a system; null where no gateway runs. */
  openRoute(spec: GrantSpec): GatewayGrant | null;

  /** A directory of this daemon's that a harness's door may fill: one per session where a key is given, else one for the harness. */
  doorHome(agent: AgentId, sessionKey: string | null): string;

  login(agent: AgentId): Promise<LoginProcess | null>;

  loginSupport(agent: AgentId): AgentLoginSupport;

  credentialSlots(agent: AgentId): readonly string[];

  logout(agent: AgentId): Promise<{ ok: boolean; detail: string | null } | null>;

  git(): GitExec;

  kill(handle: AgentHandle | null, signal: NodeJS.Signals): Promise<void>;

  alive(handle: AgentHandle | null): Promise<Liveness>;

  reap(handle: AgentHandle | null, createdAt: number, enabled: boolean): ReapDecision;
}
