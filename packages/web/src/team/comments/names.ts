import { useMemo } from "react";
import { useApp } from "../context";
import { statusName } from "../statuses";
import type { Names } from "../talk";

export function useNames(): Names {
  const { state } = useApp();
  return useMemo(
    () => ({
      person: (id) => {
        const member = state.members.find((one) => one.userId === id);
        return member?.name || member?.email || (id === state.me?.id ? state.me.name : "Somebody");
      },
      agent: (id) => state.agents.find((one) => one.id === id)?.name ?? "an agent",
      project: (id) => state.projects.find((one) => one.id === id)?.name ?? "another project",
      status: (value) => statusName(state.statuses, value),
      task: (id) => state.tasks.find((one) => one.id === id)?.key ?? "another task",
      squad: (id) => state.squads.find((one) => one.id === id)?.name ?? "an archived squad",
      label: (id) => state.labels.find((one) => one.id === id)?.name ?? "a deleted label",
    }),
    [state.members, state.agents, state.projects, state.me, state.tasks, state.labels, state.squads, state.statuses],
  );
}
