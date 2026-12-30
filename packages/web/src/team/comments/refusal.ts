import { ApiError, errorText } from "../../http";

const WORDS: Record<string, string> = {
  file_taken: "One of the files cannot be attached any more. Remove it and add it again.",
  revision_conflict: "This comment was changed while you were editing it. Your text is kept: copy it, or cancel the edit to see the new one.",
  comment_deleted: "That comment was deleted meanwhile.",
  comment_author_required: "Only its author changes a comment.",
  guest_mention: "A guest cannot call an agent or everybody.",
  reply_not_allowed: "A run replies only to the comments it was given.",
  field_too_long: "That is too long to send.",
  idempotency_mismatch: "That send does not match the earlier one. Send it again.",
  bad_parent: "The comment you are replying to is gone.",
  project_access_blocked: "That agent has no access to this project.",
  invocation_not_allowed: "You may not start that agent.",
  agent_archived: "That agent is archived.",
  no_agent: "The task has no agent.",
  task_closed: "The task is closed, so its status was not changed.",
  comment_first: "Write the result in a comment first, then move it to review.",
  agent_runtime_required: "That agent’s machine was removed. Move the agent to another first.",
  run_stop_forbidden: "A run waiting here is not yours to replace. Whoever started it, the agent's owner or an admin can.",
};

/** A refusal of a comment or a retry, in words. */
export function refusalText(cause: unknown): string {
  return (ApiError.isApiError(cause) ? WORDS[cause.code] : undefined) ?? errorText(cause);
}
