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
      onPick: () => void;
    }
  | { kind: "sub"; label: string; icon?: MenuIcon; mark?: ReactNode; value?: string; items: MenuItem[]; search?: boolean }
  | { kind: "pick"; label: string; mark?: ReactNode; checked: boolean; /** Some of several have it: drawn as a dash. */ mixed?: boolean; onPick: () => void; keep?: boolean }
  | { kind: "custom"; label: string; render: (close: () => void) => ReactNode; /** Content with its own controls (a calendar) has 16 round it, not the rows' 4. */ pad?: boolean }
  | { kind: "line" }
  | { kind: "heading"; label: string };

export interface Searchable {
  label: string;
  description?: string | null | undefined;
  disabled?: boolean | undefined;
}

/**
 * A typed query's list and the row Enter takes. Labels that match are the whole list; descriptions are read only when none does.
 * Enter takes a label that begins with the words before one that contains them, and never a refused item.
 */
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

/** The same for a menu's rows: only acts, submenus and picks are searched, flat, with an act's hint as its description. */
export function searchMenu(items: readonly MenuItem[], query: string): { shown: MenuItem[]; take: number | null } {
  if (query.trim() === "") return { shown: [...items], take: null };
  const rows = items.flatMap((item): { item: MenuItem; label: string; description?: string | undefined; disabled?: boolean | undefined }[] =>
    item.kind === "act" ? [{ item, label: item.label, description: item.hint, disabled: item.disabled }]
    : item.kind === "sub" || item.kind === "pick" ? [{ item, label: item.label }]
    : [],
  );
  const found = searchItems(rows, query);
  return { shown: found.shown.map((row) => row.item), take: found.take };
}

/** The submenus a path of labels leads through in the items as they are now, stopping at the last level that still exists. */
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

/** Keeps a line only between two rows, and a heading only above one, so a menu never starts or ends on a rule. */
export function tidy(items: readonly MenuItem[]): MenuItem[] {
  const out: MenuItem[] = [];
  for (const item of items) {
    if (item.kind === "line" && (out.length === 0 || out.at(-1)?.kind === "line")) continue;
    out.push(item);
  }
  while (out.at(-1)?.kind === "line") out.pop();
  return out;
}

/** The row a typed prefix lands on: the same letter again steps through the rows that start with it. */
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
