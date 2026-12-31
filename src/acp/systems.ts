import { AGENT_IDS, findOnPath, type AgentId, type CatalogueState, type ContributedHarness, type HarnessCatalogue } from "./agents.js";
import { installedMoreIds, isMoreAgentId } from "./more.js";
import { doorOf, type HarnessDoor } from "./doors.js";
import type { SignInTokens } from "../gateway/signin/types.js";

export const SYSTEM_IDS = [
  "anthropic",
  "openai",
  "chatgpt",
  "openrouter",
  "cursor",
  "xai",
  "moonshot",
  "zhipu",
  "minimax",
  "zen",
] as const;

export type BuiltinSystemId = (typeof SYSTEM_IDS)[number];

export type SystemId = string;

export function isBuiltinSystemId(value: string): value is BuiltinSystemId {
  return (SYSTEM_IDS as readonly string[]).includes(value);
}

export type SystemApiType = "anthropic" | "openai";

export type WireProtocol = "anthropic-messages" | "openai-responses" | "openai-chat";

const ACP_API_TYPE: Record<WireProtocol, SystemApiType> = {
  "anthropic-messages": "anthropic",
  "openai-responses": "openai",
  "openai-chat": "openai",
};

const WIRE_PROTOCOLS = Object.keys(ACP_API_TYPE) as WireProtocol[];

export const TRANSLATIONS: readonly (readonly [WireProtocol, WireProtocol])[] = [["anthropic-messages", "openai-responses"]];

export interface SystemAuthHeader {
  name: string;
  prefix: string;
}

export interface SystemModel {
  id: string;
  name: string;
}

export interface SystemConfig {
  displayName: string;
  apiType: SystemApiType;
  endpoints: Readonly<Partial<Record<WireProtocol, string>>>;
  authHeader: SystemAuthHeader | null;
  nativeHarness: AgentId | null;
  loginVia: AgentId | null;
  models: readonly SystemModel[];
  nativeModelPrefix: string | null;
  keyEnv: string | null;
  signIn: string | null;

  contributedBy?: { pluginId: string; pluginName: string };
}

