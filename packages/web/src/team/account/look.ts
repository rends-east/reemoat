/** How this device draws the page: attributes on the root, which the tokens answer to. public/theme.js sets them before the first paint. */
export const LOOK_KEY = "reemoat.team.look";

export const LOOK_CHOICES = {
  text: ["12", "13", "14", "15", "16"],
  read: ["same", "12", "13", "14", "15", "16", "17", "18"],
  lines: ["compact", "default", "relaxed"],
  width: ["standard", "wide", "full"],
  density: ["compact", "default", "comfortable"],
  mono: ["system", "menlo", "courier"],
  contrast: ["system", "more"],
} as const;

export type Look = { [K in keyof typeof LOOK_CHOICES]: (typeof LOOK_CHOICES)[K][number] };

export const DEFAULT_LOOK: Look = { text: "14", read: "same", lines: "default", width: "standard", density: "default", mono: "system", contrast: "system" };

const listeners = new Set<() => void>();
let unstored: string | null = null;
let held: { raw: string | null; look: Look } = { raw: null, look: DEFAULT_LOOK };

function stored(): string | null {
  try {
    return unstored ?? window.localStorage.getItem(LOOK_KEY);
  } catch {
    return unstored;
  }
}

export function readLook(raw: string | null): Look {
  let kept: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(raw ?? "null");
    if (typeof parsed === "object" && parsed !== null) kept = parsed as Record<string, unknown>;
  } catch {
    // Not what this page writes.
  }
  const of = <K extends keyof Look>(key: K): Look[K] => ((LOOK_CHOICES[key] as readonly unknown[]).includes(kept[key]) ? (kept[key] as Look[K]) : DEFAULT_LOOK[key]);
  return { text: of("text"), read: of("read"), lines: of("lines"), width: of("width"), density: of("density"), mono: of("mono"), contrast: of("contrast") };
}

export function currentLook(): Look {
  const raw = stored();
  if (raw !== held.raw) held = { raw, look: readLook(raw) };
  return held.look;
}

export const lookIsDefault = (look: Look): boolean => (Object.keys(DEFAULT_LOOK) as (keyof Look)[]).every((key) => look[key] === DEFAULT_LOOK[key]);

export function setLook(change: Partial<Look>): void {
  const look = { ...currentLook(), ...change };
  const raw = JSON.stringify(look);
  try {
    window.localStorage.setItem(LOOK_KEY, raw);
    unstored = null;
  } catch {
    // Kept for this page only.
    unstored = raw;
  }
  for (const key of Object.keys(DEFAULT_LOOK) as (keyof Look)[]) {
    if (look[key] === DEFAULT_LOOK[key]) delete document.documentElement.dataset[key];
    else document.documentElement.dataset[key] = look[key];
  }
  for (const listener of listeners) listener();
}

export function subscribeLook(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
