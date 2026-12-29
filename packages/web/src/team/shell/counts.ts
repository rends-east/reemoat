import type { TeamState } from "../store";
import type { Section } from "../route";

export interface NavCounts {
  work: number;
  chat: number;
  /** Runs that wait for a machine that is offline. */
  team: number;
  /** Unread in the other workspaces and invitations that wait. */
  workspaces: number;
  /** What the drawer shows, summed. */
  burger: number;
}

/** The one place the left menu is counted: the rail, the workspace mark and the burger all read these, so the sums agree. */
export function navCounts(state: Pick<TeamState, "inbox" | "tasks" | "agents" | "elsewhere" | "workspace" | "invitations">, chatUnread: number, section: Section | null = null, badge = true): NavCounts {
  // `badge` is the person's choice, on this device, of whether Work carries its unread count.
  const work = badge ? (state.inbox?.filter((row) => row.unread).length ?? 0) : 0;
  const chat = section === "chat" ? 0 : chatUnread;
  const team = state.tasks.filter((task) => task.run?.status === "queued" && state.agents.find((agent) => agent.id === task.run?.agentId)?.online === false).length;
  let other = 0;
  for (const [id, count] of state.elsewhere) if (id !== state.workspace?.id) other += count;
  const workspaces = other + state.invitations.length;
  return { work, chat, team, workspaces, burger: work + chat + team + workspaces };
}

/** The figure drawn in a count: a number, "99+" above 99. */
export const countFigure = (count: number): string => (count > 99 ? "99+" : String(count));
