import { execFile } from "node:child_process";

/** Read while the parent still lives: a child that left its group is reparented once it dies. */
export function descendants(root: number): Promise<number[]> {
  return new Promise((resolve) => {
    execFile("ps", ["-A", "-o", "pid=,ppid="], { timeout: 2_000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
      if (error !== null) return resolve([]);
      const children = new Map<number, number[]>();
      for (const line of stdout.split("\n")) {
        const [pid, parent] = line.trim().split(/\s+/).map(Number);
        if (pid === undefined || parent === undefined || !(pid > 1)) continue;
        children.set(parent, [...(children.get(parent) ?? []), pid]);
      }
      const found: number[] = [];
      const queue = [root];
      for (let at = 0; at < queue.length; at += 1) {
        for (const pid of children.get(queue[at]!) ?? []) {
          found.push(pid);
          queue.push(pid);
        }
      }
      resolve(found);
    });
  });
}

export function killPids(pids: readonly number[]): void {
  for (const pid of pids) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // Already gone.
    }
  }
}
