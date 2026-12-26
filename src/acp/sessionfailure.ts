/** A failure an agent reports as data instead of as words of its answer, under the same vendor `_meta` as background tasks. */

import { AIR_CLIENT_CAPABILITY } from "./asynctasks.js";

export const AIR_SESSION_FAILURE_CAPABILITY = "sessionFailure";

const MAX_TITLE_CHARS = 2_000;
const MAX_FIELD_CHARS = 256;

/** Declared to codex alone: claude's adapter knows the key too, and says its failures as it did without it. */
export function airCapability(agent: string): typeof AIR_CLIENT_CAPABILITY {
  if (agent !== "codex") return AIR_CLIENT_CAPABILITY;
  const air = AIR_CLIENT_CAPABILITY.jetbrains.air;
  return { jetbrains: { air: { version: air.version, capabilities: [...air.capabilities, AIR_SESSION_FAILURE_CAPABILITY] } } };
}

export interface SessionFailure {
  id: string;
  category: string;
  /** `warning` is a retry in progress or a notice; `error` is a failure. */
  severity: "warning" | "error";
  title: string;
  actions: string[];
}

const fields = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});

export function readSessionFailure(meta: unknown): SessionFailure | null {
  const said = fields(fields(fields(fields(meta)["jetbrains"])["air"])[AIR_SESSION_FAILURE_CAPABILITY]);
  const { id, category, severity, title, details, actions } = said;
  if (typeof title !== "string" || (severity !== "warning" && severity !== "error")) return null;
  const whole = typeof details === "string" && details !== "" ? `${title}\n${details}` : title;
  return {
    id: typeof id === "string" ? id.slice(0, MAX_FIELD_CHARS) : "",
    category: typeof category === "string" ? category.slice(0, MAX_FIELD_CHARS) : "unknown",
    severity,
    title: whole.slice(0, MAX_TITLE_CHARS),
    actions: Array.isArray(actions) ? actions.filter((one): one is string => typeof one === "string").slice(0, 8) : [],
  };
}
