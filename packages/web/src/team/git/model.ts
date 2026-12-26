/** The pure side of the Git pages: verdicts, words and what a form sends. */
import { ApiError, errorText } from "../../http";
import type { AutoComplete, Connection, Pull, Repo, ResourceBody } from "./types";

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

/** The line about what merging does, and the pull request worth taking off the task. */
export function autoLine(said: AutoComplete, pulls: readonly Pull[], status: (id: string) => string): { words: string | null; unlink: Pull | null } {
  const target = said.targetStatus === null ? "" : status(said.targetStatus);
  const closedOnes = pulls.filter((one) => one.state === "closed");
  const unlink = (said.state === "not_merged" || said.state === "issue_disabled") && closedOnes.length === 1 ? closedOnes[0]! : null;
  const words =
    said.state === "waiting"
      ? `Moves to ${target} when every pull request is merged.`
      : said.state === "not_merged"
        ? `A pull request was closed without merging, so the task does not move to ${target}.`
        : said.state === "all_merged"
          ? "Every pull request is merged."
          : said.state === "issue_disabled"
            ? "Merging does not move this task."
            : null;
  return { words, unlink };
}

/** Whether the task's own switch means anything. */
export const switchShown = (said: AutoComplete): boolean => said.targetStatus !== null && said.state !== "none" && said.state !== "terminal";

export const HOOK_EVENTS = ["Pull requests", "Check suites", "Check runs", "Statuses", "Workflow runs"] as const;

export const hookAddress = (origin: string, path: string): string => `${origin}${path}`;

const QUIET_MS = 24 * 3_600_000;

/** How news of a connection arrives. */
export function deliveryWords(connection: Pick<Connection, "lastDeliveryAt">, now: number, ago: (at: number) => string): string {
  const at = connection.lastDeliveryAt;
  if (at === null) return "No webhook delivery yet: asked every few minutes.";
  const when = ago(at);
  const last = `Last delivery ${when === "now" ? "just now" : when}`;
  return now - at > QUIET_MS ? `${last}. Nothing for a day, so it is asked every few minutes.` : `${last}.`;
}

export function problemWords(problem: string): string {
  if (problem === "secret_unreadable") return "The stored key cannot be read. Connect again with a token.";
  if (problem === "unauthorized") return "GitHub refused the token. Connect again with a new one.";
  if (problem === "rate_limited") return "GitHub is limiting requests. Checking resumes by itself.";
  if (problem === "too_many_repos") return "Too many repositories: only the first 100 are watched.";
  if (problem === "unreachable") return "GitHub could not be reached.";
  if (problem === "untrusted_certificate") return "The server's certificate is not trusted.";
  const answered = /^bad_answer (\d+)$/.exec(problem);
  if (answered !== null) return answered[1] === "404" ? "GitHub does not show a listed repository to this token." : `GitHub answered with an error (${answered[1]}).`;
  return problem;
}

export const NOT_CONFIGURED = "This server cannot keep a key yet. Its operator has to set REEMOAT_TEAM_SECRET_KEY and restart it.";

const REFUSALS: Record<string, string> = {
  git_not_configured: NOT_CONFIGURED,
  token_refused: "GitHub refused that token.",
  unreachable: "GitHub could not be reached.",
  untrusted_certificate: "The server's certificate is not trusted.",
  too_many_connections: "This workspace has as many connections as it can.",
  rate_limited: "Too many tries. Wait a minute.",
  resource_exists: "The project has that repository already.",
};

export const refusalWords = (cause: unknown): string => (ApiError.isApiError(cause) ? (REFUSALS[cause.code] ?? errorText(cause)) : errorText(cause));

export function linkRefusal(cause: unknown): string {
  if (!ApiError.isApiError(cause)) return errorText(cause);
  if (cause.status === 404) return "No such pull request can be read. Its repository has to be listed here, or be public.";
  if (cause.status === 400) return "That is not a pull request's address.";
  return refusalWords(cause);
}

/** A token is one word of printable characters; a string says what is wrong. */
export function tokenOf(typed: string): { token: string } | { error: string } {
  const token = typed.trim();
  if (token === "") return { error: "Paste a token." };
  return /^[\x21-\x7e]{1,1000}$/.test(token) ? { token } : { error: "That is not a token." };
}

const lines = (typed: string): string[] => typed.split("\n").map((one) => one.trim()).filter((one) => one !== "");

const addressed = (url: string): string | null => {
  if (url === "") return "Enter the repository's address.";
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
  if (list.some((one, index) => index !== at && one.url === url)) return "That repository is listed already.";
  if (at === null && list.length >= 100) return "A workspace lists at most 100 repositories.";
  const paths = lines(draft.paths);
  const repo: Repo = { url, ...(draft.description.trim() !== "" && { description: draft.description.trim() }), ...(paths.length > 0 && { sparsePaths: paths }) };
  return at === null ? [...list, repo] : list.map((one, index) => (index === at ? repo : one));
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
