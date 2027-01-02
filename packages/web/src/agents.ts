import { agentLabel, agentStance, offersTile, startsBare } from "./ui/agentCard";
import type { AgentCapabilities, AgentId, AgentAvailability, SystemInfo } from "./wire";

export type HostRefusal = string | null;

export function hostable(
  harness: AgentId,
  system: SystemInfo,
  routing: AgentCapabilities["routing"],
  nameOf: (id: string) => string = agentLabel,
): HostRefusal {
  if (system.nativeHarness === harness) return null;
  if (system.routable !== true) {
    return system.nativeHarness === null
      ? `${system.displayName} cannot be reached from this machine.`
      : `Only ${nameOf(system.nativeHarness)} can run ${system.displayName} models.`;
  }
  if (routing === null) {
    return `${nameOf(harness)} only runs its own models.`;
  }
  if (routing.hosts !== undefined && system.protocols !== undefined) {
    const hosts = routing.hosts;
    return system.protocols.some((one) => hosts.includes(one)) ? null : cannotRunSystem(harness, system, nameOf);
  }
  if (!routing.supported.includes(system.apiType)) {
    return cannotRunSystem(harness, system, nameOf);
  }
  if (routing.pinsModel === false) {
    return cannotRunSystem(harness, system, nameOf);
  }
  return null;
}

function cannotRunSystem(harness: AgentId, system: SystemInfo, nameOf: (id: string) => string): string {
  return `${nameOf(harness)} cannot run ${system.displayName} models.`;
}

export function offersStripTile(candidate: AgentAvailability): boolean {
  return (
    startsBare(candidate) &&
    offersTile(
      agentStance(
        candidate.available,
        candidate.loggedIn,
        candidate.login?.blocked,
        candidate.lastStartRefusal != null,
      ),
    )
  );
}