export const SYSTEMS: Record<BuiltinSystemId, SystemConfig> = {
  anthropic: {
    displayName: "Anthropic",
    apiType: "anthropic",
    endpoints: { "anthropic-messages": "https://api.anthropic.com" },
    authHeader: { name: "x-api-key", prefix: "" },
    nativeHarness: "claude",
    loginVia: "claude",
    models: [],
    nativeModelPrefix: null,
    keyEnv: null,
    signIn: null,
  },
  openai: {
    displayName: "OpenAI",
    apiType: "openai",
    endpoints: { "openai-responses": "https://api.openai.com/v1" },
    authHeader: { name: "authorization", prefix: "Bearer " },
    nativeHarness: "codex",
    loginVia: "codex",
    models: [],
    nativeModelPrefix: null,
    keyEnv: null,
    signIn: null,
  },
  chatgpt: {
    displayName: "ChatGPT",
    apiType: "openai",
    endpoints: { "openai-responses": "https://api.openai.com/v1" },
    authHeader: { name: "authorization", prefix: "Bearer " },
    nativeHarness: null,
    loginVia: null,
    models: [{ id: "gpt-6.1-sol", name: "gpt-6.1-sol" }],
    nativeModelPrefix: null,
    keyEnv: null,
    signIn: "openai-siwc",
  },
  xai: {
    displayName: "xAI",
    apiType: "anthropic",
    endpoints: {},
    authHeader: null,
    nativeHarness: "grok",
    loginVia: "grok",
    models: [],
    nativeModelPrefix: null,
    keyEnv: "XAI_API_KEY",
    signIn: null,
  },
  cursor: {
    displayName: "Cursor",
    apiType: "openai",
    endpoints: {},
    authHeader: null,
    nativeHarness: "cursor",
    loginVia: "cursor",
    models: [],
    nativeModelPrefix: null,
    keyEnv: "CURSOR_API_KEY",
    signIn: null,
  },
  moonshot: {
    displayName: "Moonshot",
    apiType: "anthropic",
    endpoints: { "anthropic-messages": "https://api.moonshot.ai/anthropic" },
    authHeader: { name: "authorization", prefix: "Bearer " },
    nativeHarness: "kimi",
    loginVia: "kimi",
    models: [
      { id: "kimi-k3", name: "Kimi K3" },
      { id: "kimi-k2.7-code", name: "Kimi K2.7 Code" },
      { id: "kimi-k2.6", name: "Kimi K2.6" },
    ],
    nativeModelPrefix: null,
    keyEnv: null,
    signIn: null,
  },
  zhipu: {
    displayName: "Z.ai (GLM)",
    apiType: "anthropic",
    endpoints: { "anthropic-messages": "https://api.z.ai/api/anthropic" },
    authHeader: { name: "authorization", prefix: "Bearer " },
    nativeHarness: null,
    loginVia: null,
    models: [
      { id: "glm-5.3", name: "GLM-5.3" },
      { id: "glm-4.7", name: "GLM-4.7" },
      { id: "glm-4.6", name: "GLM-4.6" },
      { id: "glm-4.5-air", name: "GLM-4.5 Air" },
    ],
    nativeModelPrefix: null,
    keyEnv: null,
    signIn: null,
  },
  minimax: {
    displayName: "MiniMax",
    apiType: "anthropic",
    endpoints: { "anthropic-messages": "https://api.minimax.io/anthropic" },
    authHeader: { name: "authorization", prefix: "Bearer " },
    nativeHarness: null,
    loginVia: null,
    models: [
      { id: "MiniMax-M3", name: "MiniMax M3" },
      { id: "MiniMax-M2.7", name: "MiniMax M2.7" },
      { id: "MiniMax-M2", name: "MiniMax M2" },
    ],
    nativeModelPrefix: null,
    keyEnv: null,
    signIn: null,
  },
  openrouter: {
    displayName: "OpenRouter",
    apiType: "anthropic",
    endpoints: { "anthropic-messages": "https://openrouter.ai/api" },
    authHeader: { name: "authorization", prefix: "Bearer " },
    nativeHarness: "opencode",
    loginVia: "opencode",
    models: [],
    nativeModelPrefix: "openrouter/",
    keyEnv: "OPENROUTER_API_KEY",
    signIn: null,
  },
  zen: {
    displayName: "OpenCode Zen",
    apiType: "openai",
    endpoints: {},
    authHeader: null,
    nativeHarness: "opencode",
    loginVia: "opencode",
    models: [],
    nativeModelPrefix: "opencode/",
    keyEnv: "OPENCODE_API_KEY",
    signIn: null,
  },
};

export interface SystemCatalogue {
  system(id: string): SystemConfig | null;
  systemIds(): readonly string[];
  systemState(id: string): CatalogueState;
}

export type MachineCatalogue = HarnessCatalogue & SystemCatalogue;

export const BUILTIN_CATALOGUE: MachineCatalogue = {
  harness: () => null,
  harnessIds: () => [...AGENT_IDS, ...installedMoreIds(findOnPath)],
  harnessState: (id) => (AGENT_IDS as readonly string[]).includes(id) || isMoreAgentId(id) ? "enabled" : "unknown",
  system: (id) => (isBuiltinSystemId(id) ? SYSTEMS[id] : null),
  systemIds: () => SYSTEM_IDS,
  systemState: (id) => (isBuiltinSystemId(id) ? "enabled" : "unknown"),
};

export interface AgentRouting {
  providerId: string;
  supported: readonly string[];
}

export const ROUTED_MODEL_ENV: Partial<Record<AgentId, (model: string) => NodeJS.ProcessEnv>> = {
  claude: (model) => ({
    ANTHROPIC_MODEL: model,
    ANTHROPIC_CUSTOM_MODEL_OPTION: model,
  }),
};

export type HostRefusal = string | null;

