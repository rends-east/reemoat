import { clean } from "./refusal.js";

/** GitHub's API as far as it is used here: nothing is ever written to a repository. */

const ANSWER_BYTES = 10 * 1024 * 1024;
const WAIT_MS = 10_000;
const RESET_MAX_MS = 5 * 60_000;
const BODY_MAX = 64 * 1024;
const TEXT_MAX = 1_000;
const CERTIFICATE = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS/;

export type GitReason = "unreachable" | "untrusted_certificate" | "unauthorized" | "rate_limited" | "bad_answer" | "address_not_allowed";

/** Its words are all that is ever said of a call: no body, header or address. */
export class GitFailure extends Error {
  constructor(
    readonly reason: GitReason,
    readonly status = 0,
    /** How long a rate limit asks to be left alone. */
    readonly waitMs = 0,
  ) {
    super(reason === "bad_answer" ? `bad_answer ${status}` : reason);
  }
}

export interface Answer {
  /** Null where the answer is the one the tag names. */
  body: unknown;
  etag: string | null;
}

function limited(response: Response): GitFailure | null {
  if (response.status !== 403 && response.status !== 429) return null;
  const after = Number(response.headers.get("retry-after") ?? "");
  if (response.status === 403 && response.headers.get("x-ratelimit-remaining") !== "0" && !(after > 0)) return null;
  const reset = Number(response.headers.get("x-ratelimit-reset") ?? "");
  const wait = after > 0 ? after * 1_000 : reset > 0 ? reset * 1_000 - Date.now() : RESET_MAX_MS;
  return new GitFailure("rate_limited", response.status, Math.min(Math.max(wait, 1_000), RESET_MAX_MS));
}

async function read(response: Response): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for await (const chunk of response.body ?? []) {
    bytes += chunk.length;
    if (bytes > ANSWER_BYTES) throw new GitFailure("bad_answer", response.status);
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export interface Asking {
  etag?: string | null;
  ms?: number;
  method?: "POST" | "DELETE";
  body?: unknown;
  authorization?: string;
}

export async function ask(api: string, path: string, token: string | null, more: Asking = {}): Promise<Answer> {
  let response: Response;
  try {
    response = await fetch(`${api.replace(/\/+$/, "")}${path}`, {
      // What writes carries a secret of the app, which follows no redirect.
      ...(more.method === undefined ? {} : { method: more.method, redirect: "manual" as const }),
      ...(more.body === undefined ? {} : { body: JSON.stringify(more.body) }),
      headers: {
        accept: "application/vnd.github+json",
        "user-agent": "reemoat",
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        ...(more.authorization === undefined ? {} : { authorization: more.authorization }),
        ...(more.body === undefined ? {} : { "content-type": "application/json" }),
        ...(more.etag == null ? {} : { "if-none-match": more.etag }),
      },
      signal: AbortSignal.timeout(more.ms ?? WAIT_MS),
    });
  } catch (error) {
    const code = String((error as { cause?: { code?: unknown } }).cause?.code ?? "");
    throw new GitFailure(CERTIFICATE.test(code) ? "untrusted_certificate" : "unreachable");
  }
  const held = limited(response);
  const done = response.status === 200 || (more.method !== undefined && (response.status === 201 || response.status === 204));
  if (held !== null || !done) {
    await response.body?.cancel().catch(() => undefined);
    if (held !== null) throw held;
    if (response.status === 304) return { body: null, etag: more.etag ?? null };
    if (response.status === 401) throw new GitFailure("unauthorized", 401);
    throw new GitFailure("bad_answer", response.status);
  }
  if (response.status === 204) return { body: null, etag: null };
  try {
    return { body: await read(response), etag: response.headers.get("etag") };
  } catch (error) {
    if (error instanceof GitFailure) throw error;
    throw new GitFailure("bad_answer", response.status);
  }
}

export type Fields = Record<string, unknown>;
export const fields = (value: unknown): Fields => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : {});
export const items = (value: unknown): Fields[] => (Array.isArray(value) ? value.map(fields) : []);
export const word = (value: unknown, max = TEXT_MAX): string => (typeof value === "string" ? clean(value).slice(0, max) : "");

/** `owner/name`, or null for what is not one; it goes into a path as it is. */
export const repoName = (value: unknown): string | null =>
  typeof value === "string" && /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(value) && !/(^|\/)\.{1,2}(\/|$)/.test(value) ? value : null;

const moment = (value: unknown): number | null => {
  const read = typeof value === "string" ? Date.parse(value) : Number.NaN;
  return Number.isNaN(read) ? null : read;
};

const whole = (value: unknown): number | undefined => (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 2_147_483_647 ? value : undefined);

export type PullState = "open" | "draft" | "closed" | "merged";

export interface PullData {
  repo: string;
  number: number;
  title: string;
  body: string;
  state: PullState;
  url: string;
  branch: string;
  headSha: string;
  /** Null for a fork that is gone. */
  headRepo: string | null;
  author: string;
  /** The host says the author is the repository's owner, member or collaborator. */
  insider?: boolean;
  createdAt: number;
  updatedAt: number;
  mergedAt: number | null;
  closedAt: number | null;
  /** A list leaves the sizes out. */
  additions?: number;
  deletions?: number;
  changedFiles?: number;
}

/** A pull request as GitHub writes it, in a list, alone or in a delivery; null for what is not one. */
export function pullOf(value: unknown, repository: unknown): PullData | null {
  const one = fields(value);
  const head = fields(one["head"]);
  const repo = repoName(repository ?? fields(fields(one["base"])["repo"])["full_name"]);
  const number = whole(one["number"]);
  const updatedAt = moment(one["updated_at"]);
  const url = word(one["html_url"]);
  if (repo === null || number === undefined || number < 1 || updatedAt === null || !/^https?:\/\//.test(url)) return null;
  const mergedAt = moment(one["merged_at"]);
  const sizes = { additions: whole(one["additions"]), deletions: whole(one["deletions"]), changedFiles: whole(one["changed_files"]) };
  return {
    repo,
    number,
    title: word(one["title"]),
    body: word(one["body"], BODY_MAX),
    state: one["merged"] === true || mergedAt !== null ? "merged" : one["state"] === "closed" ? "closed" : one["draft"] === true ? "draft" : "open",
    url,
    branch: word(head["ref"]),
    headSha: word(head["sha"], 64),
    headRepo: repoName(fields(head["repo"])["full_name"]),
    author: word(fields(one["user"])["login"]),
    insider: ["OWNER", "MEMBER", "COLLABORATOR"].includes(word(one["author_association"])),
    createdAt: moment(one["created_at"]) ?? updatedAt,
    updatedAt,
    mergedAt,
    closedAt: moment(one["closed_at"]),
    ...(sizes.additions === undefined ? {} : { additions: sizes.additions }),
    ...(sizes.deletions === undefined ? {} : { deletions: sizes.deletions }),
    ...(sizes.changedFiles === undefined ? {} : { changedFiles: sizes.changedFiles }),
  };
}
