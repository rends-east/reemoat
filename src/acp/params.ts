import * as acp from "@agentclientprotocol/sdk";

import { MAX_PARENT_ID_CHARS } from "./subagents.js";

/** Readers of a vendor request's parameters; each throws invalid_params. */

export function refuse(method: string, why: string): never {
  throw acp.RequestError.invalidParams({ method }, why);
}

export function record(value: unknown, method: string, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) refuse(method, `${what} must be an object`);
  return value as Record<string, unknown>;
}

export function text(value: unknown, method: string, what: string): string {
  if (typeof value !== "string" || value.length === 0) refuse(method, `${what} must be a non-empty string`);
  return value;
}

// Refused rather than clipped: the id is all that ties a request to its card or its withdrawal (Q6.113).
export function callId(value: unknown, method: string): string {
  const id = text(value, method, "toolCallId");
  if (id.length > MAX_PARENT_ID_CHARS) refuse(method, `toolCallId is longer than ${MAX_PARENT_ID_CHARS} characters`);
  return id;
}
