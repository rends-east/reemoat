export type ToastTone = "error" | "ok";

export interface Toast {
  id: number;
  tone: ToastTone;
  text: string;
  /** Up to two acts: a link, or a press that does something. */
  acts?: readonly ToastAct[];
}

export interface ToastAct {
  label: string;
  href?: string;
  onPress?: () => void;
}

const AUTO_DISMISS_MS: Record<ToastTone, number> = {
  // Long enough to read a daemon's error message, which is often a sentence.
  error: 8_000,
  ok: 3_000,
};

/** A toast with an act stays long, and longer while the pointer or the focus is in it. */
const AFTER_HOLD_MS = 3_000;
const timers = new Map<number, ReturnType<typeof setTimeout>>();

const listeners = new Set<() => void>();
let toasts: readonly Toast[] = [];
let nextId = 1;

function announce(): void {
  for (const listener of listeners) listener();
}

export function toast(tone: ToastTone, text: string, acts?: ToastAct | readonly ToastAct[]): void {
  const id = nextId++;
  const held = acts === undefined ? undefined : ("label" in acts ? [acts] : [...acts]).slice(0, 2);
  // Deduplicated by text, so a failing poll cannot stack identical toasts.
  toasts = [...toasts.filter((existing) => existing.text !== text), { id, tone, text, ...(held !== undefined && { acts: held }) }].slice(-3);
  announce();
  timers.set(id, setTimeout(() => dismiss(id), held === undefined ? AUTO_DISMISS_MS[tone] : AUTO_DISMISS_MS.error));
}

/** The pointer or the focus is in the toast: it stays. */
export function hold(id: number): void {
  const timer = timers.get(id);
  if (timer !== undefined) clearTimeout(timer);
  timers.delete(id);
}

/** They left it: a few more seconds. */
export function release(id: number): void {
  if (!toasts.some((one) => one.id === id)) return;
  hold(id);
  timers.set(id, setTimeout(() => dismiss(id), AFTER_HOLD_MS));
}

export function dismiss(id: number): void {
  const next = toasts.filter((entry) => entry.id !== id);
  hold(id);
  if (next.length === toasts.length) return;
  toasts = next;
  announce();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function snapshot(): readonly Toast[] {
  return toasts;
}
