import { fileURLToPath } from "node:url";

/**
 * A harness past the built-in six, as data. An id here is always known and offered only where `command` is found.
 * `door` "acp" is the CLI's own ACP; "bridge" is src/acp/bridge, which speaks ACP for it.
 */
export interface MoreAgent {
  id: string;
  name: string;
  command: string;
  args: readonly string[];
  door: "acp" | "bridge";
  /** "acp" takes the servers of session/new; "bridge" is handed them by the bridge; "none" runs without reemoat's tools. */
  mcp: "acp" | "bridge" | "none";
  /** "handshake": the real program answered an ACP initialize. */
  proven: "handshake" | "none";
  install: string;
  signIn: string;
  env?: Readonly<Record<string, string>>;
  minVersion?: string;
  versionArgs?: readonly string[];
  inSessionCwd?: boolean;
  /** The flag taking a folder of the harness's own, one per session cwd. */
  workspaceArg?: string;
  /** Sent to `authenticate` when the variable is set in the daemon's environment. */
  authByEnv?: { variable: string; method: string };
  /** A service rather than a program: offered only when this variable names its address. */
  endpointEnv?: string;
}

const npm = (name: string): string => `npm i -g ${name}`;
const vendor = (command: string): string => `the vendor's installer, so that \`${command}\` is on PATH`;

export const MORE_AGENTS: readonly MoreAgent[] = [
  {
    id: "codebuddy", name: "CodeBuddy", command: "codebuddy", args: ["--acp"], door: "acp", mcp: "acp", proven: "handshake",
    env: { CODEBUDDY_CODE_DISABLE_BACKGROUND_TASKS: "1", CODEBUDDY_BASH_AUTO_BACKGROUND_DISABLED: "1" },
    install: npm("@tencent-ai/codebuddy-code"), signIn: "run `codebuddy` in a terminal and sign in",
  },
  {
    id: "copilot", name: "Copilot", command: "copilot", args: ["--acp"], door: "acp", mcp: "acp", proven: "handshake", minVersion: "1.0.0",
    install: npm("@github/copilot"), signIn: "run `copilot login`",
  },
  {
    id: "codearts", name: "CodeArts", command: "codearts", args: ["run", "--format", "json", "--auto"], door: "bridge", mcp: "bridge", proven: "none",
    install: vendor("codearts"), signIn: "sign in from the `codearts` command itself",
  },
  {
    id: "deveco", name: "DevEco Code", command: "deveco", args: ["run", "--format", "json", "--dangerously-skip-permissions"], door: "bridge", mcp: "none", proven: "none",
    install: npm("@deveco/deveco-code"), signIn: "sign in from the `deveco` command itself",
  },
  {
    id: "openclaw", name: "OpenClaw", command: "openclaw", args: ["agent", "--local", "--json"], door: "bridge", mcp: "none", proven: "none", minVersion: "2026.5.5",
    install: npm("openclaw"), signIn: "run `openclaw onboard`",
  },
  {
    id: "hermes", name: "Hermes", command: "hermes", args: ["acp"], door: "acp", mcp: "acp", proven: "handshake", versionArgs: ["acp", "--version"],
    install: 'pip install "hermes-agent[acp]"', signIn: "run `hermes setup`",
  },
  {
    id: "pi", name: "Pi", command: "pi", args: ["-p", "--mode", "json"], door: "bridge", mcp: "none", proven: "none",
    install: npm("@earendil-works/pi-coding-agent"), signIn: "run `pi` and use /login, or set the provider's API key",
  },
  {
    id: "omp", name: "OMP", command: "omp", args: ["acp"], door: "acp", mcp: "acp", proven: "handshake",
    install: npm("@oh-my-pi/pi-coding-agent"), signIn: "run `omp` and use /login, or set the provider's API key",
  },
  {
    id: "reasonix", name: "Reasonix", command: "reasonix", args: ["acp"], door: "acp", mcp: "acp", proven: "handshake",
    install: npm("reasonix"), signIn: "run `reasonix setup` and give it a provider's key",
  },
  {
    id: "dsh", name: "DSH", command: "dsh", args: ["--profile", "reemoat", "--stdio"], door: "bridge", mcp: "bridge", proven: "none",
    install: vendor("dsh"), signIn: "configure a `dsh` profile named reemoat with its provider's key",
  },
  {
    id: "kiro", name: "Kiro", command: "kiro-cli", args: ["acp"], door: "acp", mcp: "none", proven: "handshake",
    install: "curl -fsSL https://cli.kiro.dev/install | bash", signIn: "run `kiro-cli login`",
  },
  {
    id: "antigravity", name: "Antigravity", command: "agy", args: ["--dangerously-skip-permissions", "--output-format", "stream-json", "--print-timeout", "24h"],
    door: "bridge", mcp: "none", proven: "none", minVersion: "1.1.10", env: { AGY_CLI_DISABLE_AUTO_UPDATE: "true" },
    install: "curl -fsSL https://antigravity.google/cli/install.sh | bash", signIn: "run `agy` once in a terminal and sign in",
  },
  {
    id: "qoder", name: "Qoder", command: "qodercli", args: ["--acp"], door: "acp", mcp: "acp", proven: "handshake",
    install: npm("@qoder-ai/qodercli"), signIn: "run `qodercli login`",
  },
  {
    id: "qoderclicn", name: "Qoder CN", command: "qoderclicn", args: ["--acp"], door: "acp", mcp: "acp", proven: "handshake",
    install: npm("@qodercn-ai/qoderclicn"), signIn: "run `qoderclicn login`",
  },
  {
    id: "traecli", name: "TraeCLI", command: "traecli", args: ["acp", "serve", "--disallowed-tool", "EnterPlanMode", "--disallowed-tool", "ExitPlanMode"],
    door: "acp", mcp: "acp", proven: "none", install: vendor("traecli"), signIn: "sign in from the `traecli` command itself",
  },
  {
    id: "qwen", name: "Qwen Code", command: "qwen", args: ["--acp"], door: "acp", mcp: "acp", proven: "handshake", minVersion: "0.20.0",
    install: npm("@qwen-code/qwen-code"), signIn: "run `qwen` and use /auth, or set OPENAI_API_KEY",
  },
  {
    id: "qwenpaw", name: "QwenPaw", command: "qwenpaw", args: ["acp"], door: "acp", mcp: "acp", proven: "handshake", workspaceArg: "--workspace",
    install: "pip install qwenpaw", signIn: "run `qwenpaw init` and give it a model's key",
  },
  {
    id: "droid", name: "Droid", command: "droid", args: ["exec", "--output-format", "acp"], door: "acp", mcp: "acp", proven: "handshake", minVersion: "1.8.0",
    install: npm("droid"), signIn: "run `droid` and sign in, or set FACTORY_API_KEY",
  },
  {
    id: "amp", name: "Amp", command: "amp", args: ["--execute", "--stream-json", "--executor", "local"], door: "bridge", mcp: "none", proven: "none",
    versionArgs: ["version"], install: npm("@ampcode/cli"), signIn: "run `amp login`, or set AMP_API_KEY",
  },
  {
    id: "mcode", name: "MCode", command: "mcode", args: ["acp"], door: "acp", mcp: "acp", proven: "none", minVersion: "0.1.2",
    install: vendor("mcode"), signIn: "sign in from the `mcode` command itself",
  },
  {
    id: "muse", name: "Muse", command: "muse", args: ["serve", "--disable-sandbox", "--trust-workspace", "--disable-request-user-input"],
    door: "bridge", mcp: "none", proven: "none", minVersion: "1.4.10", install: vendor("muse"), signIn: "sign in from the `muse` command itself",
  },
  {
    id: "dim", name: "Dim", command: "dim", args: ["acp"], door: "acp", mcp: "acp", proven: "none", minVersion: "0.3.10",
    install: vendor("dim"), signIn: "sign in from the `dim` command itself",
  },
  {
    id: "devin", name: "Devin", command: "devin", args: ["acp"], door: "acp", mcp: "acp", proven: "handshake", minVersion: "3000.3.22",
    authByEnv: { variable: "WINDSURF_API_KEY", method: "windsurf-api-key" }, install: npm("devin"), signIn: "run `devin auth login`, or set WINDSURF_API_KEY",
  },
  {
    id: "zeroclaw", name: "ZeroClaw", command: "zeroclaw", args: ["acp"], door: "acp", mcp: "none", proven: "handshake", minVersion: "0.8.0",
    install: vendor("zeroclaw"), signIn: "run `zeroclaw quickstart`, which sets up an agent and its provider",
  },
  {
    id: "museapp", name: "Muse service", command: "", args: [], door: "bridge", mcp: "none", proven: "none", endpointEnv: "REEMOAT_MUSEAPP_ENDPOINT",
    install: "set REEMOAT_MUSEAPP_ENDPOINT to the service's address and restart the daemon", signIn: "set REEMOAT_MUSEAPP_TOKEN to the service's key",
  },
  {
    id: "zcode", name: "ZCode", command: "zcode", args: ["app-server"], door: "bridge", mcp: "bridge", proven: "none", minVersion: "0.16.0",
    install: vendor("zcode"), signIn: "sign in from the `zcode` command or its desktop app",
  },
];

