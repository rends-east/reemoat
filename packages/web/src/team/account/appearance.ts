import { chosenTheme, setTheme, type Theme } from "../../theme.js";

export type Appearance = Theme | "system";

export const APPEARANCES: readonly { value: Appearance; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "As the system" },
];

const KEY = "reemoat.team.appearance";
const DARK = "(prefers-color-scheme: dark)";

function follows(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "system";
  } catch {
    return false;
  }
}

export const appearance = (): Appearance => (follows() ? "system" : chosenTheme());

const systemTheme = (): Theme => (window.matchMedia?.(DARK).matches === true ? "dark" : "light");

export function chooseAppearance(next: Appearance): void {
  try {
    if (next === "system") window.localStorage.setItem(KEY, "system");
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage refused: the choice holds for this page as far as theme.ts keeps it.
  }
  setTheme(next === "system" ? systemTheme() : next);
}

/** The resolved theme is written where theme.js reads it, so the first paint of the next load is the last one seen. */
export function followSystem(): () => void {
  const apply = (): void => {
    if (follows()) setTheme(systemTheme());
  };
  apply();
  const media = window.matchMedia?.(DARK);
  media?.addEventListener("change", apply);
  return () => media?.removeEventListener("change", apply);
}
