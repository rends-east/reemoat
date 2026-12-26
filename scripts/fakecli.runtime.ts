import { spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";

import { runEnv, type AgentId, type AgentLaunchConfig } from "../src/acp/agents.js";
import { LocalRuntime } from "../src/runtime/local.js";
import type { AgentAvailability, AgentCliChoice, AgentProcess, RunLaunch } from "../src/runtime/types.js";

const PROGRAM = ["--import", import.meta.resolve("tsx"), fileURLToPath(new URL("./fakecli.ts", import.meta.url))];

function held(child: ChildProcessByStdio<Writable, Readable, Readable>): AgentProcess {
  const gone = (): boolean => child.exitCode !== null || child.signalCode !== null;
  return {
    stdin: child.stdin,
    stdout: child.stdout,
    stderr: child.stderr,
    handle: child.pid === undefined ? null : { kind: "local", pid: child.pid },
    onceStartError: (listener) => {
      child.once("error", listener);
      return () => child.off("error", listener);
    },
    onceExit: (listener) => {
      child.once("exit", listener);
      return () => child.off("exit", listener);
    },
    get hasExited() {
      return gone();
    },
    waitForExit: (timeoutMs) =>
      new Promise((resolve) => {
        if (gone()) return resolve(true);
        const onExit = (): void => {
          clearTimeout(timer);
          resolve(true);
        };
        const timer = setTimeout(() => {
          child.off("exit", onExit);
          resolve(false);
        }, timeoutMs);
        child.once("exit", onExit);
      }),
    endStdin: () => void child.stdin.end(),
    kill: async (signal) => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, signal);
      } catch {
        // The group is already gone.
        child.kill(signal);
      }
    },
  };
}

class FakeRuntime extends LocalRuntime {
  override describe(agent: AgentId): AgentLaunchConfig {
    return { id: agent, displayName: agent, command: process.execPath, args: PROGRAM, env: {}, authHint: "", inSessionCwd: false };
  }

  override async availability(): Promise<AgentAvailability[]> {
    return this.catalogue
      .harnessIds()
      .map((id) => ({ id, displayName: id, available: true, installable: false, loggedIn: true, hint: null, lastStartRefusal: null }));
  }

  override async agentCli(): Promise<AgentCliChoice | null> {
    return null;
  }

  override async launch(_agent: AgentId, _extra?: NodeJS.ProcessEnv, _routed?: boolean, _cwd?: string, run: RunLaunch | null = null): Promise<AgentProcess> {
    const child = spawn(process.execPath, [...PROGRAM, ...(run?.args ?? [])], { env: { ...process.env, ...runEnv(run?.env ?? {}) }, stdio: ["pipe", "pipe", "pipe"], detached: true });
    child.stdin.on("error", () => {});
    return held(child);
  }
}

export function fakeRuntime(): LocalRuntime {
  return new FakeRuntime();
}
