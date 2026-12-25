import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { FolderError } from "./errors.js";

const RETRY_MS = 25;

/** One hold a name in this process, waiters in turn. */
export class Holds {
  private readonly held = new Map<string, { by: string | null; waiters: ((by: string | null) => void)[] }>();

  take(key: string, by: string | null, signal: AbortSignal, onWait: (by: string | null) => void): Promise<() => void> {
    if (signal.aborted) return Promise.reject(signal.reason);
    const release = (): (() => void) => {
      let done = false;
      return () => {
        if (done) return;
        done = true;
        const entry = this.held.get(key)!;
        const next = entry.waiters.shift();
        if (next === undefined) this.held.delete(key);
        else next(null);
      };
    };
    const entry = this.held.get(key);
    if (entry === undefined) {
      this.held.set(key, { by, waiters: [] });
      return Promise.resolve(release());
    }
    onWait(entry.by);
    return new Promise((resolve, reject) => {
      const mine = (): void => {
        signal.removeEventListener("abort", leave);
        this.held.get(key)!.by = by;
        resolve(release());
      };
      const leave = (): void => {
        entry.waiters.splice(entry.waiters.indexOf(mine), 1);
        reject(signal.reason);
      };
      signal.addEventListener("abort", leave, { once: true });
      entry.waiters.push(mine);
    });
  }
}

export interface RepositoryWait {
  holderMs: number;
  totalMs: number;
  signal?: AbortSignal;
  onWait?: (by: string | null) => void;
}

/** An exclusive transaction is a lock between processes that the system drops when its holder dies. */
export async function lockRepository(commonDir: string, by: string, wait: RepositoryWait): Promise<() => void> {
  const dir = join(commonDir, "reemoat");
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "lock.sqlite"), { timeout: 0 });
  const holderFile = join(dir, "lock.holder");
  const started = Date.now();
  let holder: string | null = null;
  let since = started;
  let told = false;
  for (;;) {
    try {
      db.exec("BEGIN EXCLUSIVE");
      break;
    } catch (error) {
      if (!/locked|busy/i.test(error instanceof Error ? error.message : "")) {
        db.close();
        throw error;
      }
    }
    let now: string | null = null;
    try {
      now = readFileSync(holderFile, "utf8") || null;
    } catch {
      // Between a holder taking the lock and writing its name.
    }
    if (now !== holder) [holder, since] = [now, Date.now()];
    const name = holder?.split("\n")[0] ?? null;
    if (!told) wait.onWait?.(name);
    told = true;
    if (wait.signal?.aborted === true) {
      db.close();
      throw wait.signal.reason;
    }
    if (Date.now() - since > wait.holderMs || Date.now() - started > wait.totalMs) {
      db.close();
      throw new FolderError("folder_busy", `the repository is still held${name === null ? "" : ` by ${name}`}`);
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS * (1 + Math.random())));
  }
  // The second line tells two holds by one name apart, so each gets its own waiting time.
  writeFileSync(holderFile, `${by}\n${process.pid} ${Date.now()} ${Math.random()}`);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    try {
      db.exec("ROLLBACK");
    } finally {
      db.close();
    }
  };
}
