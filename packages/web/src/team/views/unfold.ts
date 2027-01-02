import { useSyncExternalStore } from "react";

const PREFIX = "reemoat.team.display.open-views.";
const listeners = new Set<() => void>();
const subscribe = (listener: () => void): (() => void) => (listeners.add(listener), () => void listeners.delete(listener));

function stored(workspace: string): string {
  try {
    return window.localStorage.getItem(`${PREFIX}${workspace}`) ?? "[]";
  } catch {
    return "[]";
  }
}

function parsed(text: string): string[] {
  try {
    const read: unknown = JSON.parse(text);
    return Array.isArray(read) ? read.filter((one): one is string => typeof one === "string") : [];
  } catch {
    return [];
  }
}

export function useOpenViews(workspace: string): { open: string[]; toggle: (id: string) => void } {
  const open = parsed(useSyncExternalStore(subscribe, () => stored(workspace), () => "[]"));
  return {
    open,
    toggle: (id) => {
      const next = open.includes(id) ? open.filter((one) => one !== id) : [...open, id];
      try {
        window.localStorage.setItem(`${PREFIX}${workspace}`, JSON.stringify(next));
      } catch {
        return;
      }
      for (const listener of listeners) listener();
    },
  };
}
