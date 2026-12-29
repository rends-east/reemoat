/** Making the agent from what a form holds, and the picture held here sent after it. */
import { ApiError, errorText } from "../../../http";
import type { NewAgentInput } from "../../api";
import type { TeamStore } from "../../store";
import type { Agent } from "../../types";
import { AGENT_REFUSALS } from "../model";

export type Made = { agent: Agent } | { nameTaken: string } | { refused: string } | null;

export async function makeAgent(store: TeamStore, w: string, input: NewAgentInput, upload: File | null): Promise<Made> {
  let agent: Agent;
  try {
    agent = await store.client.createAgent(w, input);
  } catch (cause) {
    if (ApiError.isApiError(cause) && cause.status === 401) {
      store.signedOut();
      return null;
    }
    const words = (ApiError.isApiError(cause) ? AGENT_REFUSALS[cause.code] : undefined) ?? errorText(cause);
    return ApiError.isApiError(cause) && cause.code === "name_taken" ? { nameTaken: words } : { refused: words };
  }
  if (upload !== null) await store.act((to) => store.client.agent.putAvatar(to, agent.id, upload));
  return { agent };
}

/** A picture uploaded in the form goes along to the conversation, which the server's draft cannot hold. */
export const carried = new Map<string, { file: File; url: string }>();
