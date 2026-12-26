export type Tone = "failed" | "request" | "plain";

const FAILED: ReadonlySet<string> = new Set(["task_failed", "quick_task_failed", "autopilot_paused"]);
const REQUEST: ReadonlySet<string> = new Set(["app_request", "agent_approval"]);

/** Red is for what failed, a stronger normal text with the brand dot for what waits for the person. */
export function toneOf(kind: string | null): Tone {
  if (kind === null) return "plain";
  return FAILED.has(kind) ? "failed" : REQUEST.has(kind) ? "request" : "plain";
}

/** The "…" stands where the time was, on its first line; a finger sees it always, so the row keeps its room. */
export const MORE_AT = "top-0.5! translate-y-0! [@media(pointer:coarse)]:top-1/2! [@media(pointer:coarse)]:-translate-y-1/2!";

/** The time gives its place to the "…" while it shows. */
export const TIME_YIELDS = "group-hover/row:opacity-0 group-focus-within/row:opacity-0 group-has-[[aria-expanded=true]]/row:opacity-0 [@media(pointer:coarse)]:opacity-100!";

export const FINGER_ROOM = "[@media(pointer:coarse)]:pr-11";
