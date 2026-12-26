/** Where a set of tasks is looked at, and how it was last shown there on this device; no React. */
import { DEFAULT_DEFINITION, readDefinition, type ViewDefinition, type ViewPlace } from "@reemoat/protocol";
import { RECENT_PREFIX, type Shelf } from "./recent";

export const BUILTIN = ["all", "mine", "working", "subscribed"] as const;
export type Builtin = (typeof BUILTIN)[number];
export const BUILTIN_NAME: Record<Builtin, string> = { all: "All tasks", mine: "My tasks", working: "Working now", subscribed: "Subscribed" };
export const isBuiltin = (id: string): id is Builtin => (BUILTIN as readonly string[]).includes(id);

const DISPLAY_PREFIX = "reemoat.team.display.";

export function builtinDefinition(id: Builtin | "project"): ViewDefinition {
  const rule = id === "working" ? { field: "working" as const, values: ["true"] } : id === "subscribed" ? { field: "relation" as const, values: ["subscribed"] } : null;
  return { ...DEFAULT_DEFINITION, filter: { match: "all", rules: rule === null ? [] : [rule] } };
}

export const builtinPlace = (id: Builtin): ViewPlace => (id === "mine" ? { scope: "my", qualifier: "any" } : { scope: "workspace" });

/** `place` is a built-in view's id or `project:<id>`. */
export function readDisplay(shelf: Shelf, w: string, place: string, statuses?: readonly string[]): ViewDefinition {
  const fallback = builtinDefinition(isBuiltin(place) ? place : "project");
  try {
    const stored = shelf.getItem(`${DISPLAY_PREFIX}${w}.${place}`);
    if (stored === null) return fallback;
    const read = readDefinition(JSON.parse(stored), statuses);
    return read.ok ? read.definition : fallback;
  } catch {
    return fallback;
  }
}

export function writeDisplay(shelf: Shelf, w: string, place: string, definition: ViewDefinition): void {
  try {
    shelf.setItem(`${DISPLAY_PREFIX}${w}.${place}`, JSON.stringify(definition));
  } catch {
    // Kept for the life of the page only.
  }
}

/** At sign-out: how things were shown and what was opened are the person's. */
export function wipeDevice(storage: Shelf & { readonly length: number; key(index: number): string | null }): void {
  try {
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
    for (const key of keys) if (key !== null && (key.startsWith(DISPLAY_PREFIX) || key.startsWith(RECENT_PREFIX))) storage.removeItem(key);
  } catch {
    // Storage refused: nothing of it was written either.
  }
}
