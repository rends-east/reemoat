export type Tone = "failed" | "request" | "plain";

const FAILED: ReadonlySet<string> = new Set(["task_failed", "quick_task_failed", "autopilot_paused"]);
const REQUEST: ReadonlySet<string> = new Set(["app_request", "agent_approval", "agent_question", "answer_awaited"]);

export function toneOf(kind: string | null): Tone {
  if (kind === null) return "plain";
  return FAILED.has(kind) ? "failed" : REQUEST.has(kind) ? "request" : "plain";
}

export const MORE_AT = "top-0.5! translate-y-0! [@media(pointer:coarse)]:top-1/2! [@media(pointer:coarse)]:-translate-y-1/2!";
