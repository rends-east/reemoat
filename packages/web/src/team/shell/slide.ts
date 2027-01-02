import { useEffect } from "react";
import { parseRoute, type Route } from "../route";
import { came, stamp, stamped, tookBack, wayBack } from "./back";

export type Motion = "enter" | "leave" | "none";

const TEAM_LISTS: readonly string[] = ["", "agents", "people", "squads", "skills", "apps", "runtimes"];
const TEAM_PAGES: readonly string[] = ["agents", "squads", "skills", "machines"];
const TASK = 2;

function depth({ section, page, id, sub, outside }: Route): number | null {
  if (outside !== null) return null;
  if (section === "work") {
    if (page === "" || page === "mine" || page === "views" || page === "inbox") return 0;
    if (page === "projects") return id === null ? 0 : 1;
    if (page === "of") return 1;
    if (page === "task") return id === null ? null : TASK;
    return page === "session" ? 3 : null;
  }
  if (section === "team") {
    if (id === null) return TEAM_LISTS.includes(page) ? 0 : null;
    if (id === "new" || id === "import") return null;
    if (page === "apps") return sub === undefined ? 1 : 2;
    return TEAM_PAGES.includes(page) ? 1 : page === "people" ? 0 : null;
  }
  if (section === "docs") return page === "d" ? 2 : page === "f" ? 1 : page === "" ? 0 : null;
  if (section === "automations") return id === null ? 0 : page === "a" ? 1 : null;
  if (section === "settings") return (page === "processes" || page === "mcp") && id !== null ? 1 : 0;
  return null;
}

export function motion(before: Route, after: Route, via: { subtask?: boolean; returns?: boolean } = {}): Motion {
  if (before.section !== after.section || before.slug !== after.slug) return "none";
  const from = depth(before);
  const to = depth(after);
  if (from === null || to === null) return "none";
  if (to !== from) return to > from ? "enter" : "leave";
  if (before.section !== "work" || from !== TASK || before.id === after.id) return "none";
  return via.returns === true ? "leave" : via.subtask === true ? "enter" : "none";
}

export const EASE = "cubic-bezier(0.3, 0.15, 0.4, 1)";
export const ENTER_MS = 350;
export const LEAVE_MS = 300;
const FADE_MS = 120;
const DRIFT = 0.06;
const DIM = 0.12;
const EDGE = 24;
const PATIENCE = 120;
const RECENT = 1000;

interface Scrolled {
  path: number[];
  top: number;
  left: number;
}

function scrolledIn(main: HTMLElement): Scrolled[] {
  const path = (element: Element): number[] => (element === main || element.parentElement === null ? [] : [...path(element.parentElement), Array.prototype.indexOf.call(element.parentElement.children, element)]);
  return [...main.querySelectorAll("*")].flatMap((one) => (one.scrollTop === 0 && one.scrollLeft === 0 ? [] : [{ path: path(one), top: one.scrollTop, left: one.scrollLeft }]));
}

function restore(main: HTMLElement, saved: readonly Scrolled[]): () => void {
  let frame = 0;
  let tries = 30;
  const stop = (): void => {
    window.cancelAnimationFrame(frame);
    window.removeEventListener("wheel", stop, true);
    window.removeEventListener("pointerdown", stop, true);
  };
  const step = (): void => {
    let short = 0;
    for (const { path, top, left } of saved) {
      const element = path.reduce<Element | undefined>((held, index) => held?.children[index], main);
      if (element !== undefined) {
        element.scrollTop = top;
        element.scrollLeft = left;
      }
      if (element === undefined || Math.abs(element.scrollTop - top) > 1 || Math.abs(element.scrollLeft - left) > 1) short += 1;
    }
    tries -= 1;
    if (short > 0 && tries > 0) frame = window.requestAnimationFrame(step);
    else stop();
  };
  window.addEventListener("wheel", stop, true);
  window.addEventListener("pointerdown", stop, true);
  frame = window.requestAnimationFrame(step);
  return stop;
}

