import type { TeamModelUse } from "./team.js";

export interface PriceRow {
  models: readonly string[];
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  read: string;
  source: string;
}

const READ = "2027-01-02";
const ANTHROPIC = "https://platform.claude.com/docs/en/about-claude/pricing";
const OPENAI = "https://developers.openai.com/api/docs/pricing";
const XAI = "https://docs.grok.com/docs/models";
const ZAI = "https://docs.z.ai/guides/overview/pricing";
const DEEPSEEK = "https://api-docs.deepseek.com/quick_start/pricing";
const GOOGLE = "https://aistudio.google.com/docs/pricing";
const MINIMAX = "https://platform.minimax.io/docs/guides/pricing-paygo";
const KIMI = "https://platform.kimi.ai/";
const KIMI_K3 = "https://kimi.com/resources/kimi-k3-pricing";
const KIMI_CODE = "https://www.kimi.com/resources/kimi-k2-7-code-pricing";

const row = (source: string, models: string | readonly string[], input: number, output: number, cacheRead: number, cacheWrite: number): PriceRow => ({
  models: typeof models === "string" ? [models] : models,
  input,
  output,
  cacheRead,
  cacheWrite,
  read: READ,
  source,
});

const wide = (...names: string[]): string[] => names.flatMap((name) => [name, `${name}[1m]`]);

