import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Git, type GitRunner } from "../folders/git.js";
import { lockRepository } from "../folders/lock.js";
import type { Address } from "./address.js";
import { asPartial, asWhole, exists, isPartial, offline } from "./checkout.js";
import { clearLocks } from "./locks.js";
import { net, NetError, quietEnv, type Why } from "./net.js";

const CLONE_MS = 30 * 60_000;
const FETCH_MS = 5 * 60_000;
const LOOK_MS = 60_000;
const UNUSED_MS = 30 * 24 * 60 * 60_000;
const HEADS = ["+refs/heads/*:refs/heads/*", "+refs/tags/*:refs/tags/*"];

export interface Kept {
  /** A bare mirror of the server's branches and tags. */
  path: string;
  /** Set where the server could not be asked: why, and when it last was. */
  stale: { why: Why; at: number } | null;
  /** It was cloned without old contents, which `fill` brings. */
  partial: boolean;
  /** What reaches the server with this run's keys. */
  env: Readonly<Record<string, string>>;
}

export interface Asked {
  env: Readonly<Record<string, string>>;
  signal: AbortSignal;
}

async function touch(path: string): Promise<void> {
  const now = new Date();
  await utimes(path, now, now).catch(() => writeFile(path, ""));
}

/** One clone a workspace and repository, which every copy is made from; one git at a time over each. */
export class Clones {
  constructor(
    private readonly root: string,
    private readonly git: Git,
    private readonly warn: (detail: string) => void,
    private readonly local: boolean,
    private readonly now: () => number,
    private readonly runner: GitRunner,
  ) {}

  /** The clone with what the server has now, held while `work` reads it. */
  async use<T>(workspace: string, address: Address, asked: Asked, work: (kept: Kept) => Promise<T>): Promise<T> {
    const home = join(this.root, createHash("sha256").update(`${workspace}\n${address.name}`).digest("hex").slice(0, 16));
    await mkdir(home, { recursive: true, mode: 0o700 });
    const unlock = await lockRepository(home, address.name, { holderMs: CLONE_MS + 5 * 60_000, totalMs: CLONE_MS + 10 * 60_000, signal: asked.signal });
    try {
      const path = join(home, "git");
      for (const name of await readdir(home)) if (name.startsWith("new-")) await rm(join(home, name), { recursive: true, force: true });
      if ((await exists(path)) && !(await this.readable(path))) {
        this.warn(`${address.name}: the clone kept here cannot be read, so it is moved aside and made anew`);
        await rename(path, join(home, `broken-${this.now()}`));
      }
      const env = await quietEnv(asked.env, this.local ? "https:http:ssh:git:file" : "https:http:ssh:git");
      let stale: Kept["stale"] = null;
      if (!(await exists(path))) {
        await this.make(home, path, address, env, asked.signal);
        await touch(join(home, "fetched"));
      } else {
        // The clone's lock is ours, so no git of ours is at work in it.
        await clearLocks(path, Infinity);
        try {
          const { head } = await this.look(home, address, env, asked.signal);
          const from = (await isPartial(this.git, path)) ? ["-c", `remote.origin.url=${address.url}`, "fetch", "--filter=blob:none"] : ["fetch"];
          await net(path, [...from, "--quiet", "--prune", "--no-recurse-submodules", "--no-tags", from.length === 1 ? address.url : "origin", ...HEADS], { env, signal: asked.signal, timeoutMs: FETCH_MS });
          if (head !== null) await this.git.run(path, ["--git-dir", path, "symbolic-ref", "HEAD", head]);
          await touch(join(home, "fetched"));
        } catch (error) {
          if (!(error instanceof NetError)) throw error;
          stale = { why: error.why, at: (await stat(join(home, "fetched")).catch(() => null))?.mtimeMs ?? 0 };
        }
      }
      await touch(join(home, "used"));
      return await work({ path, stale, env, partial: await isPartial(this.git, path) });
    } finally {
      unlock();
    }
  }

