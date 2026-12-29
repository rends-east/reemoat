/** The pure side of the Git pages: verdicts, words and what a form sends. */
import { ApiError, errorText } from "../../http";
import type { AgentsAs, AutoComplete, Connections, Installations, ListedRepo, Provider, Pull, Repo, ResourceBody } from "./types";

export type Tone = "good" | "bad" | "warn" | "quiet" | "done";

export interface Verdict {
  words: string;
  tone: Tone;
}

const REASONS = 3;

/** The one thing said of a pull request: the first that fits. */
export function verdict(pull: Pick<Pull, "state" | "checks" | "mergeable" | "mergeState">): Verdict | null {
  const { state, checks, mergeable, mergeState } = pull;
  if (state === "merged") return { words: "Merged", tone: "done" };
  if (state === "closed") return { words: "Closed without merging", tone: "quiet" };
  const conflict = mergeable === "conflicting" || mergeState === "dirty";
  if (checks.conclusion === "failed") {
    const reasons = [...(conflict ? ["merge conflict"] : []), ...checks.failedNames];
    const shown = reasons.slice(0, REASONS).join(", ");
    const more = reasons.length > REASONS ? `, +${reasons.length - REASONS}` : "";
    return { words: `${checks.failed} ${checks.failed === 1 ? "check" : "checks"} failed${shown === "" ? "" : `: ${shown}${more}`}`, tone: "bad" };
  }
  if (conflict) return { words: "Has merge conflicts", tone: "bad" };
  if (checks.conclusion === "pending") return { words: `Checks running: ${checks.passed + checks.failed} of ${checks.total} done`, tone: "warn" };
  if (mergeState === "behind") return { words: "Behind the base branch", tone: "warn" };
  if (mergeState === "blocked") return { words: "Merging is blocked by branch rules", tone: "warn" };
  if (state === "draft" || mergeState === "draft") return { words: "Draft", tone: "quiet" };
  if (mergeState === "clean" || mergeState === "has_hooks") return { words: "Ready to merge", tone: "good" };
  if (checks.conclusion === "passed") return { words: "Checks passed", tone: "good" };
  if (checks.available && checks.total === 0) return { words: "No checks", tone: "quiet" };
  return null;
}

/** The server says only that the snapshot is older than half an hour, not by how much. */
export const staleWords = (pull: Pick<Pull, "checks">): string | null => (pull.checks.stale ? "checked over 30 min ago" : null);

export function sizeWords(pull: Pick<Pull, "additions" | "deletions" | "changedFiles">): string | null {
  const added = pull.additions ?? 0;
  const removed = pull.deletions ?? 0;
  const files = pull.changedFiles ?? 0;
  if (added === 0 && removed === 0 && files === 0) return null;
  return `+${added} −${removed} in ${files} ${files === 1 ? "file" : "files"}`;
}

