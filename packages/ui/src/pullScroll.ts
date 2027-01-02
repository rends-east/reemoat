import { fed, isStep, offsetAt, REST, ticked, type PullState } from "./pull.js";

interface Held {
  node: HTMLElement;
  was: string;
  x: string;
  y: string;
}

function scrolls(node: Element): boolean {
  const overflow = getComputedStyle(node).overflowY;
  return overflow === "auto" || overflow === "scroll";
}

function atEnd(node: Element): boolean {
  return node.scrollHeight - node.clientHeight - node.scrollTop < 2;
}

function scrollerOf(target: EventTarget | null): HTMLElement | null {
  for (let node = target instanceof Element ? target : null; node !== null; node = node.parentElement) {
    if (node instanceof HTMLElement && node.matches("[data-pulls]")) return node.querySelector("[data-empty-page]") === null ? node : null;
    if (node.scrollHeight - node.clientHeight > 1 && scrolls(node) && !atEnd(node)) return null;
  }
  return null;
}

function hold(node: HTMLElement): Held {
  const [x = "0px", y = "0px"] = getComputedStyle(node).translate.replace("none", "").split(" ").filter(Boolean);
  return { node, was: node.style.translate, x, y };
}

function stuckIn(scroller: HTMLElement): { still: Set<Element>; spine: Set<Element> } {
  const still = new Set<Element>();
  const spine = new Set<Element>();
  const box = scroller.getBoundingClientRect();
  for (const node of scroller.querySelectorAll<HTMLElement>("*")) {
    const style = getComputedStyle(node);
    if (style.position !== "sticky") continue;
    const rect = node.getBoundingClientRect();
    const top = parseFloat(style.top);
    const bottom = parseFloat(style.bottom);
    if (!(box.bottom - rect.bottom - bottom < 64 || rect.top - box.top - top < 1)) continue;
    still.add(node);
    for (let above = node.parentElement; above !== null && above !== scroller; above = above.parentElement) spine.add(above);
  }
  return { still, spine };
}

function moved(one: Held, by: number): void {
  one.node.style.translate = by === 0 ? one.was : `${one.x} calc(${one.y} + ${by}px)`;
}

export function installPull(root: Document): () => void {
  const view = root.defaultView;
  if (view === null) return () => {};
  const calm = view.matchMedia("(prefers-reduced-motion: reduce)");
  let pulled: { scroller: HTMLElement; stuck: ReturnType<typeof stuckIn>; content: Map<HTMLElement, Held>; frame: number } | null = null;
  let state: PullState = REST;

  const draw = (offset: number): void => {
    if (pulled === null) return;
    const { scroller, stuck, content } = pulled;
    const take = (parent: Element): void => {
      for (const child of parent.children) {
        if (!(child instanceof HTMLElement) || stuck.still.has(child)) continue;
        if (stuck.spine.has(child)) take(child);
        else if (!content.has(child) && getComputedStyle(child).position !== "fixed") content.set(child, hold(child));
      }
    };
    take(scroller);
    for (const one of content.values()) moved(one, -offset);
  };

  const drop = (): void => {
    if (pulled === null) return;
    view.cancelAnimationFrame(pulled.frame);
    draw(0);
    delete pulled.scroller.dataset["pulling"];
    pulled = null;
  };

  const tick = (): void => {
    if (pulled === null) return;
    const now = performance.now();
    state = ticked(state, now);
    if (state.phase === "rest" || !pulled.scroller.isConnected || !atEnd(pulled.scroller)) return drop();
    draw(offsetAt(state, now));
    pulled.frame = view.requestAnimationFrame(tick);
  };

  const mark = (node: HTMLElement, down: boolean): void => {
    if (node.scrollTop > 0 || (down && node.scrollHeight - node.clientHeight <= 1)) node.dataset["pull"] = "";
    else delete node.dataset["pull"];
  };

  const wheel = (event: WheelEvent): void => {
    if (calm.matches || event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY) || isStep(event as WheelEvent & { wheelDeltaY?: number })) return;
    const now = event.timeStamp;
    if (event.deltaY <= 0) {
      if (event.deltaY < 0) {
        state = REST;
        drop();
      }
      return;
    }
    const scroller = scrollerOf(event.target);
    if (scroller !== null) mark(scroller, true);
    if (pulled !== null && pulled.scroller !== scroller) {
      state = { ...state, phase: "rest", x: 0 };
      drop();
    }
    state = fed(state, event.deltaY, now, scroller !== null && atEnd(scroller));
    if (scroller === null || state.phase === "rest") return drop();
    if (pulled === null) {
      pulled = { scroller, stuck: stuckIn(scroller), content: new Map(), frame: 0 };
      scroller.dataset["pulling"] = "";
      pulled.frame = view.requestAnimationFrame(tick);
    }
    draw(offsetAt(state, performance.now()));
  };

  const scrolled = (event: Event): void => {
    const node = event.target;
    if (node instanceof HTMLElement && node.matches("[data-pulls]")) mark(node, false);
  };

  root.addEventListener("wheel", wheel, { capture: true, passive: true });
  root.addEventListener("scroll", scrolled, { capture: true, passive: true });
  return () => {
    drop();
    root.removeEventListener("wheel", wheel, true);
    root.removeEventListener("scroll", scrolled, true);
  };
}