export function systemSecretFor(
  system: SystemId,
  stored: string | null,
  agentEnv: (agent: AgentId) => Record<string, string>,
  machine: MachineCatalogue = BUILTIN_CATALOGUE,
): string | null {
  if (stored !== null) return stored;
  const spec = machine.system(system);
  if (spec === null) return null;
  if (spec.keyEnv === null || spec.nativeHarness === null) return null;
  return agentEnv(spec.nativeHarness)[spec.keyEnv] ?? null;
}

export function routedModelNaming(
  harness: AgentId,
  machine: MachineCatalogue = BUILTIN_CATALOGUE,
): ((model: string) => NodeJS.ProcessEnv) | null {
  const contributed: ContributedHarness | null = machine.harness(harness);
  if (contributed === null) return ROUTED_MODEL_ENV[harness] ?? null;
  if (contributed.routedModelEnv.length === 0) return null;
  return (model) => Object.fromEntries(contributed.routedModelEnv.map((name) => [name, model]));
}

export function isRoutable(spec: SystemConfig): boolean {
  return Object.keys(spec.endpoints).length > 0;
}

export function declaredEndpoints(apiType: SystemApiType, baseUrl: string | null): SystemConfig["endpoints"] {
  if (baseUrl === null) return {};
  return apiType === "anthropic" ? { "anthropic-messages": baseUrl } : { "openai-chat": baseUrl };
}

export function routedPairing(
  harness: AgentId,
  system: SystemId | null,
  machine: MachineCatalogue = BUILTIN_CATALOGUE,
): boolean {
  if (system === null) return false;
  const spec = machine.system(system);
  if (spec === null) return false;
  return spec.nativeHarness !== harness && isRoutable(spec);
}

export type Route =
  | { kind: "native" }
  | {
      kind: "routed";
      protocol: WireProtocol;
      outbound: { protocol: WireProtocol; baseUrl: string };
      apiType: SystemApiType;
      via: "gateway" | "direct";
    }
  | { kind: "refused"; why: string };

export function routeFor(
  harness: AgentId,
  system: SystemId,
  routing: AgentRouting | null,
  machine: MachineCatalogue = BUILTIN_CATALOGUE,
): Route {
  const refused = (why: string): Route => ({ kind: "refused", why });
  const spec = machine.system(system);
  if (spec === null) {
    return refused(
      machine.systemState(system) === "disabled"
        ? `This provider comes from a plugin that is switched off on this machine.`
        : `This provider is no longer on this machine.`,
    );
  }
  if (spec.nativeHarness === harness) return { kind: "native" };
  const offered = (Object.keys(spec.endpoints) as WireProtocol[]).flatMap((protocol) => {
    const baseUrl = spec.endpoints[protocol];
    return baseUrl === undefined ? [] : [{ protocol, baseUrl }];
  });
  if (offered.length === 0) {
    return refused(`${spec.displayName} can only be reached by the CLI it ships with.`);
  }
  const door = doorOf(harness);
  if (door?.via === "spawn") {
    const reached = reach(offered, door.speaks, true);
    if (reached === null) {
      return refused(`This agent cannot run ${spec.displayName} models.`);
    }
    return { kind: "routed", ...reached, apiType: ACP_API_TYPE[reached.protocol], via: "gateway" };
  }
  if (routing === null) {
    return refused(`This agent only runs its own models.`);
  }
  const reached = reach(offered, spokenThroughAcp(routing, door), door !== null);
  if (reached === null) {
    return refused(`This agent cannot run ${spec.displayName} models.`);
  }
  if (routedModelNaming(harness, machine) === null) {
    return refused(`This agent cannot be told which model to use on another system.`);
  }
  if (door === null && spec.signIn !== null) {
    return refused(`This agent cannot run ${spec.displayName} models.`);
  }
  return {
    kind: "routed",
    ...reached,
    apiType: ACP_API_TYPE[reached.protocol],
    via: door === null ? "direct" : "gateway",
  };
}

function spokenThroughAcp(routing: AgentRouting, door: HarnessDoor | null): WireProtocol[] {
  return WIRE_PROTOCOLS.filter(
    (protocol) => routing.supported.includes(ACP_API_TYPE[protocol]) && (door === null || door.speaks.includes(protocol)),
  );
}

