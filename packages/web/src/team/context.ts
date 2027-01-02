import type { PropertyValues } from "@reemoat/protocol";
import { createContext, useContext } from "react";
import type { Extras, TaskPatch } from "./api";
import { useHours24 } from "./prefs";
import { useTeam, type TeamState, type TeamStore } from "./store";
import type { Task, TaskStatus } from "./types";

export interface Ui {
  newTask(preset?: { status?: TaskStatus; parentId?: string; projectId?: string; agentId?: string; labelIds?: string[]; personId?: string; personIds?: string[]; title?: string; ask?: string; properties?: PropertyValues }): void;
  newWorkspace(): void;
  search(): void;
  help(): void;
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
  useHours24();
  return { store: value.store, ui: value.ui, state, extras: value.store.client.extras };
}
