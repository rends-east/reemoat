export type Theme = "light" | "dark";

export const THEME_KEY = "reemoat.theme";

let held: Theme = "light";
let shown: Theme = "light";
const listeners = new Set<() => void>();

export function chosenTheme(): Theme {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {}
  return held;
}

export function currentTheme(): Theme {
  return shown;
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setTheme(theme: Theme): void {
  held = theme;
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {}
  apply();
}

export function installTheme(): void {
  apply();
  window.addEventListener("storage", (event) => {
    if (event.key === THEME_KEY || event.key === null) apply();
  });
}

function apply(): void {
  const next = chosenTheme();
  const root = document.documentElement;
  if (root.dataset["theme"] !== next) swap(root, next);
  shown = next;
  const meta = document.querySelector('meta[name="theme-color"]');
  const ink = getComputedStyle(root).getPropertyValue("--color-ink").trim();
  if (meta !== null && ink !== "") meta.setAttribute("content", ink);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", next);
  for (const listener of listeners) listener();
}

function swap(root: HTMLElement, next: Theme): void {
  root.dataset["themeSwap"] = "";
  root.dataset["theme"] = next;
  void getComputedStyle(document.body).backgroundColor;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      delete root.dataset["themeSwap"];
    }),
  );
}
