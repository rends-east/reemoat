const DEFAULT_MS = 2 * 60 * 60_000;
const UNIT_MS: Record<string, number> = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000 };

/** "90m", "1h30m", "0". */
function duration(name: string, value: string): number {
  if (value === "0") return 0;
  if (!/^(\d+(ms|s|m|h))+$/.test(value)) throw new Error(`${name} must be a duration such as 2h or 30m, or 0, and is ${JSON.stringify(value)}`);
  return [...value.matchAll(/(\d+)(ms|s|m|h)/g)].reduce((sum, one) => sum + Number(one[1]) * UNIT_MS[one[2]!]!, 0);
}

/** How long an agent may be silent, and how long while a tool of it runs; 0 is no limit. */
export interface Watchdog {
  idleMs: number;
  toolMs: number;
}

export function watchdogFromEnv(env: NodeJS.ProcessEnv): Watchdog {
  const read = (name: string, fallback: number): number => {
    const value = (env[name] ?? "").trim();
    return value === "" ? fallback : duration(name, value);
  };
  const idleMs = read("REEMOAT_AGENT_IDLE_WATCHDOG", DEFAULT_MS);
  return { idleMs, toolMs: read("REEMOAT_AGENT_TOOL_WATCHDOG", idleMs) };
}
