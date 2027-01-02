export type ToastTone = "error" | "ok";

export interface Toast {
  id: number;
  tone: ToastTone;
  text: string;
  key?: string;
  acts?: readonly ToastAct[];
}

export interface ToastAct {
  label: string;
  shortcut?: string;
  href?: string;
  onPress?: () => void;
}

const AUTO_DISMISS_MS: Record<ToastTone, number> = {
  error: 8_000,
  ok: 3_000,
};

const AFTER_HOLD_MS = 3_000;
const timers = new Map<number, ReturnType<typeof setTimeout>>();

const brief = new Set<number>();

const listeners = new Set<() => void>();
let toasts: readonly Toast[] = [];
let nextId = 1;

function announce(): void {
  for (const listener of listeners) listener();
}

export function toast(tone: ToastTone, said: string, acts?: ToastAct | readonly ToastAct[], key?: string, lasts?: number): void {
  const id = nextId++;
  const text = said.replace(/(?<!\.)\.$/, "");
  const held = acts === undefined ? undefined : ("label" in acts ? [acts] : [...acts]).slice(0, 2);
  const stale = (one: Toast): boolean => one.text === text || (key !== undefined && one.key === key);
  toasts = [...toasts.filter((one) => !stale(one)), { id, tone, text, ...(key !== undefined && { key }), ...(held !== undefined && { acts: held }) }].slice(-3);
  announce();
  if (lasts !== undefined) brief.add(id);
  timers.set(id, setTimeout(() => dismiss(id), lasts ?? (held === undefined ? AUTO_DISMISS_MS[tone] : AUTO_DISMISS_MS.error)));
}

export function hold(id: number): void {
  if (!brief.has(id)) stop(id);
}

function stop(id: number): void {
  const timer = timers.get(id);
  if (timer !== undefined) clearTimeout(timer);
  timers.delete(id);
}

export function release(id: number): void {
  if (brief.has(id) || !toasts.some((one) => one.id === id)) return;
  hold(id);
  timers.set(id, setTimeout(() => dismiss(id), AFTER_HOLD_MS));
}

export function dismiss(id: number): void {
  const next = toasts.filter((entry) => entry.id !== id);
  stop(id);
  brief.delete(id);
  if (next.length === toasts.length) return;
  toasts = next;
  announce();
}

export function retire(key: string): void {
  for (const one of toasts) if (one.key === key) dismiss(one.id);
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function snapshot(): readonly Toast[] {
  return toasts;
}
