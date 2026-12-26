import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile, readlink } from "node:fs/promises";

/** A listening TCP port of a process of the daemon's own user. */
export interface Listener {
  pid: number;
  /** Its process group. */
  group: number;
  port: number;
  cwd: string;
  command: string;
}

export type Look = () => Promise<Listener[]>;

const run = (file: string, args: string[]): Promise<string> =>
  new Promise((resolve) => {
    // lsof exits 1 where it found less than asked, with what it found on stdout; absent, it says nothing.
    execFile(file, args, { timeout: 10_000, maxBuffer: 8 * 1024 * 1024, env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", LC_CTYPE: "UTF-8" } }, (_error, stdout) => resolve(String(stdout)));
  });

async function mac(): Promise<Listener[]> {
  const lsof = existsSync("/usr/sbin/lsof") ? "/usr/sbin/lsof" : "lsof";
  const ports: { pid: number; command: string; port: number }[] = [];
  let pid = 0;
  let command = "";
  for (const line of (await run(lsof, ["-nP", "-iTCP", "-sTCP:LISTEN", "-a", "-u", String(process.getuid?.() ?? 0), "-F", "pcn"])).split("\n")) {
    const rest = line.slice(1);
    if (line[0] === "p") [pid, command] = [Number(rest), ""];
    else if (line[0] === "c") command = rest;
    else if (line[0] === "n") {
      const port = Number(rest.slice(rest.lastIndexOf(":") + 1));
      if (pid > 1 && port > 0 && !ports.some((one) => one.pid === pid && one.port === port)) ports.push({ pid, command, port });
    }
  }
  if (ports.length === 0) return [];
  const pids = [...new Set(ports.map((one) => one.pid))].join(",");
  const folders = new Map<number, string>();
  for (const line of (await run(lsof, ["-a", "-d", "cwd", "-p", pids, "-Fn"])).split("\n")) {
    if (line[0] === "p") pid = Number(line.slice(1));
    else if (line[0] === "n") folders.set(pid, line.slice(1));
  }
  const groups = new Map<number, number>();
  for (const line of (await run("/bin/ps", ["-o", "pid=,pgid=", "-p", pids])).split("\n")) {
    const [one, group] = line.trim().split(/\s+/).map(Number);
    if (one !== undefined && group !== undefined) groups.set(one, group);
  }
  return ports.flatMap((one) => {
    const cwd = folders.get(one.pid);
    return cwd === undefined ? [] : [{ ...one, cwd, group: groups.get(one.pid) ?? one.pid }];
  });
}

async function linux(): Promise<Listener[]> {
  const uid = String(process.getuid?.() ?? 0);
  const sockets = new Map<string, number>();
  for (const table of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    for (const line of (await readFile(table, "utf8").catch(() => "")).split("\n").slice(1)) {
      const [, local, , state, , , , owner, , inode] = line.trim().split(/\s+/);
      if (state === "0A" && owner === uid && local !== undefined && inode !== undefined) sockets.set(inode, parseInt(local.slice(local.lastIndexOf(":") + 1), 16));
    }
  }
  if (sockets.size === 0) return [];
  const out: Listener[] = [];
  for (const name of await readdir("/proc").catch(() => [])) {
    const pid = Number(name);
    if (!Number.isInteger(pid) || pid <= 1) continue;
    const ports = new Set<number>();
    for (const fd of await readdir(`/proc/${name}/fd`).catch(() => [])) {
      const inode = /^socket:\[(\d+)\]$/.exec(await readlink(`/proc/${name}/fd/${fd}`).catch(() => ""))?.[1];
      const port = inode === undefined ? undefined : sockets.get(inode);
      if (port !== undefined) ports.add(port);
    }
    if (ports.size === 0) continue;
    const cwd = await readlink(`/proc/${name}/cwd`).catch(() => null);
    const stat = await readFile(`/proc/${name}/stat`, "utf8").catch(() => "");
    // The name stands in brackets and may hold anything; the fields after it are counted from the last one.
    const group = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[2]) || pid;
    const command = stat.slice(stat.indexOf("(") + 1, stat.lastIndexOf(")"));
    if (cwd !== null) for (const port of ports) out.push({ pid, group, port, cwd, command });
  }
  return out;
}

export const lookFor = (platform: NodeJS.Platform): Look | null => (platform === "darwin" ? mac : platform === "linux" ? linux : null);