function layer(main: HTMLElement, element: HTMLElement, order: number): HTMLElement {
  Object.assign(element.style, { position: "absolute", top: `${main.offsetTop}px`, left: `${main.offsetLeft}px`, width: `${main.offsetWidth}px`, height: `${main.offsetHeight}px`, zIndex: String(order), pointerEvents: "none" });
  element.setAttribute("aria-hidden", "true");
  element.setAttribute("inert", "");
  return element;
}

const WORN = ["background-color", "background-image", "color", "opacity", "visibility", "box-shadow", "border-color", "outline", "outline-offset", "filter", "transform", "scale", "text-decoration-color", "mask-image"];

function pointedAt(main: HTMLElement): Set<Element> {
  const chain = new Set<Element>(main.querySelectorAll(":hover, :focus-within"));
  const near = [...chain].find((one) => one.matches("[data-card], [data-row], [data-sub], article, tr, li, a, button"));
  for (const one of near?.querySelectorAll("*") ?? []) chain.add(one);
  return chain;
}

function pictureOf(main: HTMLElement): { picture: HTMLElement; settle: () => void } {
  const copy = main.cloneNode(true) as HTMLElement;
  const scrolled: [Element, number, number][] = [];
  const box = main.getBoundingClientRect();
  const pruned: [HTMLElement, DOMRect][] = [];
  const worn: [Element, string][] = [];
  const pointed = pointedAt(main);
  const carry = (original: Element, twin: Element): void => {
    const rect = original.getBoundingClientRect();
    const unseen = rect.right < box.left || rect.left > box.right || rect.bottom < box.top || rect.top > box.bottom;
    if (unseen && rect.width > 0 && rect.height > 0 && original instanceof HTMLElement) return void pruned.push([twin as HTMLElement, rect]);
    if (pointed.has(original)) {
      const style = getComputedStyle(original);
      worn.push([twin, WORN.map((name) => `${name}: ${style.getPropertyValue(name)}`).join("; ")]);
    }
    if (original.scrollTop !== 0 || original.scrollLeft !== 0) scrolled.push([twin, original.scrollTop, original.scrollLeft]);
    if (original instanceof HTMLTextAreaElement || (original instanceof HTMLInputElement && original.type !== "file")) (twin as HTMLInputElement).value = original.value;
    const twins = [...twin.children];
    [...original.children].forEach((child, index) => carry(child, twins[index]!));
  };
  carry(main, copy);
  for (const [twin, look] of worn) twin.setAttribute("style", `${twin.getAttribute("style") ?? ""}; ${look}; transition: none`);
  for (const [twin, rect] of pruned) {
    twin.replaceChildren();
    Object.assign(twin.style, { boxSizing: "border-box", width: `${rect.width}px`, height: `${rect.height}px`, flex: "none" });
  }
  for (const live of copy.querySelectorAll("iframe, video, audio")) live.remove();
  const picture = document.createElement("div");
  picture.className = main.className;
  picture.dataset["picture"] = "";
  picture.style.background = "var(--color-page)";
  picture.append(...copy.childNodes);
  const clocks = new Map(main.getAnimations({ subtree: true }).flatMap((one) => (one instanceof CSSAnimation ? [[one.animationName, one.startTime] as const] : [])));
  const settle = (): void => {
    for (const one of picture.getAnimations({ subtree: true })) {
      if (one.timeline !== document.timeline) continue;
      if (one.effect?.getComputedTiming().iterations !== Infinity) one.finish();
      else if (one instanceof CSSAnimation) one.startTime = clocks.get(one.animationName) ?? one.startTime;
    }
    for (const [element, top, left] of scrolled) {
      element.scrollTop = top;
      element.scrollLeft = left;
    }
  };
  return { picture, settle };
}

function afterFrames(count: number, go: () => void): () => void {
  let frame = 0;
  const tick = (left: number) => (): void => {
    if (left === 1) go();
    else frame = window.requestAnimationFrame(tick(left - 1));
  };
  frame = window.requestAnimationFrame(tick(count));
  return () => window.cancelAnimationFrame(frame);
}

