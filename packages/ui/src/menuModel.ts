import type { ComponentType, ReactNode } from "react";

export type MenuIcon = ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;

export type MenuItem =
  | {
      kind: "act";
      label: string;
      icon?: MenuIcon;
      mark?: ReactNode;
      value?: string;
      hint?: string;
      danger?: boolean;
      disabled?: boolean;
      aside?: boolean;
      keep?: "one";
      onPick: () => void;
    }
  | { kind: "sub"; label: string; icon?: MenuIcon; mark?: ReactNode; value?: string; items: MenuItem[]; search?: boolean; words?: readonly string[] }
  | { kind: "pick"; label: string; mark?: ReactNode; value?: string; hint?: string; checked: boolean; mixed?: boolean; disabled?: boolean; aside?: boolean; onPick: () => void; keep?: boolean | "one" }
  | { kind: "custom"; label: string; render: (close: () => void, done: () => void) => ReactNode; pad?: boolean | "none" }
  | { kind: "line"; label?: string }
  | { kind: "heading"; label: string };

export interface Searchable {
  label: string;
  description?: string | null | undefined;
  disabled?: boolean | undefined;
}

export function searchItems<T extends Searchable>(items: readonly T[], query: string): { shown: T[]; take: number | null } {
  const needle = query.trim().toLowerCase();
  if (needle === "") return { shown: [...items], take: null };
  const byLabel = items.filter((item) => item.label.toLowerCase().includes(needle));
  const shown = byLabel.length > 0 ? byLabel : items.filter((item) => (item.description ?? "").toLowerCase().includes(needle));
  const free = (at: number): boolean => shown[at]?.disabled !== true;
  const begins = shown.findIndex((item, at) => free(at) && item.label.toLowerCase().startsWith(needle));
  const any = shown.findIndex((_, at) => free(at));
  return { shown, take: begins >= 0 ? begins : any >= 0 ? any : null };
}

export function searchMenu(items: readonly MenuItem[], query: string): { shown: MenuItem[]; take: number | null } {
  if (query.trim() === "") return { shown: [...items], take: null };
  const rows = items.filter((item) => !((item.kind === "act" || item.kind === "pick") && item.aside === true)).flatMap((item): { item: MenuItem; label: string; description?: string | undefined; disabled?: boolean | undefined }[] =>
    item.kind === "act" ? [{ item, label: item.label, description: item.hint, disabled: item.disabled }]
    : item.kind === "sub" ? [{ item, label: item.label }]
    : item.kind === "pick" ? [{ item, label: item.label, description: item.hint, disabled: item.disabled }]
    : [],
  );
  const found = searchItems(rows, query);
  return { shown: found.shown.map((row) => row.item), take: found.take };
}

export function resolvePath(items: readonly MenuItem[], path: readonly string[]): Extract<MenuItem, { kind: "sub" }>[] {
  const subs: Extract<MenuItem, { kind: "sub" }>[] = [];
  let level: readonly MenuItem[] = items;
  for (const label of path) {
    const next = level.find((item): item is Extract<MenuItem, { kind: "sub" }> => item.kind === "sub" && item.label === label);
    if (next === undefined) break;
    subs.push(next);
    level = next.items;
  }
  return subs;
}

export function tidy(items: readonly MenuItem[]): MenuItem[] {
  const out: MenuItem[] = [];
  for (const item of items) {
    if (item.kind === "line" && (out.length === 0 || out.at(-1)?.kind === "line")) continue;
    out.push(item);
  }
  while (out.at(-1)?.kind === "line") out.pop();
  return out;
}

export function typeahead(labels: readonly string[], current: number, typed: string): number | null {
  const text = typed.toLowerCase();
  if (text === "" || labels.length === 0) return null;
  const same = [...text].every((char) => char === text[0]);
  const prefix = same ? (text[0] ?? "") : text;
  const from = same ? current + 1 : Math.max(current, 0);
  for (let step = 0; step < labels.length; step += 1) {
    const at = (from + step) % labels.length;
    if ((labels[at] ?? "").toLowerCase().startsWith(prefix)) return at;
  }
  return null;
}
