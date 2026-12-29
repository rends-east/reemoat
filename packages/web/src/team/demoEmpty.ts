import type { TeamClient } from "./api";
import { SYSTEM } from "./statuses";

/** The stand-in of a workspace with nothing in it, drawn with `?demo=1&empty=1`: every list a group can hold answers empty. Demo data only. */
export function emptied(client: TeamClient): TeamClient {
  const bare = <T extends object>(held: T, patch: Partial<Record<keyof T, unknown>>): T => Object.assign(Object.create(Object.getPrototypeOf(held)), held, patch);
  return bare(client, {
    messengers: bare(client.messengers, { list: async (w: string) => ({ ...(await client.messengers.list(w)), bots: [] }) }),
    git: bare(client.git, { connections: async (w: string) => ({ ...(await client.git.connections(w)), connections: [] }) }),
    tools: bare(client.tools, { list: async () => [] }),
    connections: bare(client.connections, { list: async (w: string | null) => ({ ...(await client.connections.list(w)), connections: [] }) }),
    docs: bare(client.docs, { list: async (w: string, scope: Parameters<TeamClient["docs"]["list"]>[1]) => ({ ...(await client.docs.list(w, scope)), docs: [] }) }),
    automation: bare(client.automation, {
      list: async () => [],
      wakeups: async () => [],
      allWakeups: async () => ({ wakeups: [], total: 0 }),
      get: async (w: string, a: string) => ({ ...(await client.automation.get(w, a)), triggers: [] }),
      firings: async (w: string, a: string, page: Parameters<TeamClient["automation"]["firings"]>[2]) => ({ ...(await client.automation.firings(w, a, page)), firings: [], total: 0 }),
    }),
    squads: bare(client.squads, { list: async () => [] }),
    inbox: async () => [],
    snoozedInbox: async () => [],
    archivedInbox: async () => ({ rows: [], next: null }),
    chat: bare(client.chat, { quickActions: async () => [] }),
    processes: bare(client.processes, {
      list: async (w: string) => (await client.processes.list(w)).filter((one) => one.isDefault).map((one) => ({ ...one, projectIds: [], steps: one.steps.filter((step) => SYSTEM.some((own) => own.key === step.status)) })),
    }),
    statuses: async (w: string) => (await client.statuses(w)).filter((one) => SYSTEM.some((own) => own.key === one.key)),
    labels: async () => [],
    invitations: async () => [],
    projectPeople: async () => [],
    tasks: async () => ({ ...(await client.tasks("")), tasks: [] }),
  } as never);
}
