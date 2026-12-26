/** Scrolls to one setting once its section has drawn it, and lights it. */
const LIT_MS = 1600;
const WAIT_MS = 4000;

export const REVEAL_EVENT = "reemoat:reveal";

export function reveal(section: string, setting: string): void {
  window.dispatchEvent(new Event(REVEAL_EVENT));
  const until = Date.now() + WAIT_MS;
  const look = (): void => {
    const found = document.querySelector<HTMLElement>(`[data-settings-page="${section}"] [data-setting="${CSS.escape(setting)}"]`);
    if (found === null) {
      if (Date.now() < until) window.setTimeout(look, 100);
      return;
    }
    found.scrollIntoView({ block: "center" });
    found.setAttribute("data-lit", "");
    window.setTimeout(() => found.removeAttribute("data-lit"), LIT_MS);
  };
  window.setTimeout(look, 50);
}