/** Only an http or https address is drawn as a link. */
export function webUrl(value: string): string | null {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

export const PROVIDER_NAME: Record<Provider, string> = { github: "GitHub", gitlab: "GitLab", gitea: "Gitea", forgejo: "Forgejo" };
export const providerName = (provider: string): string => PROVIDER_NAME[provider as Provider] ?? "The server";

/** A summary pair says no provider, so GitLab's is known by its address. */
export const isMergeRequest = (pull: { provider?: string; url: string }): boolean => pull.provider === "gitlab" || /\/-\/merge_requests\/\d+/.test(pull.url);
export const pullNoun = (merge: boolean): string => (merge ? "merge request" : "pull request");
export const pullNumber = (merge: boolean, number: number): string => `${merge ? "!" : "#"}${number}`;
export const blockTitle = (pulls: readonly { provider?: string; url: string }[]): string => (pulls.length > 0 && pulls.every(isMergeRequest) ? "Merge requests" : "Pull requests");

/** The line about what merging does, and the pull request worth taking off the task. */
export function autoLine(said: AutoComplete, pulls: readonly Pull[], status: (id: string) => string): { words: string | null; unlink: Pull | null } {
  const target = said.targetStatus === null ? "" : status(said.targetStatus);
  const closedOnes = pulls.filter((one) => one.state === "closed");
  const unlink = (said.state === "not_merged" || said.state === "issue_disabled") && closedOnes.length === 1 ? closedOnes[0]! : null;
  const noun = pullNoun(pulls.length > 0 && pulls.every(isMergeRequest));
  const words =
    said.state === "waiting"
      ? `Moves to ${target} when every ${noun} is merged.`
      : said.state === "not_merged"
        ? `A ${noun} was closed without merging, so the task does not move to ${target}.`
        : said.state === "all_merged"
          ? `Every ${noun} is merged.`
          : said.state === "issue_disabled"
            ? "Merging does not move this task."
            : said.state === "not_in_workflow"
              ? "No move will happen: this project's process has no such status."
              : null;
  return { words, unlink };
}

/** Whether the task's own switch means anything. */
export const switchShown = (said: AutoComplete): boolean => said.targetStatus !== null && said.state !== "none" && said.state !== "terminal";

export interface HookSetup {
  where: string;
  secretName: string;
  events: readonly string[];
}

const GITEA_HOOK = (name: string): HookSetup => ({
  where: `Add a webhook in ${name}, in a repository's or an organisation's settings, of the ${name} kind, with method POST and content type application/json. Choose custom events and tick these.`,
  secretName: "Secret",
  events: ["Pull request", "Status"],
});

export const HOOKS: Record<Provider, HookSetup> = {
  github: {
    where: "Add a webhook at GitHub with content type application/json and these events.",
    secretName: "Secret",
    events: ["Pull requests", "Check suites", "Check runs", "Statuses", "Workflow runs"],
  },
  gitlab: {
    where: "Add a webhook in GitLab, in a project's or a group's settings under Webhooks. Put the secret in Secret token and tick these.",
    secretName: "Secret token",
    events: ["Merge request events", "Pipeline events"],
  },
  gitea: GITEA_HOOK("Gitea"),
  forgejo: GITEA_HOOK("Forgejo"),
};

export const hookOf = (provider: string): HookSetup => HOOKS[provider as Provider] ?? HOOKS.github;

export const hookAddress = (origin: string, path: string): string => `${origin}${path}`;

/** The last delivery of a webhook; the server is read by the clock with or without one. */
export const deliveryWords = (connection: { lastDeliveryAt: number | null }, ago: (at: number) => string): string => (connection.lastDeliveryAt === null ? "Not yet" : ago(connection.lastDeliveryAt));

export const NOT_ALLOWED = "This server does not reach that address yet.";
export const ASK_ADMIN = "An admin of this server allows it under Server settings.";
export const ADDRESS_REFUSED = `${NOT_ALLOWED} ${ASK_ADMIN}`;

export function problemWords(problem: string, provider = "github"): string {
  const name = providerName(provider);
  if (problem === "secret_unreadable") return "The stored key cannot be read. Connect again with a token.";
  if (problem === "unauthorized") return `${name} refused the token. Connect again with a new one.`;
  if (problem === "rate_limited") return `${name} is limiting requests. Checking resumes by itself.`;
  if (problem === "too_many_repos") return "Too many repositories: only the first 100 are watched.";
  if (problem === "unreachable") return `${name} could not be reached.`;
  if (problem === "untrusted_certificate") return "The server's certificate is not trusted.";
  if (problem === "address_not_allowed") return ADDRESS_REFUSED;
  const answered = /^bad_answer (\d+)$/.exec(problem);
  if (answered !== null) return answered[1] === "404" ? `${name} does not show a listed repository to this token.` : `${name} answered with an error (${answered[1]}).`;
  return problem;
}

export const NOT_CONFIGURED = "This server cannot keep a key yet. Its operator has to set REEMOAT_TEAM_SECRET_KEY and restart it.";

const REFUSALS: Record<string, string> = {
  git_not_configured: NOT_CONFIGURED,
  address_not_allowed: ADDRESS_REFUSED,
  instance_exists: "Another connection is to that host already.",
  pull_not_seen: "No account here sees it. Add its repository under Settings › Code.",
  github_not_configured: "GitHub is not set up on this server.",
  github_browse_not_configured: "This server cannot list an installation's repositories.",
  untrusted_certificate: "The server's certificate is not trusted.",
  too_many_connections: "This workspace has as many connections as it can.",
  rate_limited: "Too many tries. Wait a minute.",
  resource_exists: "The project has that repository already.",
  repo_listed: "That repository is listed already.",
  bad_merge_status: "A merge cannot move a task to that status.",
  github_app_exists: "This server has a GitHub App already.",
  github_app_from_settings: "This GitHub App is set by the server's variables.",
  public_url_missing: "This server does not know its own address. Its operator has to set REEMOAT_TEAM_PUBLIC_URL.",
  bad_organization: "That is not the name of an organisation.",
};

export function refusalWords(cause: unknown, provider = "github"): string {
  if (!ApiError.isApiError(cause)) return errorText(cause);
  const name = providerName(provider);
  if (cause.code === "token_refused") return `${name} refused that token.`;
  if (cause.code === "unreachable") return `${name} could not be reached.`;
  return REFUSALS[cause.code] ?? errorText(cause);
}

export function tokenHint(provider: Provider): string {
  if (provider === "github") return "Made at GitHub under Settings › Developer settings, with read access to pull requests, checks, commit statuses and metadata.";
  if (provider === "gitlab") return "Made in GitLab under Preferences › Access tokens, with the read_api scope.";
  return `Made in ${PROVIDER_NAME[provider]} under Settings › Applications, with read access to user and repository.`;
}

/** A server's address as typed; a string says what is wrong. */
export function addressOf(typed: string): { url: string } | { error: string } {
  const text = typed.trim();
  if (text === "") return { error: "Enter the server's address." };
  const parsed = webUrl(text);
  if (parsed === null || /[?#\s]/.test(text) || new URL(parsed).username !== "" || new URL(parsed).password !== "") return { error: "An http or https address with no user, query or fragment." };
  return { url: text };
}

export function linkRefusal(cause: unknown): string {
  if (!ApiError.isApiError(cause)) return errorText(cause);
  if (cause.code === "pull_not_seen" || cause.status === 404) return "No account here sees it. Add its repository under Settings › Code.";
  if (cause.status === 400) return "That is not the address of a pull request or merge request known here.";
  return refusalWords(cause);
}

/** A token is one word of printable characters; a string says what is wrong. */
export function tokenOf(typed: string): { token: string } | { error: string } {
  const token = typed.trim();
  if (token === "") return { error: "Paste a token." };
  return /^[\x21-\x7e]{1,1000}$/.test(token) ? { token } : { error: "That is not a token." };
}

const lines = (typed: string): string[] => typed.split("\n").map((one) => one.trim()).filter((one) => one !== "");

export const SECRET_IN_ADDRESS = "The address must not hold a name and password.";

/** A name or password in an address; `git@host:path` and `ssh://git@` name only the login. */
function holdsSecret(url: string): boolean {
  if (!url.includes("://") || !URL.canParse(url)) return false;
  const { protocol, username, password } = new URL(url);
  return password !== "" || (protocol !== "ssh:" && username !== "");
}

/** An address as it is shown and kept: one stored before loses its name and password. */
export const bareUrl = (url: string): string => (/^https?:/i.test(url) ? url.replace(/^(https?:\/\/)[^/?#]*@/i, "$1") : url);

/** git's own rules for a name, as the server judges a branch, tag or commit. */
export const refProblem = (ref: string): string | null =>
  ref.length > 255 || /[\x00-\x20~^:?*[\\\x7f]|\.\.|@\{|\/\/|\/\.|\.lock(\/|$)/.test(ref) || /^[-/.]|[/.]$/.test(ref) || ref === "@" ? "Not a name git takes." : null;

const addressed = (url: string): string | null => {
  if (url === "") return "Enter the repository's address.";
  if (holdsSecret(url)) return SECRET_IN_ADDRESS;
  return /\s/.test(url) || !/^((https?|ssh|git):\/\/\S+\/\S+|([^@/\s]+@)?[^:/\s]+:(?!\/\/)\S+)$/.test(url) ? "An http, https or SSH address of a repository." : null;
};

export interface RepoDraft {
  url: string;
  description: string;
  paths: string;
}

export const repoDraft = (repo: Repo | null): RepoDraft => ({ url: repo?.url ?? "", description: repo?.description ?? "", paths: (repo?.sparsePaths ?? []).join("\n") });

/** The whole list with one added or replaced; a string says what is wrong. */
export function reposWith(list: readonly Repo[], at: number | null, draft: RepoDraft): Repo[] | string {
  const url = draft.url.trim();
  const bad = addressed(url);
  if (bad !== null) return bad;
  const key = repoKey(url) ?? url;
  if (list.some((one, index) => index !== at && (repoKey(one.url) ?? one.url) === key)) return "That repository is listed already.";
  if (at === null && list.length >= 100) return "A workspace lists at most 100 repositories.";
  const paths = lines(draft.paths);
  const repo: Repo = { url, ...(draft.description.trim() !== "" && { description: draft.description.trim() }), ...(paths.length > 0 && { sparsePaths: paths }) };
  const held = list.map((one) => ({ ...one, url: bareUrl(one.url) }));
  return at === null ? [...held, repo] : held.map((one, index) => (index === at ? repo : one));
}

export interface ResourceDraft {
  url: string;
  label: string;
  ref: string;
  defaultBranch: string;
  paths: string;
}

export const resourceDraft = (held: { url: string; label: string | null; ref: string | null; defaultBranch: string | null; sparsePaths: string[] | null } | null): ResourceDraft => ({
  url: held?.url ?? "",
  label: held?.label ?? "",
  ref: held?.ref ?? "",
  defaultBranch: held?.defaultBranch ?? "",
  paths: (held?.sparsePaths ?? []).join("\n"),
});

export function resourceBody(draft: ResourceDraft): ResourceBody | string {
  const url = draft.url.trim();
  const bad = addressed(url);
  if (bad !== null) return bad;
  const word = (value: string): string | null => value.trim() || null;
  const paths = lines(draft.paths);
  return { type: "repo", url, label: word(draft.label), ref: word(draft.ref), defaultBranch: word(draft.defaultBranch), sparsePaths: paths.length > 0 ? paths : null };
}

/** A repository by host and path, as the server compares them. */
export function repoKey(url: string): string | null {
  const short = /^(?:[^@/\s]+@)?([^:/\s]+):(?!\/\/)(\S+)$/.exec(url);
  let host: string;
  let path: string;
  if (short !== null) [host, path] = [short[1]!, short[2]!];
  else {
    try {
      const parsed = new URL(url);
      [host, path] = [parsed.hostname, parsed.pathname];
    } catch {
      return null;
    }
  }
  const repo = path.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "");
  return host === "" || repo === "" ? null : `${host}/${repo}`.toLowerCase();
}

export const listedKeys = (list: readonly Repo[]): Set<string> => new Set(list.flatMap((one) => repoKey(one.url) ?? []));

export const addressFor = (repo: { htmlUrl: string; cloneUrl: string; sshUrl: string }): string => repo.htmlUrl || repo.cloneUrl || repo.sshUrl;

/** The list with the picked ones it lacks; a string says what is wrong. */
export function reposAdded(list: readonly Repo[], picked: readonly { htmlUrl: string; cloneUrl: string; sshUrl: string; description: string }[]): Repo[] | string {
  const held = listedKeys(list);
  const next = [...list];
  for (const one of picked) {
    const url = addressFor(one);
    const key = repoKey(url);
    if (key === null || held.has(key)) continue;
    held.add(key);
    next.push({ url, ...(one.description !== "" && { description: one.description.slice(0, 2000) }) });
  }
  return next.length > 100 ? `A workspace lists at most 100 repositories; this would make ${next.length}.` : next;
}

const PERMISSIONS: Record<string, string> = { contents: "Contents", metadata: "Metadata", pull_requests: "Pull requests", checks: "Checks", statuses: "Commit statuses" };
export const permissionWords = (missing: readonly string[]): string => missing.map((one) => PERMISSIONS[one] ?? one).join(", ");

const WRITES = ["contents", "pull_requests"];

/** An installation's missing permissions: a write one that waits for the account's approval, apart from the reading ones. */
export function lacking(missing: readonly string[], agents: { as: AgentsAs; appLacks: readonly string[] } | undefined): { waits: boolean; reading: string[] } {
  const waited = (one: string): boolean => agents?.as === "app" && WRITES.includes(one) && !agents.appLacks.includes(one);
  const reading = missing.filter((one) => !waited(one));
  return { waits: reading.length < missing.length, reading };
}

export const WAITS_APPROVAL = "Waits for approval on GitHub";
/** In GitHub's own names, so that a person finds them in its long list of permissions. */
export const appNeeds = (lacks: readonly string[]): string => `The App needs “Read and write” for ${lacks.map((one) => PERMISSIONS[one] ?? one).join(" and ")}`;

export const hostOf = (url: string): string => url.replace(/^https?:\/\//, "").replace(/\/+$/, "");

/** `GitHub · rends-east`, `Gitea · git.home.lan`: GitHub is told by the account, another server by its host. */
export const accountTitle = (provider: string, account: string, host: string): string => `${providerName(provider)} · ${provider === "github" ? account : host}`;

/** Where an account is, under its name. */
export const accountHost = (provider: string, instanceUrl: string): string => (provider === "github" ? "GitHub" : `${providerName(provider)} · ${hostOf(instanceUrl)}`);

export function repoLine(one: Pick<ListedRepo, "state" | "host" | "provider" | "source">): { words: string; danger: boolean } {
  const { source } = one;
  if (source === null || one.state === "none") return { words: `No account for ${one.host}`, danger: false };
  if (one.state === "unseen") return { words: `${source.account} does not see it`, danger: true };
  if (one.state === "failing") return { words: `${source.account} is not working`, danger: true };
  return { words: accountTitle(one.provider ?? "github", source.account, one.host), danger: false };
}

/** `owner/name` of an address, its case kept; the address itself where it says neither. */
export function repoName(url: string): string {
  const short = /^(?:[^@/\s]+@)?[^:/\s]+:(?!\/\/)(\S+)$/.exec(url);
  const path = short !== null ? short[1]! : URL.canParse(url) ? new URL(url).pathname : "";
  const name = path.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "");
  return name === "" ? bareUrl(url) : name;
}

/** What was typed into the search is an address, not words to look for. */
export const looksLikeAddress = (typed: string): boolean => /^(https?:\/\/|ssh:\/\/|[\w.-]+@[\w.-]+:)/i.test(typed.trim());

export const addressProblem = (url: string): string | null => addressed(url);

/** `host:port` as the list of private servers takes it. */
export function allowEntryOf(url: string): string | null {
  if (!URL.canParse(url)) return null;
  const parsed = new URL(url);
  return `${parsed.hostname}:${parsed.port === "" ? (parsed.protocol === "http:" ? 80 : 443) : parsed.port}`;
}

/** The example under the link's field: GitHub's where it is connected, else the connected server's. */
export function linkExample(installations: Installations | "failed" | null, connections: Connections | "failed" | null): string {
  const tokens = connections !== null && connections !== "failed" ? connections.connections : [];
  const github = (installations !== null && installations !== "failed" && installations.installations.length > 0) || tokens.some((one) => one.provider === "github");
  const other = github ? undefined : tokens[0];
  if (other === undefined) return "Like https://github.com/owner/repository/pull/12";
  const tail = other.provider === "gitlab" ? "-/merge_requests/12" : "pulls/12";
  return `Like ${other.instanceUrl.replace(/\/+$/, "")}/owner/repository/${tail}`;
}