  private async look(dir: string, address: Address, env: Record<string, string>, signal: AbortSignal): Promise<{ head: string | null; long: boolean }> {
    const said = await net(dir, ["ls-remote", "--symref", address.url, "HEAD"], { env, signal, timeoutMs: LOOK_MS });
    return { head: /^ref: (refs\/heads\/\S+)\tHEAD$/m.exec(said)?.[1] ?? null, long: /^[0-9a-f]{64}\tHEAD$/m.test(said) };
  }

  /** Beside, and renamed when whole: one broken off is never taken for ready. */
  private async make(home: string, path: string, address: Address, env: Record<string, string>, signal: AbortSignal): Promise<void> {
    try {
      await this.clone(home, path, address, env, signal, true);
    } catch (error) {
      // A server may refuse the filter outright; any other trouble is the same without it.
      if (!(error instanceof NetError) || error.why !== "git failed") throw error;
      await this.clone(home, path, address, env, signal, false);
    }
  }

  private async clone(home: string, path: string, address: Address, env: Record<string, string>, signal: AbortSignal, partial: boolean): Promise<void> {
    const { head, long } = await this.look(home, address, env, signal);
    const next = join(home, `new-${randomUUID().slice(0, 8)}`);
    try {
      await this.git.run(home, ["init", "--quiet", "--bare", ...(long ? ["--object-format=sha256"] : []), next]);
      const fetch = ["fetch", "--quiet", "--no-recurse-submodules", "--no-tags"];
      if (partial) {
        await asPartial(this.git, next);
        // Copies fetch from here with the same filter.
        await this.git.run(next, ["--git-dir", next, "config", "uploadpack.allowFilter", "true"]);
        await net(next, ["-c", `remote.origin.url=${address.url}`, ...fetch, "--filter=blob:none", "origin", ...HEADS], { env, signal, timeoutMs: CLONE_MS });
        // A server that ignored the filter sent everything.
        if (!/^\?/m.test(await this.git.text(next, ["--git-dir", next, "rev-list", "--objects", "--all", "--missing=print"]))) await asWhole(this.git, next);
      } else {
        await net(next, [...fetch, address.url, ...HEADS], { env, signal, timeoutMs: CLONE_MS });
      }
      if (head !== null) await this.git.run(next, ["--git-dir", next, "symbolic-ref", "HEAD", head]);
      await rename(next, path);
    } finally {
      await rm(next, { recursive: true, force: true });
    }
  }

  private async readable(path: string): Promise<boolean> {
    // `--git-dir` throughout: a broken clone must not be answered for by a repository above it.
    try {
      const looking = new Git(offline(this.runner));
      const tips = await looking.text(path, ["--git-dir", path, "for-each-ref", "--count=20", "--format=%(objectname)"]);
      for (const tip of tips.split("\n").filter(Boolean)) await looking.run(path, ["--git-dir", path, "cat-file", "-e", tip]);
      await looking.run(path, ["--git-dir", path, "rev-parse", "--git-dir"]);
      return true;
    } catch {
      return false;
    }
  }

  /** A clone nobody used for 30 days goes; copies hold their objects by links of their own. Never throws. */
  async prune(): Promise<void> {
    for (const key of await readdir(this.root).catch(() => [])) {
      const home = join(this.root, key);
      try {
        const used = await stat(join(home, "used")).catch(() => null);
        if (used === null || this.now() - used.mtimeMs < UNUSED_MS) continue;
        const unlock = await lockRepository(home, "cleaning", { holderMs: 1_000, totalMs: 1_000 });
        try {
          // The lock's own file stays, so nobody waits on one that is gone.
          for (const name of await readdir(home)) if (name !== "reemoat") await rm(join(home, name), { recursive: true, force: true });
        } finally {
          unlock();
        }
      } catch (error) {
        this.warn(`${home}: not removed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}
