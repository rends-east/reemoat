import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, constants, openSync } from "node:fs";
import { open } from "node:fs/promises";
import { createServer } from "node:net";

/** The shell a launch runs in, its group, its ports and its log. */

export const PORTS = 10;
const LOG_MAX = 8 * 1024 * 1024;
const LOG_KEPT = 6 * 1024 * 1024;

/** A group of its own, writing straight to the file, so it goes on writing when this daemon is gone. */
export function shell(command: string, cwd: string, env: NodeJS.ProcessEnv, log: string): ChildProcess {
  const out = openSync(log, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT, 0o600);
  try {
    const child = spawn("sh", ["-c", command], { cwd, env, detached: true, stdio: ["ignore", out, out] });
    // Unheard, a shell that could not be spawned ends the daemon.
    child.on("error", () => {});
    child.unref();
    return child;
  } finally {
    closeSync(out);
  }
}

export function groupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function signalGroup(pid: number, signal: NodeJS.Signals): void {
  if (pid <= 1) return;
  try {
    process.kill(-pid, signal);
  } catch {
    // Already gone.
  }
}

function free(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", (error: NodeJS.ErrnoException) => resolve(error.code === "EADDRNOTAVAIL" || error.code === "EAFNOSUPPORT"));
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)));
  });
}

/** The first of ten ports in a row that are free now and none of `taken`; null where none was found. */
export async function freePorts(range: readonly [number, number], taken: readonly number[]): Promise<number | null> {
  const [low, high] = range;
  const places = high - low + 2 - PORTS;
  if (places < 1) return null;
  const from = Math.floor(Math.random() * places);
  for (let n = 0; n < Math.min(places, 200); n += 1) {
    const first = low + ((from + n * PORTS) % places);
    if (taken.some((one) => Math.abs(one - first) < PORTS)) continue;
    let all = true;
    for (let port = first; all && port < first + PORTS; port += 1) {
      for (const host of ["0.0.0.0", "127.0.0.1", "::1"]) all = all && (await free(port, host));
    }
    if (all) return first;
  }
  return null;
}

/** The last `bytes` of a file; empty where it cannot be read. */
export async function tail(path: string, bytes: number): Promise<string> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW).catch(() => null);
  if (handle === null) return "";
  try {
    const { size } = await handle.stat();
    const held = Buffer.alloc(Math.min(size, bytes));
    const { bytesRead } = await handle.read(held, 0, held.length, size - held.length);
    return held.subarray(0, bytesRead).toString("utf8");
  } finally {
    await handle.close();
  }
}

/** Over the cap the head is dropped; the writer appends, so it carries on after what is kept. */
export async function trim(path: string, max = LOG_MAX, kept = LOG_KEPT): Promise<void> {
  const handle = await open(path, constants.O_RDWR | constants.O_NOFOLLOW).catch(() => null);
  if (handle === null) return;
  try {
    const { size } = await handle.stat();
    if (size <= max) return;
    const held = Buffer.alloc(kept);
    const { bytesRead } = await handle.read(held, 0, kept, size - kept);
    await handle.truncate(0);
    await handle.write(held, 0, bytesRead, 0);
  } finally {
    await handle.close();
  }
}
