import { spawn } from "node:child_process";

import { gitEnv } from "../../git.js";

export type Why = "no access" | "no such repository, or no access to it" | "the network could not reach it" | "git failed";

export class NetError extends Error {
  constructor(
    readonly why: Why,
    readonly detail: string,
  ) {
    super(why);
  }
}

export interface NetCall {
  /** Over the scrubbed environment: the run's keys where it has them. */
  env?: Readonly<Record<string, string>>;
  signal?: AbortSignal;
  timeoutMs: number;
  /** Fed to its stdin. */
  input?: string;
}

const ACCESS = /authentication failed|could not read (username|password)|terminal prompts disabled|permission denied|access denied|returned error: 40[13]|host key verification failed|invalid username or (password|token)/i;
const MISSING = /repository ['"]?.*not found|not found: |returned error: 404|does not appear to be a git repository|no such (file or directory|repository)|does not exist/i;
const NETWORK = /could not resolve|connection (refused|timed out|reset|closed)|network is (unreachable|down)|operation (timed out|too slow)|failed to connect|couldn't connect|no route to host|early eof|rpc failed|ssl|tls|returned error: 5\d\d|unexpected disconnect|hung up/i;

export function whyOf(stderr: string): Why {
  if (ACCESS.test(stderr)) return "no access";
  if (MISSING.test(stderr)) return "no such repository, or no access to it";
  return NETWORK.test(stderr) ? "the network could not reach it" : "git failed";
}

/** The person's own git, never asking: nothing here may wait on somebody. */
export async function quietEnv(env: Readonly<Record<string, string>>, protocols: string): Promise<Record<string, string>> {
  const own = (await net(process.cwd(), ["config", "--global", "--get", "core.sshCommand"], { env, timeoutMs: 5_000 }).catch(() => "")).trim();
  return {
    ...env,
    GIT_ALLOW_PROTOCOL: protocols,
    GIT_TERMINAL_PROMPT: "0",
    GCM_INTERACTIVE: "never",
    GIT_LFS_SKIP_SMUDGE: "1",
    GIT_SSH_COMMAND: `${own || "ssh"} -o BatchMode=yes`,
  };
}

const PINNED = ["core.hooksPath=/dev/null", "core.fsmonitor=false", "http.lowSpeedLimit=1000", "http.lowSpeedTime=60", "submodule.recurse=false", "gc.autoDetach=false", "maintenance.autoDetach=false"].flatMap((one) => ["-c", one]);

/** A git that may take long, can be called off, and takes its ssh and helpers down with it. */
export function net(dir: string, args: readonly string[], call: NetCall): Promise<string> {
  return new Promise((resolve, reject) => {
    if (call.signal?.aborted === true) return reject(call.signal.reason);
    const child = spawn("git", ["-C", dir, ...PINNED, ...args], { env: { ...gitEnv(), ...call.env }, stdio: [call.input === undefined ? "ignore" : "pipe", "pipe", "pipe"], detached: true });
    // A git that ended early says why itself.
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(call.input);
    const out: Buffer[] = [];
    let size = 0;
    let said = "";
    let late = false;
    const kill = (): void => {
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        // Already gone.
      }
    };
    const timer = setTimeout(() => {
      late = true;
      kill();
    }, call.timeoutMs);
    call.signal?.addEventListener("abort", kill, { once: true });
    child.stdout!.on("data", (chunk: Buffer) => {
      if ((size += chunk.length) <= 8 * 1024 * 1024) out.push(chunk);
    });
    child.stderr!.on("data", (chunk: Buffer) => (said = `${said}${chunk.toString("utf8")}`.slice(-16_384)));
    const over = (): void => {
      clearTimeout(timer);
      call.signal?.removeEventListener("abort", kill);
    };
    child.on("error", (error) => {
      over();
      reject(new NetError("git failed", error.message));
    });
    child.on("close", (code) => {
      over();
      if (call.signal?.aborted === true) return reject(call.signal.reason);
      if (code === 0 && !late) return resolve(Buffer.concat(out).toString("utf8"));
      // A line may quote the address, password and all.
      const detail = (said.trim().split("\n").findLast((line) => /fatal|error/i.test(line)) ?? "").replace(/\/\/[^/@\s]+@/g, "//");
      reject(new NetError(late ? "the network could not reach it" : whyOf(said), detail));
    });
  });
}
