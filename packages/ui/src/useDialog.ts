import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { useDismissible } from "./layers.js";

const STOPS = "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";

const openerNow = (): Element | null => document.querySelector("[aria-haspopup=menu][aria-expanded=true]") ?? document.activeElement;

let left: HTMLElement | null = null;

function useTakeover(panel: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const box = panel.current;
    if (box === null) return;
    if (left !== null && left !== box) box.style.animation = "none";
    return () => {
      left = box;
      queueMicrotask(() => (left = null));
    };
  }, [panel]);
}

export function useDialog(onClose: () => void, panel: RefObject<HTMLElement | null>): (event: KeyboardEvent) => void {
  useDismissible("sheet", onClose, true);
  useTakeover(panel);
  const [opener] = useState(openerNow);
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    if (panel.current !== null && !panel.current.contains(document.activeElement)) panel.current.focus({ preventScroll: true });
    return () => {
      alive.current = false;
      window.setTimeout(() => {
        if (alive.current || !(opener instanceof HTMLElement) || opener === document.body || !opener.isConnected) return;
        const now = document.activeElement;
        if ((now === null || now === document.body || !now.isConnected) && document.querySelector("[role=dialog]") === null) opener.focus();
      }, 0);
    };
  }, [opener, panel]);
  return (event) => {
    const box = panel.current;
    const here = document.activeElement;
    const inside = box !== null && here !== null && (here === box || box.contains(here));
    if (event.key === "Escape" && (inside || here === document.body)) onClose();
    if (event.key !== "Tab" || box === null || here === null || !inside) return;
    const stops = Array.from(box.querySelectorAll<HTMLElement>(STOPS)).filter((one) => one.getClientRects().length > 0);
    const first = stops[0];
    const last = stops.at(-1);
    if (first === undefined || last === undefined) event.preventDefault();
    else if (event.shiftKey && (here === first || here === box)) (event.preventDefault(), last.focus());
    else if (!event.shiftKey && here === last) (event.preventDefault(), first.focus());
  };
}
