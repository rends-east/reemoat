export type RunWay = "now" | "after" | "over";

export interface Start {
  people: string[];
  skip: string[];
  run: RunWay | null;
}

export const NO_START: Start = { people: [], skip: [], run: null };

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : []);

export function readStart(value: unknown): Start | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const read = value as Record<string, unknown>;
  const run = read["run"];
  const start: Start = { people: strings(read["people"]), skip: strings(read["skip"]), run: run === "now" || run === "after" || run === "over" ? run : null };
  return start.people.length === 0 && start.skip.length === 0 && start.run === null ? undefined : start;
}

const toggled = (list: readonly string[], id: string): string[] => (list.includes(id) ? list.filter((one) => one !== id) : [...list, id]);

export const withPerson = (start: Start, id: string): Start => ({ people: toggled(start.people, id), skip: [], run: null });
export const withSkip = (start: Start, id: string): Start => ({ people: [], skip: toggled(start.skip, id), run: null });
export const withRun = (run: RunWay): Start => ({ people: [], skip: [], run });

export const listWords = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

const RUN_HINT: Record<RunWay, [string, string]> = { now: ["gets it now", "get it now"], after: ["starts after this run", "start after this run"], over: ["stops and starts over", "stop and start over"] };

export function signWords({ agents, people, skipped, run }: { agents: readonly string[]; people: readonly string[]; skipped: readonly string[]; run: RunWay | null }): string {
  const who = agents.length === 1 ? agents[0]! : "Agents";
  const at = agents.length === 1 ? 0 : 1;
  if (people.length > 0) return `${who} ${at === 0 ? "starts" : "start"} after ${listWords(people)}`;
  if (skipped.length > 0) return `${listWords(skipped)} will not start`;
  if (run !== null) return `${who} ${RUN_HINT[run][at]}`;
  return agents.length === 1 ? `When ${who} starts` : "When agents start";
}
