/** Where an open question stands against its scroller: out of sight above, below, or on screen. */
import { useEffect, useState, type RefObject } from "react";

export interface Sought {
  id: string;
  up: boolean;
}

const EDGE = 16;

export const cardIn = (box: HTMLElement, id: string): HTMLElement | null => box.querySelector<HTMLElement>(`[data-asked="${CSS.escape(id)}"]`);

/** `id` is the question to point to; a `[data-foot]` inside the scroller floats over its end. */
export function useSeek(scroller: RefObject<HTMLElement | null>, id: string | undefined): Sought | null {
  const [found, setFound] = useState<Sought | null>(null);
  useEffect(() => {
    const box = scroller.current;
    if (box === null || id === undefined) return setFound(null);
    let frame = 0;
    const look = (): void => {
      frame = 0;
      const view = box.getBoundingClientRect();
      const foot = Math.min(view.bottom, box.querySelector("[data-foot]")?.getBoundingClientRect().top ?? view.bottom);
      const card = cardIn(box, id)?.getBoundingClientRect();
      // Not drawn at all is a folded thread, which stands above the foot.
      const next = card !== undefined && card.bottom > view.top + EDGE && card.top < foot - EDGE ? null : { id, up: card === undefined || card.top < view.top + EDGE };
      setFound((was) => (was?.id === next?.id && was?.up === next?.up ? was : next));
    };
    const later = (): void => {
      if (frame === 0) frame = window.requestAnimationFrame(look);
    };
    const size = new ResizeObserver(later);
    size.observe(box);
    const tree = new MutationObserver(later);
    tree.observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] });
    box.addEventListener("scroll", later, { passive: true });
    later();
    return () => {
      window.cancelAnimationFrame(frame);
      size.disconnect();
      tree.disconnect();
      box.removeEventListener("scroll", later);
    };
  });
  return id === undefined ? null : found;
}
