let keyed = false;

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  const used = (key: boolean): void => {
    keyed = key;
    if (typeof document !== "undefined") document.documentElement?.setAttribute("data-by", key ? "key" : "pointer");
  };
  used(false);
  window.addEventListener("keydown", (event) => !["Shift", "Control", "Alt", "Meta"].includes(event.key) && used(true), true);
  window.addEventListener("pointerdown", () => used(false), true);
}

export const hushRing = (): void => document.documentElement.setAttribute("data-by", "pointer");

export const openedByKey = (): boolean => keyed;
