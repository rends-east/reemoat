import type { PropertyValues } from "@reemoat/protocol";
import { createContext, useContext } from "react";
import type { Extras, TaskPatch } from "./api";
import { useTeam, type TeamState, type TeamStore } from "./store";
import type { Task, TaskStatus } from "./types";

export interface Ui {
  newTask(preset?: { status?: TaskStatus; parentId?: string; projectId?: string; agentId?: string; labelIds?: string[]; personId?: string; title?: string; ask?: string; properties?: PropertyValues }): void;
  newWorkspace(): void;
  search(): void;
  help(): void;
  /** A change of status or agent, asked about first when it would start a run. */
  change(task: Task, patch: TaskPatch, make?: (start: boolean) => void): void;
  newAgent(): void;
}

export interface TeamContextValue {
  store: TeamStore;
  ui: Ui;
}

export const TeamContext = createContext<TeamContextValue | null>(null);

export function useApp(): { store: TeamStore; ui: Ui; state: TeamState; extras: Extras | null } {
  const value = useContext(TeamContext)!;
  const state = useTeam(value.store);
  return { store: value.store, ui: value.ui, state, extras: value.store.client.extras };
}
