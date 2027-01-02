export type FirstPage = "agents" | "chat" | "working" | "subscribed" | "involved";

export interface FirstFacts {
  writes: boolean;
  agents: number;
  tasks: number;
  usable?: number;
}

export interface First {
  film: boolean;
  button: string | null;
  opens: "agent" | "pick" | "task" | "follow" | null;
}

const NOTHING: First = { film: false, button: null, opens: null };

export function firstOf(page: FirstPage, facts: FirstFacts): First {
  if (page === "subscribed") return facts.writes || facts.tasks > 0 ? { film: true, button: "Follow a task", opens: "follow" } : NOTHING;
  if (page === "working") return facts.writes ? { film: true, button: "Give an agent a task", opens: "task" } : { ...NOTHING, film: true };
  if (page === "chat" && (facts.usable ?? 0) > 0) return { film: true, button: "Start a chat", opens: "pick" };
  if (page === "involved") return facts.writes ? { film: true, button: "Give your agent a task", opens: "task" } : NOTHING;
  if (!facts.writes) return NOTHING;
  if (page === "chat") return { film: true, button: "Start a chat", opens: "agent" };
  return { film: facts.agents === 0, button: "Create your first agent", opens: "agent" };
}

const CUSTOM = "A custom one you set up yourself.";

export const NEED_AGENT = {
  title: "You need an agent to chat with",
  basic: "Create a basic agent",
  custom: "Create a custom agent",
  name: "Assistant",
  about: "Answers questions and does tasks",
  noMachine: `A basic agent is ready as soon as you add a computer. ${CUSTOM}`,
  offline: `A basic agent is ready as soon as a computer is online. ${CUSTOM}`,
  bare: `A basic agent is ready as soon as a computer has a coding agent installed. ${CUSTOM}`,
  head: "New agent for your chat",
} as const;

export function needAgentLine(mine: readonly { online: boolean }[], runs: { machine: string; runtime: string } | null): string {
  if (runs !== null) return `A basic agent is ready at once: it runs on ${runs.machine} with ${runs.runtime}. ${CUSTOM}`;
  if (mine.length === 0) return NEED_AGENT.noMachine;
  return mine.some((one) => one.online) ? NEED_AGENT.bare : NEED_AGENT.offline;
}

export const keepsForChat = (route: { section: string; page: string; id: string | null }): boolean =>
  route.section === "team" && ((route.page === "agents" && route.id === "new") || route.page === "machines" || route.page === "runtimes");
