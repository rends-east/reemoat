import { hostable } from "../../agents.js";
import type { AgentCapabilities, SystemInfo } from "../../wire.js";

export const IDLE_CHOICES: readonly { value: string; label: string }[] = [
  { value: "0", label: "Never" },
  { value: "15", label: "15 minutes" },
  { value: "30", label: "30 minutes" },
  { value: "60", label: "1 hour" },
  { value: "120", label: "2 hours" },
  { value: "240", label: "4 hours" },
  { value: "480", label: "8 hours" },
  { value: "1440", label: "1 day" },
  { value: "10080", label: "1 week" },
];

export function idleText(minutes: number): string {
  const choice = IDLE_CHOICES.find((one) => one.value === String(minutes));
  if (choice !== undefined) return choice.label;
  if (minutes % 1440 === 0) return `${minutes / 1440} days`;
  if (minutes % 60 === 0) return `${minutes / 60} hours`;
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

export interface Runtime {
  id: string;
  name: string;
}

export function usedBy(system: SystemInfo, runtimes: readonly Runtime[], capabilities: Record<string, AgentCapabilities>): string[] {
  const nameOf = (id: string): string => runtimes.find((one) => one.id === id)?.name ?? id;
  return runtimes.filter((one) => hostable(one.id as never, system, capabilities[one.id]?.routing ?? null, nameOf) === null).map((one) => one.name);
}

export function providerStanding(system: SystemInfo): string {
  if (system.signIn != null) return system.signIn.account === null ? "Signed in" : `Signed in as ${system.signIn.account}`;
  if (system.signIn === null) return "Not signed in";
  return system.keySet ? "Key saved" : "No key";
}

export const removable = (system: SystemInfo): boolean => (system.signIn != null ? true : system.keySet && !(system.loginVia !== null && system.keyUpdatedAt === null));

export interface Source {
  kind: "github";
  repo: string;
  commit: string;
}

const NAME = "[A-Za-z0-9][A-Za-z0-9._-]{0,99}";

export function parseSource(text: string): Source | string {
  const found = new RegExp(`^(?:https://github\\.com/)?(${NAME}/${NAME}?)(?:@|/(?:tree|commit)/)([0-9a-fA-F]{40})/?$`).exec(text.trim());
  if (found === null) return "Give a repository and a whole commit: owner/name@ followed by its 40 characters, or the address of that commit.";
  return { kind: "github", repo: found[1]!, commit: found[2]!.toLowerCase() };
}

export const manifestUrl = (source: Source): string => `https://raw.githubusercontent.com/${source.repo}/${source.commit}/plugin.json`;

export const NOTHING = { scopes: [], net: [], hooks: [], adds: [] } as const;
