import { offersStripTile } from "../../agents";
import { agentStance, harnessName } from "../../ui/agentCard";
import type { AgentAvailability } from "../../wire";

export const programName = (one: { id: string; name: string }): string => harnessName({ id: one.id, label: one.name });

export function withProgramNames<M extends { harnesses: { id: string; name: string }[] }>(machines: readonly M[]): M[] {
  return machines.map((one) => ({ ...one, harnesses: one.harnesses.map((each) => ({ ...each, name: programName(each) })) }));
}

export const NO_RUNTIME = "No agent is set up on it";

export const untried = (agent: AgentAvailability): string | null => (agent.proven === "none" ? "not tried with the real program" : null);

export const readyRuntimes = (agents: readonly AgentAvailability[]): AgentAvailability[] => agents.filter(offersStripTile);

export function runtimeWords(agent: AgentAvailability, installing: boolean): string {
  if (installing) return "Installing…";
  const stance = agentStance(agent.available, agent.loggedIn, agent.login?.blocked, agent.lastStartRefusal != null);
  switch (stance) {
    case "not_installed":
      return "Not installed";
    case "signed_in":
      return "Installed · signed in";
    case "signed_out":
      return "Installed · not signed in";
    case "start_refused":
      return "Installed · it would not start";
    case "no_login":
      return "Installed";
    case "unchecked":
      return "Installed · sign-in unknown";
    default: {
      const exhaustive: never = stance;
      return exhaustive;
    }
  }
}

export const unlisted = (ready: readonly { id: string }[], listed: readonly { id: string }[]): boolean => ready.length > 0 && !ready.some((one) => listed.some((known) => known.id === one.id));

export function lacksRuntime(ready: boolean | null, online: boolean, listed: number): boolean {
  if (!online) return false;
  return ready === null ? listed === 0 : !ready;
}

export interface OtherAgent {
  id: string;
  name: string;
  install: string;
  signIn: string;
  proven: string;
}

export const isCommand = (install: string): boolean => /^(npm|pnpm|pip|pipx|uv|brew|curl) /.test(install);

export const runtimeName = (id: string, machines: readonly { harnesses: readonly { id: string; name: string }[] }[]): string =>
  machines.flatMap((one) => one.harnesses).find((one) => one.id === id)?.name ?? harnessName({ id });
