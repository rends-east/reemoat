import { SideSection } from "@reemoat/ui";
import { useSyncExternalStore, type ReactNode } from "react";

const listeners = new Set<() => void>();
const kept = new Map<string, boolean>();

function read(id: string): boolean {
  const held = kept.get(id);
  if (held !== undefined) return held;
  try {
    return window.localStorage.getItem(`reemoat.team.task.fold.${id}`) !== "1";
  } catch {
    return true;
  }
}

function write(id: string, open: boolean): void {
  kept.set(id, open);
  try {
    window.localStorage.setItem(`reemoat.team.task.fold.${id}`, open ? "0" : "1");
  } catch {
    // Kept for this page only.
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** A section of the task's panel, folded or not as this device last left it; every reader of one id hears a change. */
export function useFold(id: string): [boolean, (next: boolean) => void] {
  return [useSyncExternalStore(subscribe, () => read(id)), (next) => write(id, next)];
}

export function Fold({ id, title, act, children }: { id: string; title: string; act?: ReactNode; children: ReactNode }): ReactNode {
  const [open, set] = useFold(id);
  return (
    <SideSection title={title} open={open} onToggle={() => set(!open)} act={act}>
      {children}
    </SideSection>
  );
}