export const PRICES: readonly PriceRow[] = [
  row(ANTHROPIC, wide("claude-fable-5-2", "claude-mythos-5-2"), 8, 40, 0.2, 10),
  row(ANTHROPIC, wide("claude-fable-5-1", "claude-mythos-5-1"), 10, 50, 0.25, 12.5),
  row(ANTHROPIC, wide("claude-fable-5", "claude-mythos-5"), 10, 50, 1, 12.5),
  row(ANTHROPIC, wide("claude-opus-5-6", "claude-opus-5-5"), 4, 20, 0.2, 5),
  row(ANTHROPIC, wide("claude-opus-5", "claude-opus-4-8", "claude-opus-4-7", "claude-opus-4-6"), 5, 25, 0.5, 6.25),
  row(ANTHROPIC, "claude-opus-4-5", 5, 25, 0.5, 6.25),
  row(ANTHROPIC, ["claude-opus-4-1", "claude-opus-4", "claude-opus-4-0"], 15, 75, 1.5, 18.75),
  row(ANTHROPIC, wide("claude-sonnet-5-6", "claude-sonnet-5-5"), 2, 10, 0.1, 2.5),
  row(ANTHROPIC, wide("claude-sonnet-5"), 2, 10, 0.2, 2.5),
  row(ANTHROPIC, wide("claude-sonnet-4-6"), 3, 15, 0.3, 3.75),
  row(ANTHROPIC, ["claude-sonnet-4-5", "claude-sonnet-4", "claude-sonnet-4-0"], 3, 15, 0.3, 3.75),
  row(ANTHROPIC, "claude-haiku-5-5", 0.1, 0.5, 0.01, 0.125),
  row(ANTHROPIC, "claude-haiku-4-5", 1, 5, 0.1, 1.25),

  row(OPENAI, ["gpt-6.3-astra", "gpt-6.2-astra"], 8, 40, 0.4, 10),
  row(OPENAI, "gpt-6-astra", 10, 50, 1, 12.5),
  row(OPENAI, ["gpt-6.2-sol", "gpt-6.1-sol"], 2, 10, 0.1, 2.5),
  row(OPENAI, "gpt-6-sol", 2, 10, 0.2, 2.5),
  row(OPENAI, "gpt-6.1-terra", 1, 5, 0.05, 1.25),
  row(OPENAI, "gpt-6-luna", 0.1, 0.5, 0.01, 0.125),
  row(OPENAI, "gpt-5.6-sol", 5, 30, 0.5, 6.25),
  row(OPENAI, "gpt-5.6-terra", 2, 12, 0.2, 2.5),
  row(OPENAI, "gpt-5.6-luna", 0.2, 1.2, 0.02, 0.25),
  row(OPENAI, "gpt-5.5", 5, 30, 0.5, 5),
  row(OPENAI, "gpt-5.4", 2.5, 15, 0.25, 2.5),
  row(OPENAI, "gpt-5.4-mini", 0.75, 4.5, 0.075, 0.75),
  row(OPENAI, "gpt-5.4-nano", 0.2, 1.25, 0.02, 0.2),
  row(OPENAI, "gpt-5.3-codex", 1.75, 14, 0.175, 1.75),
  row(OPENAI, "gpt-5.2", 1.75, 14, 0.175, 1.75),
  row(OPENAI, "gpt-5.1", 1.25, 10, 0.125, 1.25),

  row(XAI, ["grok-4.7", "grok-4.6"], 2, 6, 0.5, 2),
  row(XAI, "grok-4.5", 2, 6, 0.3, 2),
  row(XAI, "grok-4.3", 1.25, 2.5, 0.2, 1.25),

  row(ZAI, ["glm-5.3", "glm-5.2", "glm-5.1"], 1.4, 4.4, 0.26, 1.4),
  row(ZAI, "glm-5.3-flash", 0.15, 0.5, 0.03, 0.15),
  row(ZAI, "glm-5.3-flashx", 0.37, 1.25, 0.075, 0.37),
  row(ZAI, "glm-5", 1, 3.2, 0.2, 1),
  row(ZAI, ["glm-4.7", "glm-4.6", "glm-4.5"], 0.6, 2.2, 0.11, 0.6),
  row(ZAI, "glm-4.7-flashx", 0.07, 0.4, 0.01, 0.07),
  row(ZAI, "glm-4.5-air", 0.2, 1.1, 0.03, 0.2),

  row(KIMI, "kimi-k3.1-pro", 2, 10, 0.2, 2),
  row(KIMI_K3, "kimi-k3", 3, 15, 0.3, 3),
  row(KIMI_CODE, "kimi-k2.7-code", 0.95, 4, 0.19, 0.95),

  row(DEEPSEEK, ["deepseek-flash", "deepseek-v4-flash"], 0.15, 0.6, 0.003, 0.15),
  row(DEEPSEEK, "deepseek-v4-pro", 0.66, 1.98, 0.022, 0.66),

  row(GOOGLE, "gemini-4-carbon", 4, 20, 0.2, 4),
  row(GOOGLE, "gemini-4-neon", 3, 15, 0.15, 3),
  row(GOOGLE, "gemini-4-hydrogen", 1.5, 7.5, 0.075, 1.5),
  row(GOOGLE, ["gemini-3.8-flash", "gemini-3.6-flash"], 1.5, 7.5, 0.15, 1.5),
  row(GOOGLE, "gemini-3.5-flash-lite", 0.3, 2.5, 0.03, 0.3),
  row(GOOGLE, "gemini-3.1-pro-preview", 2, 12, 0.2, 2),
  row(GOOGLE, "gemini-3.1-flash-lite", 0.25, 1.5, 0.025, 0.25),
  row(GOOGLE, "gemini-3-flash-preview", 0.5, 3, 0.05, 0.5),
  row(GOOGLE, "gemini-2.5-flash-lite", 0.1, 0.4, 0.01, 0.1),

  row(MINIMAX, "MiniMax-M4", 0.8, 3.1, 0.05, 0.8),
  row(MINIMAX, "MiniMax-M4-Highspeed", 1.6, 6.2, 0.1, 1.6),
  row(MINIMAX, "MiniMax-M3.1-Flash", 0.15, 0.6, 0.015, 0.15),
  row(MINIMAX, "MiniMax-M3", 0.3, 1.2, 0.06, 0.3),
];

export const PRICES_READ = PRICES.reduce((oldest, one) => (one.read < oldest ? one.read : oldest), READ);

const DATED = /-(?:\d{8}|\d{4}-\d{2}-\d{2})$/;
const BY_NAME: ReadonlyMap<string, PriceRow> = new Map(PRICES.flatMap((one) => one.models.map((name) => [name, one] as const)));

export const priceOf = (model: string): PriceRow | null => BY_NAME.get(model) ?? BY_NAME.get(model.replace(DATED, "")) ?? null;

export function estimateUsd(models: readonly TeamModelUse[]): number | null {
  if (models.length === 0) return null;
  let micro = 0;
  for (const one of models) {
    const price = priceOf(one.model);
    if (price === null || one.cacheUnsure === true) return null;
    micro += one.input * price.input + one.output * price.output + one.cacheRead * price.cacheRead + one.cacheWrite * price.cacheWrite;
  }
  return Math.round(micro) / 1e6;
}
