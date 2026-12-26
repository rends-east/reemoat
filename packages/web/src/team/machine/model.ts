import { offersStripTile } from "../../agents";
import { agentStance } from "../../ui/agentCard";
import type { AgentAvailability } from "../../wire";

export const NO_RUNTIME = "No agent is set up on it";

/** The rule by which the app offers to start a chat. */
/** A harness this build has only read about. */
export const untried = (agent: AgentAvailability): string | null => (agent.proven === "none" ? "not tried with the real program" : null);

export const readyRuntimes = (agents: readonly AgentAvailability[]): AgentAvailability[] => agents.filter(offersStripTile);

/** What a runtime's row says before it is opened. */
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

/** The team server learns a machine's runtimes only when it links, so a new one may be unknown to it. */
export const unlisted = (ready: readonly { id: string }[], listed: readonly { id: string }[]): boolean => ready.length > 0 && !ready.some((one) => listed.some((known) => known.id === one.id));

/** Null while unknown; a machine that cannot be asked is judged by what the server holds. */
export function lacksRuntime(ready: boolean | null, online: boolean, listed: number): boolean {
  if (!online) return false;
  return ready === null ? listed === 0 : !ready;
}
