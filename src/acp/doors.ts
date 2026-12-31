import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isBuiltinAgentId, type AgentId, type BuiltinAgentId } from "./agents.js";
import type { WireProtocol } from "./systems.js";

export interface DoorLaunch {
  origin: string;
  bearer: string;
  model: string;
  protocol: WireProtocol;
  home: string;
}

export type HarnessDoor =
  | {
      via: "providers-set";
      speaks: readonly WireProtocol[];
      grantHeaders(bearer: string): Record<string, string>;
    }
  | {
      via: "spawn";
      speaks: readonly WireProtocol[];
      home: "session" | "harness";
      prepare(launch: DoorLaunch): NodeJS.ProcessEnv;
      held(model: string): string;
    };

const OPENCODE_PROVIDER = "reemoat";
const OPENCODE_PACKAGE: Record<WireProtocol, string> = {
  "anthropic-messages": "@ai-sdk/anthropic",
  "openai-responses": "@ai-sdk/openai",
  "openai-chat": "@ai-sdk/openai-compatible",
};

const GROK_BEARER_ENV = "REEMOAT_MODEL_BEARER";
const GROK_BACKEND: Record<WireProtocol, string> = {
  "anthropic-messages": "messages",
  "openai-responses": "responses",
  "openai-chat": "chat_completions",
};

function grokKey(model: string): string {
  const key = model.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return key.length > 0 ? key.slice(0, 64) : "model";
}

export const HARNESS_DOORS: Partial<Record<BuiltinAgentId, HarnessDoor>> = {
  claude: { via: "providers-set", speaks: ["anthropic-messages"], grantHeaders: (bearer) => ({ "x-api-key": bearer }) },

  opencode: {
    via: "spawn",
    speaks: ["anthropic-messages", "openai-responses", "openai-chat"],
    home: "harness",
    held: (model) => `${OPENCODE_PROVIDER}/${model}`,
    prepare: ({ origin, bearer, model, protocol, home }) => {
      const named = `${OPENCODE_PROVIDER}/${model}`;
      return {
        XDG_CONFIG_HOME: join(home, "config"),
        XDG_DATA_HOME: join(home, "data"),
        XDG_CACHE_HOME: join(home, "cache"),
        XDG_STATE_HOME: join(home, "state"),
        OPENCODE_CONFIG_CONTENT: JSON.stringify({
          model: named,
          small_model: named,
          enabled_providers: [OPENCODE_PROVIDER],
          disabled_providers: [],
          share: "disabled",
          agent: { title: { model: named }, summary: { model: named }, compaction: { model: named } },
          provider: {
            [OPENCODE_PROVIDER]: {
              npm: OPENCODE_PACKAGE[protocol],
              name: "Reemoat",
              options: { baseURL: `${origin}/v1`, apiKey: bearer },
              models: { [model]: { name: model } },
            },
          },
        }),
      };
    },
  },

  grok: {
    via: "spawn",
    speaks: ["anthropic-messages", "openai-responses", "openai-chat"],
    home: "session",
    held: grokKey,
    prepare: ({ origin, model, bearer, protocol, home }) => {
      const key = grokKey(model);
      mkdirSync(home, { recursive: true, mode: 0o700 });
      writeFileSync(
        join(home, "config.toml"),
        [
          "[models]",
          `default = ${JSON.stringify(key)}`,
          `session_summary = ${JSON.stringify(key)}`,
          `allowed_models = [${JSON.stringify(key)}]`,
          "",
          `[model.${key}]`,
          `model = ${JSON.stringify(model)}`,
          `base_url = ${JSON.stringify(`${origin}/v1`)}`,
          `api_backend = ${JSON.stringify(GROK_BACKEND[protocol])}`,
          `env_key = ${JSON.stringify(GROK_BEARER_ENV)}`,
          "max_retries = 2",
          "",
        ].join("\n"),
        { mode: 0o600 },
      );
      return { GROK_HOME: home, [GROK_BEARER_ENV]: bearer, XAI_API_KEY: undefined };
    },
  },
};

export function doorOf(harness: AgentId): HarnessDoor | null {
  return isBuiltinAgentId(harness) ? (HARNESS_DOORS[harness] ?? null) : null;
}