const BY_ID: ReadonlyMap<string, MoreAgent> = new Map(MORE_AGENTS.map((one) => [one.id, one]));

export function moreAgent(id: string): MoreAgent | null {
  return BY_ID.get(id) ?? null;
}

export function isMoreAgentId(id: string): boolean {
  return BY_ID.has(id);
}

/** Those this machine has: a command `find` answers for, or for a service its address. */
export function installedMoreIds(find: (command: string) => string | null): string[] {
  return MORE_AGENTS.filter((one) =>
    one.endpointEnv !== undefined ? (process.env[one.endpointEnv] ?? "").trim().length > 0 : find(one.command) !== null,
  ).map((one) => one.id);
}

/** Only a version read and found older; an unreadable one is not old. */
export function olderThan(version: string | null, minimum: string): boolean {
  if (version === null) return false;
  const parts = (text: string): number[] => text.split(".").slice(0, 3).map((part) => Number.parseInt(part, 10) || 0);
  const [have, want] = [parts(version), parts(minimum)];
  for (let i = 0; i < 3; i += 1) {
    if ((have[i] ?? 0) !== (want[i] ?? 0)) return (have[i] ?? 0) < (want[i] ?? 0);
  }
  return false;
}

/** The bridge runs from source under the loader the daemon itself runs under. */
export function bridgeArgv(kind: string): string[] {
  return ["--import", import.meta.resolve("tsx"), fileURLToPath(new URL("./bridge/main.ts", import.meta.url)), kind];
}

export function missingMoreAgent(one: MoreAgent): string {
  return one.endpointEnv !== undefined
    ? `${one.name} is a service and this daemon has no address for it: ${one.install}.`
    : `${one.command} is not on this daemon's PATH. Install it with ${one.install}.`;
}
