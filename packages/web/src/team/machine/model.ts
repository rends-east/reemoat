import { offersStripTile } from "../../agents";
import { agentStance, harnessName } from "../../ui/agentCard";
import type { AgentAvailability } from "../../wire";

/** One name for a program on this page: the page's own where it knows the id, else what the machine calls it. */
export const programName = (one: { id: string; name: string }): string => harnessName({ id: one.id, label: one.name });

export function withProgramNames<M extends { harnesses: { id: string; name: string }[] }>(machines: readonly M[]): M[] {
  return machines.map((one) => ({ ...one, harnesses: one.harnesses.map((each) => ({ ...each, name: programName(each) })) }));
}

export const NO_RUNTIME = "No agent is set up on it";

/** A harness this build has only read about. */
export const untried = (agent: AgentAvailability): string | null => (agent.proven === "none" ? "not tried with the real program" : null);

/** The rule by which the app offers to start a chat. */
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

/** A runtime reemoat can run that the machine has not got. */
export interface OtherAgent {
  id: string;
  name: string;
  install: string;
  signIn: string;
  proven: string;
}

/** Some say how in a sentence, which is not offered to copy. */
export const isCommand = (install: string): boolean => /^(npm|pnpm|pip|pipx|uv|brew|curl) /.test(install);

/** By what any machine calls it, since a runtime past the built-in ones is named by its machine alone. */
export const runtimeName = (id: string, machines: readonly { harnesses: readonly { id: string; name: string }[] }[]): string =>
  machines.flatMap((one) => one.harnesses).find((one) => one.id === id)?.name ?? harnessName({ id });
