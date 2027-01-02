import { currentLayers, keysFree } from "../ui/overlay";
import { sending } from "./api";
import { parseRoute } from "./route";
import type { TeamStore } from "./store";

export const ASK_EVERY_MS = 20_000;
export const AFTER_BREAK_MS = 3_000;
const GIVE_UP_MS = 15_000;
const DRAWN_MS = 150;
const RELOADED = "reemoat.team.reloadedFor";

export type Moment = "page" | "shown" | "focus" | "stream";

export function entryOf(html: string): string | null {
  for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) {
    if (!/\stype="module"/i.test(tag)) continue;
    const src = /\ssrc="([^"]+)"/i.exec(tag)?.[1];
    if (src !== undefined) return src;
  }
  return null;
}

export const built = (entry: string | null): boolean => entry !== null && /\/assets\/[^/]+\.js$/.test(entry);

export const newer = (running: string | null, out: string | null, reloaded: string | null): boolean => running !== null && out !== null && out !== running && out !== reloaded;

export const mayAsk = (at: { now: number; last: number; hidden: boolean; asking: boolean; afterBreak: boolean }): boolean =>
  !at.hidden && !at.asking && (at.afterBreak || at.now - at.last >= ASK_EVERY_MS);

export interface AtStake {
  caret: boolean;
  open: boolean;
  unsaved: boolean;
  sending: boolean;
  typed: boolean;
}

export const mayReload = (moment: Moment, stake: AtStake): boolean => moment !== "focus" && !Object.values(stake).some(Boolean);

const NOT_WORDS = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);

function hasWords(element: Element | null): boolean {
  if (element instanceof HTMLTextAreaElement) return element.value.trim() !== "";
  if (element instanceof HTMLInputElement) return !NOT_WORDS.has(element.type) && element.value.trim() !== "";
  return element instanceof HTMLElement && element.isContentEditable && (element.textContent ?? "").trim() !== "";
}

function guarded(): boolean {
  const leaving = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(leaving);
  return leaving.defaultPrevented;
}

async function entryOut(): Promise<string | null> {
  try {
    const response = await fetch(window.location.pathname + window.location.search, { cache: "no-store", signal: AbortSignal.timeout(GIVE_UP_MS) });
    return response.status === 200 ? entryOf(await response.text()) : null;
  } catch {
    return null;
  }
}

export function watchFresh(store: TeamStore): void {
  const running = document.querySelector('script[type="module"][src]')?.getAttribute("src") ?? null;
  if (!built(running)) return;
  const typed = new Set<Element>();
  let found: string | null = null;
  let last = -ASK_EVERY_MS;
  let asking = false;
  let section = parseRoute(window.location.hash).section;

  const reload = (moment: Moment): void => {
    if (found === null || document.visibilityState !== "visible") return;
    const stake: AtStake = {
      caret: hasWords(document.activeElement),
      open: !keysFree(currentLayers()) || document.querySelector('[role="menu"], [role="dialog"]:not([data-peek])') !== null,
      sending: sending(),
      typed: [...typed].some((one) => one.isConnected && hasWords(one)),
      unsaved: guarded(),
    };
    if (!mayReload(moment, stake)) return;
    try {
      window.sessionStorage.setItem(RELOADED, found);
    } catch {
      return;
    }
    window.location.reload();
  };

  const ask = async (moment: Moment, afterBreak = false): Promise<void> => {
    if (!mayAsk({ now: Date.now(), last, hidden: document.visibilityState !== "visible", asking, afterBreak })) return;
    asking = true;
    last = Date.now();
    const out = await entryOut();
    asking = false;
    let reloaded: string | null = null;
    try {
      reloaded = window.sessionStorage.getItem(RELOADED);
    } catch {}
    found = newer(running, out, reloaded) ? out : null;
    if (moment === "shown" || moment === "stream") reload(moment);
  };

  const came = (moment: Moment): void => {
    if (found === null) void ask(moment);
    else reload(moment);
  };

  let draw = 0;
  const drawn = (then: () => void): void => {
    const mine = ++draw;
    const still = (run: () => void): (() => void) => () => void (mine === draw && run());
    window.requestAnimationFrame(still(() => window.requestAnimationFrame(still(() => window.setTimeout(still(then), DRAWN_MS)))));
  };

  window.addEventListener("input", (event) => void (event.target instanceof Element && typed.add(event.target)), true);
  window.addEventListener("focus", () => came("focus"));
  document.addEventListener("visibilitychange", () => void (document.visibilityState === "visible" && came("shown")));
  window.addEventListener("hashchange", () => {
    for (const one of typed) if (!one.isConnected) typed.delete(one);
    const next = parseRoute(window.location.hash).section;
    const moved = next !== section;
    section = next;
    if (found !== null) drawn(() => reload("page"));
    else if (moved) void ask("page");
  });

  let live = store.get().live;
  let broken = false;
  let been = live;
  let wait = 0;
  store.subscribe(() => {
    const now = store.get().live;
    if (now === live) return;
    live = now;
    if (!now) broken = been;
    else {
      been = true;
      if (!broken) return;
      broken = false;
      window.clearTimeout(wait);
      wait = window.setTimeout(() => void ask("stream", true), AFTER_BREAK_MS);
    }
  });
}
