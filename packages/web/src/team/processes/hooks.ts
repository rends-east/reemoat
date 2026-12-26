import type { TeamStep } from "@reemoat/protocol";
import { useApp } from "../context";
import { statusName } from "../statuses";
import type { Status } from "../statuses";
import { allowedStatuses, handlerWords, type Who } from "./model";

export function useWho(): Who {
  const { state } = useApp();
  return {
    agent: (id) => state.agents.find((one) => one.id === id)?.name ?? "An agent that is not shown to you",
    squad: (id) => state.squads.find((one) => one.id === id)?.name ?? "that is gone",
    member: (id) => state.members.find((one) => one.userId === id)?.name || "Somebody",
  };
}

export function useStatusName(): (key: string) => string {
  const { state } = useApp();
  return (key) => statusName(state.statuses, key);
}

export function useAllowed(projectId: string | null | undefined): Status[] {
  const { state } = useApp();
  return allowedStatuses(state.statuses, state.processes, state.projects, projectId);
}

/** Who gets a task entering `status` in that project, in words; null where nobody does. */
export function useStepWords(projectId: string | null | undefined, step: TeamStep | undefined): string | null {
  const { state } = useApp();
  const who = useWho();
  if (step === undefined || step.handler.type === "none") return null;
  if (step.handler.type === "project_lead") {
    const project = state.projects.find((one) => one.id === projectId);
    if (project?.leadId == null) return null;
    return project.leadType === "agent" ? who.agent(project.leadId) : who.member(project.leadId);
  }
  return handlerWords(step.handler, who);
}
