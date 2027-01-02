import type { TeamClient } from "./api";
import type { Machine } from "./types";

const HARNESS = [{ id: "claude", name: "Claude Code" }];

export function withoutComputer(client: TeamClient): TeamClient {
  if (typeof window === "undefined") return client;
  const asked = new URLSearchParams(window.location.search);
  const kind = asked.get("computer");
  if (kind !== "none" && kind !== "offline" && kind !== "bare" && kind !== "ready") return client;
  const arrives = Number(asked.get("arrives")) || 0;
  const from = Date.now();
  const came = (): boolean => arrives > 0 && Date.now() - from >= arrives * 1000;
  const own: Machine = { id: "m_laptop", name: "Laptop", online: false, mine: true, harnesses: [] };
  const made = new Set<string>();
  const bare = <T extends object>(held: T, patch: Partial<Record<keyof T, unknown>>): T => Object.assign(Object.create(Object.getPrototypeOf(held)), held, patch);
  const machines = async (w: string): Promise<Machine[]> => {
    const added = (await client.machines(w)).filter((one) => one.id.startsWith("m_demo")).map((one) => ({ ...one, harnesses: kind === "bare" ? one.harnesses : HARNESS }));
    const first = kind === "ready" || came() ? { ...own, online: true, harnesses: HARNESS } : kind === "none" ? null : { ...own, online: kind === "bare" };
    return first === null ? added : [first, ...added];
  };
  return bare(client, {
    machines,
    agents: async (w: string) => (await client.agents(w)).filter((one) => made.has(one.id)),
    createAgent: async (w: string, input: Parameters<TeamClient["createAgent"]>[1]) => {
      const agent = await client.createAgent(w, input);
      made.add(agent.id);
      return agent;
    },
    chat: bare(client.chat, { list: async (w: string) => (await client.chat.list(w)).filter((one) => made.has(one.agentId)) }),
    tasks: async () => ({ ...(await client.tasks("")), tasks: [] }),
    inbox: async () => [],
  } as never);
}
