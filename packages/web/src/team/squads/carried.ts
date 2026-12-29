import type { Taken } from "./types";

export type CarriedCopy = Taken & { squadId: string; workspaceId: string; squadName: string; from: string; to: string };

let held: CarriedCopy | null = null;

/** A squad chosen for another workspace, held over the switch; a reload forgets it. */
export const carriedCopy = {
  set(next: CarriedCopy | null): void {
    held = next;
  },
  get(w: string): CarriedCopy | null {
    return held !== null && held.to === w ? held : null;
  },
};
