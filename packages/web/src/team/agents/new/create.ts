import { ApiError, errorText } from "../../../http";
import type { NewAgentInput } from "../../api";
import type { TeamStore } from "../../store";
import type { Agent, Machine } from "../../types";
import type { AgentAvailability } from "../../../wire";
import { NEED_AGENT } from "../../first.js";
import { AGENT_REFUSALS, createInput, EMPTY_FIELDS, refusedPeople } from "../model";

export type Made = { agent: Agent } | { nameTaken: string } | { refused: string; lacking?: string[] } | null;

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
    if (ApiError.isApiError(cause) && cause.code === "name_taken") return { nameTaken: words };
    const lacking = ApiError.isApiError(cause) ? refusedPeople(cause) : null;
    return lacking === null ? { refused: words } : { refused: words, lacking };
  }
  if (upload !== null) await store.act((to) => store.client.agent.putAvatar(to, agent.id, upload));
  return { agent };
}

export const carried = new Map<string, { file: File; url: string }>();

const NAMES_TRIED = 50;

export function starterRuntime(listed: Machine["harnesses"], known: readonly AgentAvailability[] | null): Machine["harnesses"][number] | undefined {
  const signed = listed.filter((one) => known?.some((each) => each.id === one.id && each.loggedIn === true));
  const from = signed.length > 0 ? signed : listed;
  return from.find((one) => one.id === "claude") ?? from[0];
}

export async function makeStarter(store: TeamStore, w: string, machineId: string, harness: string, wanted: () => boolean, picture = ""): Promise<Made> {
  const emoji = picture || (await store.client.builder.suggestEmoji(w).catch(() => ""));
  const taken = new Set(store.get().agents.filter((one) => one.archived !== true).map((one) => one.name));
  let last: Made = null;
  for (let n = 1; n <= NAMES_TRIED && wanted(); n += 1) {
    const name = n === 1 ? NEED_AGENT.name : `${NEED_AGENT.name} ${n}`;
    if (taken.has(name)) continue;
    const fields = { ...EMPTY_FIELDS, name, description: NEED_AGENT.about, emoji, machineId, harness };
    last = await makeAgent(store, w, createInput(fields, { mode: "private" }), null);
    if (last === null || !("nameTaken" in last)) break;
  }
  if (last !== null && "agent" in last) await store.refreshAgents();
  return last;
}
