/** `--bar` on the root is the width an upright bar takes here: 0 where bars lie over the content. */
export function watchBar(): () => void {
  const probe = document.createElement("div");
  probe.setAttribute("aria-hidden", "true");
  for (const [name, value] of [["position", "fixed"], ["top", "-200px"], ["left", "0"], ["width", "100px"], ["height", "100px"], ["overflow-y", "scroll"], ["visibility", "hidden"], ["pointer-events", "none"]] as const) probe.style.setProperty(name, value);
  // Left out of the drawn bar, so it always measures the system's.
  probe.setAttribute("data-bar-probe", "");
  document.body.append(probe);
  const read = (): void => {
    const wide = probe.offsetWidth - probe.clientWidth;
    document.documentElement.style.setProperty("--bar", `${wide}px`);
    if (wide > 0) document.documentElement.setAttribute("data-bars", "take");
    else document.documentElement.removeAttribute("data-bars");
  };
  read();
  const unshow = showBars();
  // Plugging a mouse in changes the bar, and so the probe's content box.
  const watch = new ResizeObserver(read);
  watch.observe(probe);
  return () => {
    unshow();
    watch.disconnect();
    probe.remove();
    document.documentElement.style.removeProperty("--bar");
    document.documentElement.removeAttribute("data-bars");
  };
}

const STRIP = 14;
const LINGER = 900;
const MELT = 400;
const BY_HAND = 400;
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End", " ", "Tab"]);
const FIELD = "textarea, input, [contenteditable]";

interface Scroller {
  box: Element;
  rect: DOMRect;
  up: boolean;
  side: boolean;
}

function scroller(box: Element): Scroller | null {
  const style = getComputedStyle(box);
  if (style.scrollbarWidth === "none") return null;
  const up = /auto|scroll/.test(style.overflowY) && box.scrollHeight > box.clientHeight + 1;
  const side = /auto|scroll/.test(style.overflowX) && box.scrollWidth > box.clientWidth + 1;
  return up || side ? { box, rect: box.getBoundingClientRect(), up, side } : null;
}

