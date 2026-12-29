import { slugOf } from "./address";

/** Scrolls to one setting once its section has drawn it, and lights it. */
const LIT_MS = 1600;
const WAIT_MS = 4000;

export const REVEAL_EVENT = "reemoat:reveal";

export function reveal(section: string, setting: string): void {
  window.dispatchEvent(new Event(REVEAL_EVENT));
  const until = Date.now() + WAIT_MS;
  const look = (): void => {
    const rows = document.querySelectorAll<HTMLElement>(`[data-settings-page="${section}"] [data-setting]`);
    const found = [...rows].find((one) => slugOf(one.dataset["setting"] ?? "") === setting);
    if (found === undefined) {
      if (Date.now() < until) window.setTimeout(look, 100);
      return;
    }
    found.scrollIntoView({ block: "center" });
    found.setAttribute("data-lit", "");
    window.setTimeout(() => found.removeAttribute("data-lit"), LIT_MS);
  };
  window.setTimeout(look, 50);
}
