import { useEffect, useRef } from "react";
import { isBareKey, isTypingInto } from "./keys.js";

export type LayerKind = "ask" | "menu" | "sheet";

export interface Layer {
  readonly id: number;
  readonly kind: LayerKind;
}

export function escapeAction(
  layers: readonly Layer[],
  typing: boolean,
): { dismiss: number | null; stop: boolean } {
  if (typing) return { dismiss: null, stop: false };
  const top = layers.at(-1);
  if (top === undefined) return { dismiss: null, stop: false };
  return { dismiss: top.id, stop: true };
}

export function shortcutsEnabled(layers: readonly Layer[]): boolean {
  return !layers.some((layer) => layer.kind === "sheet");
}

export function keysFree(layers: readonly Layer[]): boolean {
  return !layers.some((layer) => layer.kind === "menu" || layer.kind === "sheet");
}

export function decisionShortcutsEnabled(layers: readonly Layer[]): boolean {
  return !layers.some((layer) => layer.kind !== "ask");
}

export const LAYER = {
  header: "z-30",
  menu: "z-40",
  overlay: "z-50",
  toast: "z-60",
  quiet: "z-35",
} as const;

export function layerRank(name: keyof typeof LAYER): number {
  return Number(LAYER[name].slice("z-".length));
}

interface Entry {
  readonly layer: Layer;
  readonly onDismiss: () => void;
}

let entries: Entry[] = [];
let published: readonly Layer[] = [];
let nextId = 1;
let listening = false;

export function currentLayers(): readonly Layer[] {
  return published;
}

const listeners = new Set<() => void>();

export function subscribeLayers(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function republish(): void {
  published = entries.map((entry) => entry.layer);
  for (const listener of listeners) listener();
}

const INERT_AFTER_MS = 300;

let inertTimer: number | undefined;

function syncInert(): void {
  const root = document.getElementById("root");
  if (root === null) return;
  const covering = entries.some((entry) => entry.layer.kind === "sheet");
  window.clearTimeout(inertTimer);
  if (!covering) {
    root.removeAttribute("inert");
    return;
  }
  if (root.hasAttribute("inert")) return;
  const held = document.activeElement;
  if (held instanceof HTMLElement && root.contains(held)) held.blur();
  inertTimer = window.setTimeout(() => root.setAttribute("inert", ""), INERT_AFTER_MS);
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key !== "Escape" || !isBareKey(event)) return;
  const action = escapeAction(published, isTypingInto(event.target));
  if (action.dismiss === null) return;
  const entry = entries.find((candidate) => candidate.layer.id === action.dismiss);
  if (action.stop) {
    event.stopPropagation();
    event.preventDefault();
  }
  entry?.onDismiss();
}

function push(kind: LayerKind, onDismiss: () => void): number {
  const id = nextId++;
  entries = [...entries, { layer: { id, kind }, onDismiss }];
  republish();
  if (!listening) {
    window.addEventListener("keydown", onKeyDown, true);
    listening = true;
  }
  syncInert();
  return id;
}

function pop(id: number): void {
  entries = entries.filter((entry) => entry.layer.id !== id);
  republish();
  if (entries.length === 0 && listening) {
    window.removeEventListener("keydown", onKeyDown, true);
    listening = false;
  }
  syncInert();
}

export function useDismissible(kind: LayerKind, onDismiss: () => void, active: boolean): { readonly current: number | null } {
  const latest = useRef(onDismiss);
  latest.current = onDismiss;
  const held = useRef<number | null>(null);
  useEffect(() => {
    if (!active) return;
    const id = push(kind, () => latest.current());
    held.current = id;
    return () => {
      held.current = null;
      pop(id);
    };
  }, [kind, active]);
  return held;
}

export const DARK_EDGE = "[:root[data-theme=dark]_&]:border [:root[data-theme=dark]_&]:border-edge";
