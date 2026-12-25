import { GitError, GIT_TIMEOUT_MUTATE_MS, hostGit, splitNul, textOf, type GitExec, type GitRun } from "../../git.js";

export type GitRunner = GitExec;

const MAX_BYTES = 64 * 1024 * 1024;

/** Over the person's own config: nothing of theirs runs, rewrites a line ending or answers for a conflict. */
const PINNED = [
  "core.hooksPath=/dev/null",
  "core.fsmonitor=false",
  "core.autocrlf=false",
  "core.safecrlf=false",
  "color.ui=false",
  "rerere.enabled=false",
  "submodule.recurse=false",
].flatMap((setting) => ["-c", setting]);

export interface Call {
  env?: Readonly<Record<string, string>>;
  ok?: readonly number[];
}

export class Git {
  constructor(private readonly runner: GitRunner = hostGit) {}

  run(dir: string, args: readonly string[], call: Call = {}): Promise<GitRun> {
    return this.runner.run([...PINNED, ...args], {
      dir,
      timeoutMs: GIT_TIMEOUT_MUTATE_MS,
      maxBytes: MAX_BYTES,
      ...(call.env === undefined ? {} : { env: call.env }),
      ...(call.ok === undefined ? {} : { okExitCodes: call.ok }),
    });
  }

  async text(dir: string, args: readonly string[], call: Call = {}): Promise<string> {
    return textOf(await this.run(dir, args, call));
  }

  async list(dir: string, args: readonly string[], call: Call = {}): Promise<Buffer[]> {
    return splitNul((await this.run(dir, args, call)).stdout);
  }

  /** Null where git answers that there is no such thing. */
  async find(dir: string, args: readonly string[]): Promise<string | null> {
    try {
      const found = await this.text(dir, args);
      return found.length === 0 ? null : found;
    } catch (error) {
      if (error instanceof GitError && error.code === "git_failed") return null;
      throw error;
    }
  }

  commitOf(dir: string, ref: string): Promise<string | null> {
    return this.find(dir, ["rev-parse", "--verify", "-q", `${ref}^{commit}`]);
  }

  async contains(dir: string, tip: string, ancestor: string): Promise<boolean> {
    return (await this.run(dir, ["merge-base", "--is-ancestor", ancestor, tip], { ok: [0, 1] })).exitCode === 0;
  }

  /** The zero id as `old` means the ref must not exist yet. */
  async setRef(dir: string, ref: string, to: string, old?: string): Promise<void> {
    await this.run(dir, ["update-ref", "--no-deref", ref, to, ...(old === undefined ? [] : [old])]);
  }

  async dropRef(dir: string, ref: string, old?: string): Promise<void> {
    await this.run(dir, ["update-ref", "--no-deref", "-d", ref, ...(old === undefined ? [] : [old])]);
  }

  /** The person's name where git has one; ours otherwise, since a commit needs somebody. */
  async identity(dir: string): Promise<Record<string, string>> {
    const name = (await this.find(dir, ["config", "user.name"])) ?? "reemoat";
    const email = (await this.find(dir, ["config", "user.email"])) ?? "reemoat@localhost";
    return { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email };
  }

  async commit(dir: string, tree: string, parents: readonly string[], message: string, sign = false): Promise<string> {
    const args = ["commit-tree", tree, ...parents.flatMap((parent) => ["-p", parent]), "-m", message, ...(sign ? ["-S"] : [])];
    return this.text(dir, args, { env: await this.identity(dir) });
  }
}

export const zeroId = (like: string): string => "0".repeat(like.length);