function reach(
  offered: readonly { protocol: WireProtocol; baseUrl: string }[],
  spoken: readonly WireProtocol[],
  throughGateway: boolean,
): { protocol: WireProtocol; outbound: { protocol: WireProtocol; baseUrl: string } } | null {
  const direct = offered.find((one) => spoken.includes(one.protocol));
  if (direct !== undefined) return { protocol: direct.protocol, outbound: direct };
  if (!throughGateway) return null;
  for (const one of offered) {
    const pair = TRANSLATIONS.find(([inbound, outbound]) => outbound === one.protocol && spoken.includes(inbound));
    if (pair !== undefined) return { protocol: pair[0], outbound: one };
  }
  return null;
}

export function hostable(
  harness: AgentId,
  system: SystemId,
  routing: AgentRouting | null,
  machine: MachineCatalogue = BUILTIN_CATALOGUE,
): HostRefusal {
  const route = routeFor(harness, system, routing, machine);
  return route.kind === "refused" ? route.why : null;
}

export function hostedProtocols(
  harness: AgentId,
  routing: AgentRouting | null,
  machine: MachineCatalogue = BUILTIN_CATALOGUE,
): WireProtocol[] {
  const door = doorOf(harness);
  let spoken: readonly WireProtocol[];
  if (door?.via === "spawn") spoken = door.speaks;
  else if (routing === null || routedModelNaming(harness, machine) === null) return [];
  else spoken = spokenThroughAcp(routing, door);
  if (door === null) return [...spoken];
  const carried = TRANSLATIONS.filter(([inbound]) => spoken.includes(inbound)).map(([, outbound]) => outbound);
  return WIRE_PROTOCOLS.filter((protocol) => spoken.includes(protocol) || carried.includes(protocol));
}

export function routedModelEnv(
  harness: AgentId,
  system: SystemId,
  model: string,
  machine: MachineCatalogue = BUILTIN_CATALOGUE,
): NodeJS.ProcessEnv {
  const spec = machine.system(system);
  if (spec === null || spec.nativeHarness === harness) return {};
  return routedModelNaming(harness, machine)?.(model) ?? {};
}

export function routingHeaders(
  system: SystemId,
  secret: string,
  machine: MachineCatalogue = BUILTIN_CATALOGUE,
): Record<string, string> {
  const header = machine.system(system)?.authHeader ?? null;
  if (header === null) return {};
  return { [header.name]: `${header.prefix}${secret}` };
}


export interface CustomAgent {
  id: string;
  name: string;
  harness: AgentId;
  system: SystemId;
  model: string;
  createdAt: number;
}

export interface StoredSignIn extends SignInTokens {
  flow: string;
  signedInBy: string | null;
  updatedAt: number;
}

export interface SystemSignInPort {
  get(system: SystemId): StoredSignIn | null;
  save(system: SystemId, flow: string, tokens: SignInTokens, signedInBy: string | null): void;
  remove(system: SystemId): void;
  hostId(flow: string): string;
}

export interface SystemCredentialPort {
  list(): { system: SystemId; updatedAt: number }[];
  get(system: SystemId): string | null;
  save(system: SystemId, secret: string): void;
  remove(system: SystemId): void;
}

export interface CustomAgentPort {
  list(): CustomAgent[];
  get(id: string): CustomAgent | null;
  save(one: CustomAgent): void;
  remove(id: string): void;
}

export interface AgentStripEntry {
  kind: "harness" | "custom";
  ref: string;
  hidden: boolean;
}

export interface AgentStripPort {
  list(): AgentStripEntry[];
  replace(entries: readonly AgentStripEntry[]): void;
  forget(kind: AgentStripEntry["kind"], ref: string): void;
}

export interface SystemStores {
  credentials: SystemCredentialPort;
  signIns?: SystemSignInPort;
  customAgents: CustomAgentPort;
  strip: AgentStripPort;
}