function whenDrawn(main: HTMLElement, go: () => void): () => void {
  const began = performance.now();
  let frame = 0;
  let frames = 0;
  let calm = 0;
  let seen = false;
  const observer = new MutationObserver(() => {
    seen = true;
    calm = 0;
  });
  const stop = (): void => {
    window.cancelAnimationFrame(frame);
    observer.disconnect();
  };
  const tick = (): void => {
    frames += 1;
    calm += 1;
    const late = performance.now() - began >= PATIENCE && frames >= 2 && (!seen || calm >= 1);
    if ((seen && calm >= 2) || late) {
      stop();
      go();
    } else frame = window.requestAnimationFrame(tick);
  };
  observer.observe(main, { childList: true, subtree: true });
  frame = window.requestAnimationFrame(tick);
  return stop;
}

interface Slide {
  interrupt(keep: boolean): { place: number; cover: HTMLElement | null } | null;
  end(): void;
}

function move(main: HTMLElement, kind: "enter" | "leave", before: Slide | null): Slide {
  const pane = main.parentElement!;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const enter = kind === "enter";
  const taken = pictureOf(main);
  const was = before?.interrupt(enter);
  const from = was?.place ?? (enter ? 1 : 0);
  const cover = was?.cover ?? null;
  const held = { pane: pane.style.cssText, main: main.style.cssText };
  pane.style.position = "relative";
  pane.style.overflow = "clip";
  const width = main.offsetWidth;
  const picture = layer(main, taken.picture, enter ? 2 : 5);
  const shade = layer(main, document.createElement("div"), enter ? 3 : 2);
  const edge = layer(main, document.createElement("div"), enter ? 2 : 4);
  Object.assign(edge.style, { left: `${main.offsetLeft - EDGE}px`, width: `${EDGE}px`, background: "linear-gradient(to right, transparent, var(--color-scrim))", opacity: "0" });
  shade.style.background = "black";
  const over = (page: number): string => `translateX(${page * width}px)`;
  const under = (page: number): string => `translateX(${-DRIFT * (1 - page) * width}px)`;
  const dim = (page: number): number => DIM * (1 - page);
  Object.assign(main.style, { position: "relative", zIndex: "1", background: "var(--color-page)" });
  if (!still) {
    Object.assign(main.style, { willChange: "transform", transform: enter ? "none" : under(from) });
    Object.assign(picture.style, { willChange: "transform", transform: enter ? under(from) : over(from) });
    shade.style.opacity = String(dim(from));
    edge.style.transform = over(from);
    edge.style.willChange = "transform, opacity";
  }
  pane.append(picture, ...(still ? [] : [shade, edge]), ...(cover === null ? [] : [cover]));
  taken.settle();

  let moving: Animation[] = [];
  let done = false;
  let cancel = (): void => {};
  const clear = (): void => {
    done = true;
    cancel();
    for (const one of moving) one.cancel();
    for (const added of [picture, shade, edge, cover]) added?.remove();
    pane.style.cssText = held.pane;
    main.style.cssText = held.main;
  };
  const end = (): void => {
    if (!done) clear();
  };
  const start = (): void => {
    for (const one of main.getAnimations({ subtree: true })) if (one.timeline === document.timeline && one.effect?.getComputedTiming().iterations !== Infinity) one.finish();
    cover?.remove();
    const to = enter ? 0 : 1;
    const span = still ? FADE_MS : (enter ? ENTER_MS : LEAVE_MS) * Math.max(0.5, Math.abs(to - from));
    const time: KeyframeAnimationOptions = { duration: span, easing: still ? "linear" : EASE, fill: "both" };
    if (enter) {
      picture.style.zIndex = "0";
      main.style.zIndex = "3";
      shade.style.zIndex = "1";
    }
    const slide = (element: HTMLElement, at: (page: number) => string): Animation => element.animate([{ transform: at(from) }, { transform: at(to) }], time);
    const ramp = Math.min(0.5, FADE_MS / span);
    moving = still
      ? [(enter ? main : picture).animate([{ opacity: enter ? 0 : 1 }, { opacity: enter ? 1 : 0 }], time)]
      : [
          slide(main, enter ? over : under),
          slide(picture, enter ? under : over),
          slide(edge, over),
          shade.animate([{ opacity: dim(from) }, { opacity: dim(to) }], time),
          edge.animate([{ opacity: 0 }, { opacity: 1, offset: ramp }, { opacity: 1, offset: 1 - ramp }, { opacity: 0 }], { duration: span, fill: "both" }),
        ];
    for (const one of moving) one.pause();
    void moving[0]!.finished.then(end, () => {});
    cancel = afterFrames(2, () => {
      for (const one of moving) one.play();
    });
  };
  cancel = whenDrawn(main, start);

  const interrupt = (keep: boolean): { place: number; cover: HTMLElement | null } | null => {
    if (done) return null;
    const top = enter ? main : picture;
    const place = moving.length === 0 || still ? from : Math.min(1, Math.max(0, new DOMMatrix(getComputedStyle(top).transform).m41 / width));
    const leaving = keep && !enter && !still ? (picture.cloneNode(true) as HTMLElement) : null;
    if (leaving !== null) Object.assign(leaving.style, { transform: over(place), zIndex: "6" });
    clear();
    return { place, cover: leaving };
  };
  return { interrupt, end };
}

