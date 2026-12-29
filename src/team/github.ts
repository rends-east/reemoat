import { chmod, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

import { parseGitVersion, runGit, type GitVersion } from "../git.js";

export interface GithubRunOptions {
  /** Inside the run's own folder; the run's end removes it. */
  folder: string;
  /** The agent's working folder, whose remotes are pointed at https. */
  cwd: string;
  /** The repositories the run may take, pointed at https as the folder's remotes are. */
  addresses?: readonly string[];
  /** The team server's answer to `runs/:r/github`. */
  ask: (signal: AbortSignal) => Promise<unknown>;
  /** Told of every key before it is written anywhere. */
  secret: (key: string) => void;
  /** What the agent's git would read, before this changes it. */
  env: NodeJS.ProcessEnv;
  signal: AbortSignal;
  clock?: () => number;
  everyMs?: number;
  onWarning?: (detail: string) => void;
}

interface Grant {
  token: string;
  expiresAt: number;
  repositories: string[];
}

interface Answer {
  bot: { name: string; email: string };
  grants: Grant[];
}

let found: Promise<GitVersion | null> | null = null;

/** The git the agent will find, read once a daemon; null where it cannot be read. */
export function gitVersion(): Promise<GitVersion | null> {
  return (found ??= runGit(["--version"], { dir: process.cwd(), timeoutMs: 5_000, maxBytes: 4096 }).then(
    (run) => parseGitVersion(run.stdout.toString("utf8")),
    () => null,
  ));
}

/** An older git does not read `GIT_CONFIG_GLOBAL`, which is all the sign-in hangs on. */
export function readsRunConfig(version: GitVersion | null): boolean {
  return version === null || version.major > 2 || (version.major === 2 && version.minor >= 32);
}

const LOOK_EVERY_MS = 30_000;
const EARLY_MS = 10 * 60_000;
const AGAIN_MS = 60_000;
const TRIES = 3;
const FIRST_MS = 20_000;
const TRY_MS = 10_000;
const PAUSE_MS = 500;
const GRANTS_MAX = 100;
const REPOSITORIES_MAX = 500;
/** gh looks in the system's keyring where it finds no key, which may hold the person's own. */
const NO_KEY = "no-key";
/** Names go into a git config and an address, so only what GitHub itself allows is taken. */
const REPOSITORY = /^(?!\.{1,2}\/)[A-Za-z0-9_.-]{1,100}\/(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/;
const KEY = /^[\x21-\x7e]{8,4096}$/;
const SAID = /^[^\p{Cc}<>]{1,200}$/u;
const REMOTE = /^(?:(?:https?|ssh|git):\/\/(?:[^/@]*@)?(?:ssh\.)?github\.com(?::\d+)?\/|(?:[^/@:]+@)?github\.com:\/?)([^/]+)\/([^/]+?)(\.git)?\/?$/i;

function read(value: unknown, secret: (key: string) => void): Answer {
  const said = value as { bot?: { name?: unknown; email?: unknown }; grants?: unknown } | null;
  const grants = Array.isArray(said?.grants) && said.grants.length <= GRANTS_MAX ? (said.grants as { token?: unknown; expiresAt?: unknown; repositories?: unknown }[]) : null;
  for (const one of grants ?? []) if (typeof one?.token === "string") secret(one.token);
  const { name, email } = said?.bot ?? {};
  const unread = (): never => {
    throw new Error("the team server's answer for GitHub was not to be read");
  };
  if (grants === null || typeof name !== "string" || typeof email !== "string" || !SAID.test(name) || !SAID.test(email)) return unread();
  return {
    bot: { name, email },
    grants: grants.map((one) => {
      const expiresAt = typeof one?.expiresAt === "string" ? Date.parse(one.expiresAt) : one?.expiresAt;
      const names = one?.repositories;
      if (typeof one?.token !== "string" || !KEY.test(one.token) || typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) return unread();
      if (!Array.isArray(names) || names.length > REPOSITORIES_MAX || !names.every((repo): repo is string => typeof repo === "string" && REPOSITORY.test(repo))) return unread();
      return { token: one.token, expiresAt, repositories: names };
    }),
  };
}

const shell = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`;
/** A quoted value or subsection of a git config. */
const quoted = (text: string): string => `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n")}"`;

/** A new file beside it, then renamed: a reader sees the old whole or the new whole. */
async function put(path: string, text: string, mode = 0o600): Promise<void> {
  const next = `${path}.new`;
  await rm(next, { force: true });
  await writeFile(next, text, { mode, flag: "wx" });
  await chmod(next, mode);
  await rename(next, path);
}

/** The files the person's git would have read as its global ones, in its order. */
function personal(env: NodeJS.ProcessEnv): string[] {
  const home = env["HOME"] ?? homedir();
  const own = env["GIT_CONFIG_GLOBAL"];
  const files = own !== undefined ? [own] : [join(env["XDG_CONFIG_HOME"] || join(home, ".config"), "git", "config"), join(home, ".gitconfig")];
  return files.filter((file) => file !== "" && existsSync(file)).map((file) => resolve(file));
}

/** The folder's remotes as they are spelled, `origin`'s first; none where it is no repository. */
async function remotes(cwd: string): Promise<string[]> {
  const run = await runGit(["config", "--null", "--get-regexp", "^remote\\..*\\.(url|pushurl)$"], { dir: cwd, timeoutMs: 5_000, maxBytes: 256 * 1024, okExitCodes: [1, 128] }).catch(() => null);
  const entries = (run?.stdout.toString("utf8") ?? "").split("\0").filter((entry) => entry.includes("\n"));
  const origin = (entry: string): number => (entry.startsWith("remote.origin.") ? 0 : 1);
  return entries.sort((a, b) => origin(a) - origin(b)).map((entry) => entry.slice(entry.indexOf("\n") + 1));
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const over = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", over);
      done();
    };
    const timer = setTimeout(over, ms);
    signal.addEventListener("abort", over, { once: true });
  });
}

/** A team run's keys to GitHub as the server's App, in the run's own folder and renewed while it lasts. */
export class RunGithub {
  /** By lower-cased name; `slot` is the grant's key file, null once no grant holds it. */
  private readonly held = new Map<string, { name: string; slot: number | null }>();
  private readonly over = new AbortController();
  private slots = 0;
  private expiresAt = Infinity;
  private notBefore = 0;
  private timer: NodeJS.Timeout | null = null;
  private renewing: Promise<void> | null = null;

  private constructor(
    private readonly options: GithubRunOptions,
    private readonly folder: string,
    private readonly remoteUrls: readonly string[],
    readonly bot: Answer["bot"],
    readonly repositories: readonly string[],
  ) {}

  /** Null where the run is granted nothing; throws where the server could not be had. */
  static async start(options: GithubRunOptions): Promise<RunGithub | null> {
    const answer = await RunGithub.first(options);
    const repositories = answer.grants.flatMap((grant) => grant.repositories);
    if (repositories.length === 0) return null;
    const folder = resolve(options.folder);
    await mkdir(join(folder, "gh"), { recursive: true, mode: 0o700 });
    const made = new RunGithub(options, folder, [...(options.addresses ?? []), ...(await remotes(options.cwd))], answer.bot, repositories);
    await put(join(folder, "gh", "config.yml"), 'version: "1"\n');
    await made.apply(answer);
    made.timer = setInterval(() => made.look(), options.everyMs ?? LOOK_EVERY_MS);
    made.timer.unref();
    return made;
  }

  private static async first(options: GithubRunOptions): Promise<Answer> {
    const deadline = Date.now() + FIRST_MS;
    for (let tried = 1; ; tried += 1) {
      const ms = Math.max(1, Math.min(TRY_MS, deadline - Date.now()));
      try {
        return read(await options.ask(AbortSignal.any([options.signal, AbortSignal.timeout(ms)])), options.secret);
      } catch (error) {
        if (tried >= TRIES || options.signal.aborted || Date.now() + PAUSE_MS >= deadline) throw error;
        await pause(PAUSE_MS, options.signal);
      }
    }
  }

  /** The https spelling of an address its keys open; null where they do not. */
  https(url: string): string | null {
    const found = REMOTE.exec(url);
    const one = found === null ? undefined : this.held.get(`${found[1]}/${found[2]}`.toLowerCase());
    return one === undefined || one.slot === null ? null : `https://github.com/${one.name}.git`;
  }

  get env(): Record<string, string> {
    return {
      GIT_CONFIG_GLOBAL: join(this.folder, "gitconfig"),
      GIT_TERMINAL_PROMPT: "0",
      GH_CONFIG_DIR: join(this.folder, "gh"),
      GH_PROMPT_DISABLED: "1",
      GH_TOKEN: "",
      GITHUB_TOKEN: "",
    };
  }

  /** For the agent's prompt. */
  get note(): string {
    return `git and gh are signed in to GitHub as ${this.bot.name} for: ${this.repositories.join(", ")}. Clone, push and open pull requests with them.`;
  }

  /** Nothing is written once this settles. */
  async close(): Promise<void> {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.over.abort();
    await this.renewing;
  }

  /** By the wall clock: a computer's sleep counts against a key's hour. */
  private look(): void {
    const now = (this.options.clock ?? Date.now)();
    if (this.renewing !== null || this.over.signal.aborted || now < this.expiresAt - EARLY_MS || now < this.notBefore) return;
    this.notBefore = now + AGAIN_MS;
    this.renewing = this.renew()
      .catch((error: unknown) => this.options.onWarning?.(`GitHub's keys were not renewed: ${error instanceof Error ? error.message : "unknown"}`))
      .finally(() => (this.renewing = null));
  }

  private async renew(): Promise<void> {
    const answer = read(await this.options.ask(AbortSignal.any([this.over.signal, AbortSignal.timeout(FIRST_MS)])), this.options.secret);
    if (!this.over.signal.aborted) await this.apply(answer);
  }

  private keyFile(slot: number): string {
    return join(this.folder, `token-${slot}`);
  }

  private async apply(answer: Answer): Promise<void> {
    const live = new Map<number, Grant>();
    const granted = new Set<string>();
    for (const grant of answer.grants) {
      if (grant.repositories.length === 0) continue;
      let slot = grant.repositories.map((name) => this.held.get(name.toLowerCase())?.slot).find((one) => typeof one === "number" && !live.has(one)) ?? null;
      const fresh = slot === null;
      slot ??= this.slots++;
      live.set(slot, grant);
      await put(this.keyFile(slot), grant.token);
      if (fresh) await this.helper(slot);
      for (const name of grant.repositories) {
        granted.add(name.toLowerCase());
        this.held.set(name.toLowerCase(), { name, slot });
      }
    }
    for (const [key, one] of this.held) if (!granted.has(key)) one.slot = null;
    for (let slot = 0; slot < this.slots; slot += 1) if (!live.has(slot)) await put(this.keyFile(slot), "");
    await put(join(this.folder, "gitconfig"), this.gitconfig());
    await this.hosts(live);
    // None left: there is nothing to renew.
    this.expiresAt = Math.min(Infinity, ...[...live.values()].map((grant) => grant.expiresAt));
  }

  private async helper(slot: number): Promise<void> {
    const script = `#!/bin/sh
[ "$1" = get ] || exit 0
key=$(cat ${shell(this.keyFile(slot))}) && [ -n "$key" ] || exit 0
printf 'username=x-access-token\\npassword=%s\\n' "$key"
`;
    await put(join(this.folder, `helper-${slot}`), script, 0o700);
  }

  private gitconfig(): string {
    const lines = personal(this.options.env).flatMap((file) => ["[include]", `\tpath = ${quoted(file)}`]);
    const rewrites = new Map<string, Set<string>>();
    // A rewrite replaces a prefix, so a spelling with no `.git` keeps none: else `O/N-other` would become `O/N.git-other`.
    const rewrite = (from: string, name: string): void => {
      const to = `https://github.com/${name}${from.endsWith(".git") ? ".git" : ""}`;
      rewrites.set(to, (rewrites.get(to) ?? new Set()).add(from));
    };
    for (const { name, slot } of this.held.values()) {
      for (const address of [`https://github.com/${name}`, `https://github.com/${name}.git`]) {
        lines.push(`[credential ${quoted(address)}]`, "\thelper =");
        if (slot !== null) lines.push(`\thelper = ${quoted(`!${shell(join(this.folder, `helper-${slot}`))}`)}`);
      }
      for (const from of [`git@github.com:${name}.git`, `ssh://git@github.com/${name}.git`, `https://github.com/${name}.git`]) rewrite(from, name);
    }
    for (const url of this.remoteUrls) {
      const found = REMOTE.exec(url);
      const one = found === null ? undefined : this.held.get(`${found[1]}/${found[2]}`.toLowerCase());
      if (one !== undefined) rewrite(url, one.name);
    }
    for (const [to, froms] of rewrites) {
      lines.push(`[url ${quoted(to)}]`, ...[...froms].flatMap((from) => [`\tinsteadOf = ${quoted(from)}`, `\tpushInsteadOf = ${quoted(from)}`]));
    }
    return `${lines.join("\n")}\n`;
  }

  /** gh holds one key: the one for the folder's own repository, else the first. */
  private async hosts(live: Map<number, Grant>): Promise<void> {
    const own = this.remoteUrls.flatMap((url) => {
      const found = REMOTE.exec(url);
      const slot = found === null ? null : this.held.get(`${found[1]}/${found[2]}`.toLowerCase())?.slot;
      return typeof slot === "number" ? [slot] : [];
    })[0];
    const key = (own === undefined ? undefined : live.get(own)?.token) ?? [...live.values()][0]?.token ?? NO_KEY;
    await put(join(this.folder, "gh", "hosts.yml"), `github.com:\n    oauth_token: ${JSON.stringify(key)}\n    user: x-access-token\n    git_protocol: https\n`);
  }
}
