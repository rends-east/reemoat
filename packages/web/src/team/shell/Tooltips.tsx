import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { LAYER } from "../../ui/overlay";
import { repeats, tipSpot } from "./tip";

const REST_MS = 450;
/** Going along a row of buttons, the next hint waits for nothing. */
const WARM_MS = 300;

interface Tip {
  text: string;
  anchor: HTMLElement;
  side: "right" | "below";
}

/** Draws every `title` of the page in its own look and place, where the browser's own box would cover what is beside it. */
export function Tooltips(): ReactNode {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let held: { element: HTMLElement; title: string } | null = null;
    let timer = 0;
    let closedAt = -Infinity;
    let shown = false;

    const close = (): void => {
      window.clearTimeout(timer);
      if (shown) closedAt = performance.now();
      shown = false;
      // The attribute is the element's again, unless a new one was drawn meanwhile.
      if (held !== null && !held.element.hasAttribute("title")) held.element.setAttribute("title", held.title);
      held = null;
      setTip(null);
    };
    const over = (event: PointerEvent): void => {
      if (event.pointerType !== "mouse" || event.buttons !== 0 || !(event.target instanceof Element)) return;
      const found = event.target.closest<HTMLElement>("[title]");
      if (held !== null && held.element.contains(event.target) && (found === null || !held.element.contains(found))) return;
      close();
      const title = found?.getAttribute("title") ?? "";
      if (found === null || title === "" || !(found instanceof HTMLElement)) return;
      if (repeats(title, found.innerText, found.scrollWidth > found.clientWidth)) return;
      held = { element: found, title };
      found.removeAttribute("title");
      const side = found.closest("[data-tips=right]") === null ? "below" : "right";
      timer = window.setTimeout(() => {
        if (!found.isConnected) return close();
        shown = true;
        setTip({ text: title, anchor: found, side });
      }, performance.now() - closedAt < WARM_MS ? 0 : REST_MS);
    };
    const out = (event: PointerEvent): void => {
      if (held !== null && !(event.relatedTarget instanceof Node && held.element.contains(event.relatedTarget))) close();
    };
    document.addEventListener("pointerover", over);
    document.addEventListener("pointerout", out);
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", close, true);
    document.addEventListener("scroll", close, true);
    window.addEventListener("blur", close);
    return () => {
      close();
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerout", out);
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", close, true);
      document.removeEventListener("scroll", close, true);
      window.removeEventListener("blur", close);
    };
  }, []);

  useLayoutEffect(() => {
    const element = box.current;
    if (tip === null || element === null) return;
    const spot = tipSpot(tip.anchor.getBoundingClientRect(), { width: element.offsetWidth, height: element.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, tip.side);
    element.style.left = `${spot.left}px`;
    element.style.top = `${spot.top}px`;
  }, [tip]);

  if (tip === null) return null;
  return createPortal(
    // What it says is the thing's name or note already, so a reader of the screen is not told it twice.
    <div ref={box} aria-hidden="true" data-tooltip="" className={`animate-rise pointer-events-none fixed top-0 left-0 ${LAYER.toast} max-w-64 rounded-md bg-fg px-2 py-1 text-xs font-medium text-ink shadow-lg wrap-anywhere`}>
      {tip.text}
    </div>,
    document.body,
  );
}
