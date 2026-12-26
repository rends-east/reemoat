/** Why a run's agent failed, in the server's words. Fed only by error events, JSON-RPC errors and stop reasons, never by an answer. */

export type FailureReason =
  | "provider_auth"
  | "provider_quota"
  | "provider_overloaded"
  | "provider_network"
  | "context_overflow"
  | "model_unavailable"
  | "iteration_limit"
  | "api_invalid_request"
  | "agent_error";

const BY_KIND: Record<string, FailureReason> = {
  authentication_failed: "provider_auth",
  oauth_org_not_allowed: "provider_auth",
  account_on_hold: "provider_quota",
  billing_error: "provider_quota",
  overloaded: "provider_overloaded",
  model_not_found: "model_unavailable",
  max_output_tokens: "context_overflow",
  transport_lost: "provider_network",
  usageLimitExceeded: "provider_quota",
  sessionBudgetExceeded: "provider_quota",
  rateLimitExceeded: "provider_overloaded",
  serverOverloaded: "provider_overloaded",
  contextWindowExceeded: "context_overflow",
  unauthorized: "provider_auth",
  httpConnectionFailed: "provider_network",
  responseStreamConnectionFailed: "provider_network",
  responseStreamDisconnected: "provider_network",
  responseTooManyFailedAttempts: "provider_network",
};

/** A status only where it is written as one, so a number in a sentence is not read. */
const status = (codes: string): RegExp => new RegExp(`(?:^|(?:api error|http(?:/[\\d.]+)?|status(?: code)?|error)[\\s:=]*)(?:${codes})\\b`, "i");

/** First match wins: what names the cause stands above what only names a status. */
const BY_TEXT: readonly [RegExp, FailureReason][] = [
  [/prompt is too long|context[_ ]length[_ ]exceeded|maximum context length|context window|input is too long|too many (input )?tokens/i, "context_overflow"],
  [/usage limit|quota|credit balance|insufficient[_ ]funds|billing|limit reached.{0,40}resets|out of credits/i, "provider_quota"],
  [/does not have access|invalid (x-)?api[- ]key|incorrect api key|authentication[_ ](failed|error|required)|unauthorized|please run \/login|not logged in|oauth token/i, "provider_auth"],
  [status("401|403"), "provider_auth"],
  [/model_not_found|unknown model|invalid model|model\b.{0,80}\b(not found|does not exist|not available|unavailable|not supported)/i, "model_unavailable"],
  [/overloaded|rate[_ -]?limit|too many requests|service unavailable|bad gateway/i, "provider_overloaded"],
  [status("429|502|503|504|529"), "provider_overloaded"],
  [/connection error|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ENETUNREACH|fetch failed|socket hang up|network error|stream disconnected|request timed out/i, "provider_network"],
  [/invalid_request_error/i, "api_invalid_request"],
  [status("400"), "api_invalid_request"],
];

type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields => (typeof value === "object" && value !== null ? (value as Fields) : {});

/** A failure the agent typed itself: the category says which kind, the words only where it covers several. */
function byCategory(failure: Fields, read: FailureReason | undefined): FailureReason | null {
  const retried = Array.isArray(failure["actions"]) && failure["actions"].includes("retry");
  switch (failure["category"]) {
    case "access":
      return "provider_auth";
    case "connection":
      return "provider_network";
    case "limit":
      return read ?? (retried ? "provider_overloaded" : "provider_quota");
    case "service":
      return read ?? "provider_overloaded";
    case "request":
      return read ?? "api_invalid_request";
    default:
      return null;
  }
}

/** `error` is what an error event or a thrown JSON-RPC error carries: `{code, data}`. */
export function failureReason(said: { text: string; error?: unknown; stopReason?: string }): FailureReason {
  if (said.stopReason === "max_turn_requests") return "iteration_limit";
  const error = fields(said.error);
  const data = fields(error["data"]);
  const codex = data["codexErrorInfo"];
  const nested = typeof codex === "string" ? codex : Object.keys(fields(codex))[0];
  const http = fields(Object.values(fields(codex))[0])["httpStatusCode"] ?? data["status"] ?? data["statusCode"];
  const kind = typeof data["errorKind"] === "string" ? data["errorKind"] : nested;
  const text = [said.text, ...["message", "details", "error"].map((key) => data[key]), typeof error["data"] === "string" ? error["data"] : null, typeof http === "number" ? `status ${http}` : null]
    .filter((part): part is string => typeof part === "string")
    .join("\n");
  const read = BY_TEXT.find(([pattern]) => text.split("\n").some((line) => pattern.test(line)))?.[1];
  const typed = byCategory(fields(data["sessionFailure"]), read);
  if (typed !== null) return typed;
  // A connection that was refused with a status is that status's failure, not the network's.
  if (kind !== undefined && BY_KIND[kind] === "provider_network" && read !== undefined) return read;
  if (kind !== undefined && Object.hasOwn(BY_KIND, kind)) return BY_KIND[kind]!;
  if (kind === "rate_limit") return read === "provider_quota" ? read : "provider_overloaded";
  if (kind === "invalid_request" || kind === "badRequest") return read === "context_overflow" || read === "model_unavailable" ? read : "api_invalid_request";
  if (read !== undefined) return read;
  // What JSON-RPC itself answers where an agent wants a sign-in.
  return error["code"] === -32000 && /auth/i.test(text) ? "provider_auth" : "agent_error";
}
