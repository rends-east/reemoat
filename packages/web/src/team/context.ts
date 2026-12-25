import { createContext, useContext } from "react";
import type { Extras } from "./api";
import { useTeam, type TeamState, type TeamStore } from "./store";
import type { TaskStatus } from "./types";

export interface Ui {
  newTask(preset?: { status?: TaskStatus; parentId?: string; projectId?: string }): void;
  newWorkspace(): void;
  search(): void;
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
