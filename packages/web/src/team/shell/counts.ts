import type { TeamState } from "../store";
import type { Section } from "../route";

export interface NavCounts {
  work: number;
  chat: number;
  team: number;
  workspaces: number;
  burger: number;
}

export function navCounts(state: Pick<TeamState, "inbox" | "tasks" | "agents" | "elsewhere" | "workspace" | "invitations">, chatUnread: number, section: Section | null = null, badge = true): NavCounts {
  const work = badge ? (state.inbox?.filter((row) => row.unread).length ?? 0) : 0;
  const chat = section === "chat" ? 0 : chatUnread;
  const team = state.tasks.filter((task) => task.run?.status === "queued" && state.agents.find((agent) => agent.id === task.run?.agentId)?.online === false).length;
  let other = 0;
  for (const [id, count] of state.elsewhere) if (id !== state.workspace?.id) other += count;
  const workspaces = other + state.invitations.length;
  return { work, chat, team, workspaces, burger: work + chat + team + workspaces };
}

export const countFigure = (count: number): string => (count > 99 ? "99+" : String(count));