/** `data-bar` on the box a person is scrolling or whose bar the pointer stands on; index.css gives it its colour. */
function showBars(): () => void {
  const timers = new Map<Element, number>();
  let hovered: Element | null = null;
  let dragged: Element | null = null;
  // The pointer is on the thumb itself, not only on its strip.
  let thumbed: Element | null = null;
  // `any` is a key that scrolls; otherwise only a box around the target counts.
  let hand: { at: number; target: Node | null; any: boolean } = { at: -Infinity, target: null, any: false };
  let seen: { target: Element; chain: Scroller[] } | null = null;
  let move: PointerEvent | null = null;
  let frame = 0;

  const show = (box: Element): void => {
    window.clearTimeout(timers.get(box));
    const kept = box === hovered || box === dragged;
    box.setAttribute("data-bar", box === dragged || box === thumbed ? "drag" : kept ? "held" : "on");
    if (kept) return void timers.set(box, 0);
    const leave = (): void => {
      box.setAttribute("data-bar", "off");
      timers.set(
        box,
        window.setTimeout(() => {
          box.removeAttribute("data-bar");
          timers.delete(box);
        }, MELT),
      );
    };
    timers.set(box, window.setTimeout(leave, LINGER));
  };

  const stripAt = (target: Element, x: number, y: number): Element | null => {
    // The same target again, itself no scroller, is answered from what was read for it.
    if (seen === null || seen.target !== target || seen.chain[0]?.box === target) {
      const chain: Scroller[] = [];
      for (let box: Element | null = target; box !== null; box = box.parentElement) {
        const one = scroller(box);
        if (one !== null) chain.push(one);
      }
      seen = { target, chain };
    }
    const found = seen.chain.find(({ rect, up, side }) => {
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return false;
      return (up && x >= rect.right - STRIP) || (side && y >= rect.bottom - STRIP);
    });
    return found?.box ?? null;
  };

  const onThumb = (box: Element, x: number, y: number): boolean => {
    const rect = box.getBoundingClientRect();
    const top = rect.top + (rect.height * box.scrollTop) / box.scrollHeight;
    return x >= rect.right - (box as HTMLElement).offsetWidth + box.clientWidth && y >= top && y <= top + (rect.height * box.clientHeight) / box.scrollHeight;
  };

  const hover = (box: Element | null, thumb: boolean): void => {
    const next = thumb ? box : null;
    if (box === hovered && next === thumbed) return;
    const left = hovered;
    hovered = box;
    thumbed = next;
    if (left !== null && left !== box) show(left);
    if (box !== null) show(box);
  };

  const release = (): void => {
    const box = dragged;
    dragged = null;
    if (box !== null) show(box);
  };

  const stop = new AbortController();
  const on = <K extends keyof DocumentEventMap>(type: K, heard: (event: DocumentEventMap[K]) => void): void =>
    document.addEventListener(type, heard, { capture: true, passive: true, signal: stop.signal });
  const by = (target: EventTarget | null, any: boolean): void => {
    hand = { at: performance.now(), target: target instanceof Node ? target : null, any };
  };

  on("wheel", (event) => by(event.target, false));
  on("keydown", (event) => {
    // Space on a button presses it.
    const taken = event.target instanceof Element && event.target.closest(event.key === " " ? `${FIELD}, button, summary, [role=button]` : FIELD) !== null;
    by(event.target, SCROLL_KEYS.has(event.key) && !taken);
  });
  on("pointerdown", (event) => {
    // A press is scrolling by hand only on the strip; elsewhere it ends what the wheel or a key began.
    by(null, false);
    const target = event.target;
    if (!(target instanceof Element) || event.pointerType === "touch" || event.button !== 0) return;
    seen = null;
    dragged = stripAt(target, event.clientX, event.clientY);
    if (dragged !== null) show(dragged);
  });
  on("pointerup", release);
  on("pointercancel", release);
  on("pointermove", (event) => {
    if (event.pointerType === "touch") return;
    move = event;
    if (frame !== 0) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      if (move === null || !(move.target instanceof Element)) return;
      // A bar let go outside the window sends no `pointerup`.
      if (move.buttons === 0) release();
      if (dragged !== null) return;
      const box = stripAt(move.target, move.clientX, move.clientY);
      // The thumb is measured only when the box itself is the target, which the bar is.
      hover(box, box !== null && box === move.target && onThumb(box, move.clientX, move.clientY));
    });
  });
  on("pointerout", (event) => {
    if (event.relatedTarget !== null) return;
    move = null;
    hover(null, false);
  });
  on("scroll", (event) => {
    seen = null;
    const box = event.target;
    if (!(box instanceof Element)) return;
    const person = performance.now() - hand.at < BY_HAND && (hand.any || box.contains(hand.target));
    if (person || box === hovered || box === dragged) show(box);
  });
  // A page opened right after a wheel or a key restores its scroll, which is nobody scrolling.
  window.addEventListener("hashchange", () => by(null, false), { signal: stop.signal });
  window.addEventListener("blur", release, { signal: stop.signal });

  return () => {
    stop.abort();
    window.cancelAnimationFrame(frame);
    for (const [box, timer] of timers) {
      window.clearTimeout(timer);
      box.removeAttribute("data-bar");
    }
    timers.clear();
  };
}

const held = new WeakSet<HTMLElement>();

/** For a menu with no `Floating` (`menu-scroll`): once it has to scroll it keeps the bar's room until it closes. */
export function holdBar(node: HTMLElement | null): void {
  if (node === null || held.has(node)) return;
  held.add(node);
  const look = (): void => {
    if (node.scrollHeight > node.clientHeight + 1) node.dataset["scrolls"] = "";
  };
  look();
  new MutationObserver(look).observe(node, { childList: true, subtree: true });
}
