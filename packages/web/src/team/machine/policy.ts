import { machines as listing, linkMachine, saveMachinePermissions } from "../../cp";
import { ApiError } from "../../http";
import type { MachineLinkGrant } from "../../wire";

export interface Policy {
  /** The machine's own switch, kept while the account's is off. */
  messaging: boolean;
  isolated: boolean;
  /** The account's switch is off, which outranks this machine's. */
  accountOff: boolean;
}

/** What the machine's daemon is handed so that it follows the switches. */
export interface Delivery {
  links: MachineLinkGrant[];
  policy: { messaging: boolean; isolated?: boolean; policyAt?: number } | null;
}

export interface PolicyApi {
  /** Null where the server names no switches for this machine. */
  read(machineId: string): Promise<Policy | null>;
  save(machineId: string, patch: { agentMessaging?: boolean; isolated?: boolean }): Promise<void>;
  delivery(machineId: string): Promise<Delivery>;
}

const delivered = (links: MachineLinkGrant[], said: { messaging?: unknown; isolated?: unknown; policyAt?: unknown }): Delivery => ({
  links,
  policy:
    typeof said.messaging !== "boolean"
      ? null
      : { messaging: said.messaging, ...(typeof said.isolated === "boolean" && { isolated: said.isolated }), ...(typeof said.policyAt === "number" && { policyAt: said.policyAt }) },
});

export function realPolicy(): PolicyApi {
  return {
    read: async (machineId) => {
      const row = (await listing()).machines.find((one) => one.id === machineId);
      if (row?.agentMessagingMachine === undefined) return null;
      return { messaging: row.agentMessagingMachine, isolated: row.agentMessagingIsolated === true, accountOff: row.agentMessagingMachine && row.agentMessaging === false };
    },
    save: async (machineId, patch) => {
      await saveMachinePermissions(machineId, patch);
    },
    delivery: async (machineId) => {
      try {
        const answer = await linkMachine(machineId);
        return delivered(answer.links, answer);
      } catch (cause) {
        // A machine with no pinned key holds no link, and is still told the switch.
        if (!ApiError.isApiError(cause) || cause.code !== "machine_key_missing") throw cause;
        return delivered([], (cause.detail ?? {}) as Record<string, unknown>);
      }
    },
  };
}

export function demoPolicy(): PolicyApi {
  const held = new Map<string, Policy>();
  const of = (machineId: string): Policy => {
    let found = held.get(machineId);
    if (found === undefined) held.set(machineId, (found = { messaging: true, isolated: false, accountOff: false }));
    return found;
  };
  return {
    read: async (machineId) => ({ ...of(machineId) }),
    save: async (machineId, patch) => {
      const policy = of(machineId);
      if (patch.agentMessaging !== undefined) policy.messaging = patch.agentMessaging;
      if (patch.isolated !== undefined) policy.isolated = patch.isolated;
    },
    delivery: async (machineId) => ({ links: [], policy: { messaging: of(machineId).messaging, isolated: of(machineId).isolated, policyAt: Date.now() } }),
  };
}