function watch(): () => void {
  let shown = window.location.hash;
  const entered = new Set<string>();
  const scrolls = new Map<string, Scrolled[]>();
  let press = { at: -RECENT, inside: false, away: false, up: false };
  let running: Slide | null = null;
  const settle = (): void => {
    running?.end();
    running = null;
  };
  let halt = (): void => {};
  const note = (event: MouseEvent): void => {
    const target = event.target instanceof Element ? event.target : null;
    const inside = target?.closest("main, [role=menu]") != null;
    press = { at: performance.now(), inside, away: !inside && target !== null, up: target?.closest("[data-up]") != null };
    const up = target?.closest("a[data-up]")?.getAttribute("href");
    if (up == null || up !== came() || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    wayBack(up);
  };
  const replaced = (): void => {
    shown = window.location.hash;
  };
  const turned = (): void => {
    const from = shown;
    const to = window.location.hash;
    shown = to;
    if (from === to) return;
    halt();
    const recent = performance.now() - press.at < RECENT;
    const backing = tookBack();
    const returns = backing || (recent && press.up) || entered.has(`${to}>${from}`);
    const before = parseRoute(from);
    const after = parseRoute(to);
    if (!stamped()) stamp(!backing && recent && press.inside && before.section === after.section && before.slug === after.slug ? from : null);
    const kind = motion(before, after, { subtask: recent && press.inside, returns });
    const main = document.querySelector("main");
    if (kind === "none" || main === null || (kind === "enter" && !(recent && press.inside)) || (kind === "leave" && recent && press.away)) return settle();
    if (kind === "enter") {
      entered.add(`${from}>${to}`);
      scrolls.set(from, scrolledIn(main));
    } else if (!(recent && press.up)) {
      entered.delete(`${to}>${from}`);
    }
    running = move(main, kind, running);
    const saved = kind === "leave" ? scrolls.get(to) : undefined;
    if (saved !== undefined && saved.length > 0) halt = restore(main, saved);
  };
  if (!stamped()) stamp(null);
  window.addEventListener("click", note, true);
  window.addEventListener("popstate", turned, true);
  window.addEventListener("hashchange", replaced, true);
  return () => {
    settle();
    halt();
    window.removeEventListener("click", note, true);
    window.removeEventListener("popstate", turned, true);
    window.removeEventListener("hashchange", replaced, true);
  };
}

export const useSlide = (): void => useEffect(watch, []);
