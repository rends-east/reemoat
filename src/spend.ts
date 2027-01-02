import type { TeamModelUse } from "@reemoat/protocol";

export type TokenCounts = Omit<TeamModelUse, "model">;

export interface Totals {
  costUsd: number | null;
  models: Record<string, TokenCounts> | null;
}

const FIELDS = ["input", "output", "cacheRead", "cacheWrite"] as const;
const nothing = (): Totals => ({ costUsd: 0, models: {} });

const count = (value: unknown): number => (typeof value === "number" && value > 0 ? Math.min(Math.trunc(value), 1e12) : 0);
const sum = (rows: Iterable<TokenCounts>): number => [...rows].reduce((all, row) => all + FIELDS.reduce((one, field) => one + row[field], 0), 0);

function tokens(read: Record<string, unknown>, cacheRead: string): TokenCounts {
  return { input: count(read["inputTokens"]), output: count(read["outputTokens"]), cacheRead: count(read[cacheRead]), cacheWrite: count(read["cachedWriteTokens"]) };
}

function modelRows(meta: unknown): Record<string, TokenCounts> {
  const rows = (meta as { quota?: { model_usage?: unknown } } | null | undefined)?.quota?.model_usage;
  const out = new Map<string, TokenCounts>();
  for (const row of Array.isArray(rows) ? (rows as { model?: unknown; token_count?: unknown }[]) : []) {
    if (typeof row?.token_count !== "object" || row.token_count === null) continue;
    const read = tokens(row.token_count as Record<string, unknown>, "cachedInputTokens");
    if (sum([read]) > 0) out.set(String(row.model ?? "").slice(0, 200), read);
  }
  return Object.fromEntries(out);
}

function uncached(own: TokenCounts, usage: Record<string, unknown>, cachedApart: boolean): TokenCounts {
  const cached = own.cacheRead + own.cacheWrite;
  if (cached === 0) return own;
  const total = count(usage["totalTokens"]);
  if (total === 0) return cachedApart ? own : { ...own, cacheUnsure: true };
  const inside = own.input + own.output === total || own.input + own.output + count(usage["thoughtTokens"]) === total;
  return inside ? { ...own, input: Math.max(0, own.input - cached) } : own;
}

function plus(to: Record<string, TokenCounts>, more: Record<string, TokenCounts>): Record<string, TokenCounts> {
  const out = new Map(Object.entries(to));
  for (const [model, row] of Object.entries(more)) {
    const held = out.get(model);
    out.set(model, held === undefined ? row : { input: held.input + row.input, output: held.output + row.output, cacheRead: held.cacheRead + row.cacheRead, cacheWrite: held.cacheWrite + row.cacheWrite });
  }
  return Object.fromEntries(out);
}

function beyond(read: Record<string, TokenCounts>, base: Record<string, TokenCounts>, turn: number): Record<string, TokenCounts> | null {
  const rest = new Map(Object.entries(read));
  for (const [model, before] of Object.entries(base)) {
    const now = rest.get(model);
    if (now === undefined || FIELDS.some((field) => now[field] < before[field])) return null;
    const left = { input: now.input - before.input, output: now.output - before.output, cacheRead: now.cacheRead - before.cacheRead, cacheWrite: now.cacheWrite - before.cacheWrite };
    if (sum([left]) > 0) rest.set(model, left);
    else rest.delete(model);
  }
  return sum(rest.values()) >= turn ? Object.fromEntries(rest) : null;
}

export class Meter {
  spentUsd = 0;
  unpriced = 0;
  private lastCost: number | null = null;
  private firstTurn = true;
  private busy = false;
  private readonly now: Totals;

  private constructor(private readonly base: Totals | null) {
    this.now = base === null ? nothing() : { ...base };
  }

  static create(restores = false, held: Totals | null = null): Meter {
    return new Meter(restores ? (held ?? { costUsd: null, models: null }) : null);
  }

  get totals(): Totals {
    return this.busy ? { costUsd: null, models: null } : this.now;
  }

  cost(amount: number): void {
    const before = this.lastCost ?? (this.base === null ? 0 : this.base.costUsd);
    if (before === null) this.unpriced += 1;
    else this.spentUsd += amount < before ? amount : amount - before;
    this.lastCost = amount;
    this.now.costUsd = amount;
    if (!this.busy) this.now.models = null;
  }

  turnStarted(): void {
    this.busy = true;
  }

  turnLost(): void {
    this.busy = false;
    this.now.models = null;
  }

  turnEnded(answer: { usage?: unknown; _meta?: unknown }, model: string, cachedApart: boolean): TeamModelUse[] | null {
    this.busy = false;
    const usage = (typeof answer.usage === "object" && answer.usage !== null ? answer.usage : {}) as Record<string, unknown>;
    const own = tokens(usage, "cachedReadTokens");
    const read = modelRows(answer._meta);
    const measured = Object.keys(read).length > 0;
    const first = this.firstTurn && this.base !== null;
    this.firstTurn = false;
    let used: Record<string, TokenCounts> | null = null;
    if (measured && first) {
      const base = this.base?.models ?? null;
      used = base === null ? null : (beyond(read, base, sum([own])) ?? read);
      this.now.models = read;
    } else {
      if (measured) used = read;
      else if (sum([own]) > 0) used = { [model.slice(0, 200)]: uncached(own, usage, cachedApart) };
      this.now.models = used === null || this.now.models === null ? null : plus(this.now.models, used);
    }
    return used === null ? null : Object.entries(used).map(([name, row]) => ({ model: name, ...row }));
  }
}
