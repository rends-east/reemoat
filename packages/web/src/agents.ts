import { agentLabel, agentStance, offersTile, startsBare } from "./ui/agentCard";
import type { AgentCapabilities, AgentId, AgentAvailability, SystemInfo } from "./wire";

export type HostRefusal = string | null;

/** Mirrors hostable in src/acp/systems.ts; routing null means the harness is never re-pointed. */
export function hostable(
  harness: AgentId,
  system: SystemInfo,
  routing: AgentCapabilities["routing"],
  nameOf: (id: string) => string = agentLabel,
): HostRefusal {
  if (system.nativeHarness === harness) return null;
  // Absent (an older daemon) counts as not routable.
  if (system.routable !== true) {
    return system.nativeHarness === null
      ? `${system.displayName} cannot be reached from this machine.`
      : `Only ${nameOf(system.nativeHarness)} can run ${system.displayName} models.`;
  }
  if (routing === null) {
    return `${nameOf(harness)} only runs its own models.`;
  }
  // A daemon that names protocols on both sides is read by them alone; what follows is what an older one sends.
  if (routing.hosts !== undefined && system.protocols !== undefined) {
    const hosts = routing.hosts;
    return system.protocols.some((one) => hosts.includes(one)) ? null : cannotRunSystem(harness, system, nameOf);
  }
  if (!routing.supported.includes(system.apiType)) {
    return cannotRunSystem(harness, system, nameOf);
  }
  // Absent pinsModel means yes: an older daemon only routes harnesses that pin.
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
        // Any recorded start refusal removes the tile, routed or bare: a tile is a bare start.
        candidate.lastStartRefusal != null,
      ),
    )
  );
}
