import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { useDismissible } from "../ui/overlay";

const STOPS = "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";

/** A dialog opened from a menu is read while that menu is still open: its button, not the item that was pressed, is the opener. */
const openerNow = (): Element | null => document.querySelector("[aria-haspopup=menu][aria-expanded=true]") ?? document.activeElement;

/** The layer, Escape, the focus taken on opening (unless something inside took it), Tab kept inside, and the focus given back. */
export function useDialog(onClose: () => void, panel: RefObject<HTMLElement | null>): (event: KeyboardEvent) => void {
  useDismissible("sheet", onClose, true);
  const [opener] = useState(openerNow);
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    if (panel.current !== null && !panel.current.contains(document.activeElement)) panel.current.focus({ preventScroll: true });
    return () => {
      alive.current = false;
      // Deferred, so that a development remount does not give the focus back to the opener and take it from the title.
      window.setTimeout(() => {
        if (alive.current || !(opener instanceof HTMLElement) || opener === document.body || !opener.isConnected) return;
        // Only when nothing else has taken the focus, and never from under another dialog.
        const now = document.activeElement;
        if ((now === null || now === document.body || !now.isConnected) && document.querySelector("[role=dialog]") === null) opener.focus();
      }, 0);
    };
  }, [opener, panel]);
  return (event) => {
    const box = panel.current;
    const here = document.activeElement;
    // A popover opened from here is portalled outside the panel: its Escape and Tab are its own.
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
