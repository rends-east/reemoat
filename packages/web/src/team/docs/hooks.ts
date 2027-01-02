import { useSyncExternalStore } from "react";
import { useApp } from "../context";
import type { DocsState } from "./box";
import { SIDE_NAME } from "./list";

export function useDocs(): DocsState {
  const { store } = useApp();
  useSyncExternalStore(store.docs.subscribe, store.docs.tick);
  return store.docs.get();
}

export const SIDES = ["all", "workspace", "private"] as const;
export type Side = (typeof SIDES)[number];
export const SIDE_LABEL: Record<Side, string> = { all: "All", ...SIDE_NAME };
export const SIDE_KIND = { workspace: "shared", private: "private" } as const;
export const trailHead = (side: Side, place: keyof typeof SIDE_KIND): string => (side === "all" ? "All documents" : SIDE_NAME[place]);

const KEY = "reemoat.team.docSide";
const heard = new Set<() => void>();
let memory: string | null = null;

const chosenSide = (): Side => {
  let kept = memory;
  try {
    kept = window.localStorage.getItem(KEY) ?? memory;
  } catch {}
  return SIDES.find((one) => one === kept) ?? "all";
};

const setSide = (side: Side): void => {
  memory = side;
  try {
    window.localStorage.setItem(KEY, side);
  } catch {}
  for (const one of heard) one();
};

const hear = (one: () => void): (() => void) => {
  heard.add(one);
  return () => void heard.delete(one);
};

export function useDocSide(): [Side, (side: Side) => void] {
  return [useSyncExternalStore(hear, chosenSide), setSide];
}
