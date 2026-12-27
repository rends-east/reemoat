import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { listNavKey, nextOptionIndex } from "./keys.js";

function focusableRows(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>("button:not(:disabled)"));
}

/** Scrolls only the panel, since focus alone would also scroll the enclosing sheet. */
function revealWithin(panel: HTMLElement, row: HTMLElement): void {
  const rowBox = row.getBoundingClientRect();
  const panelBox = panel.getBoundingClientRect();
  if (rowBox.top < panelBox.top) panel.scrollTop -= panelBox.top - rowBox.top;
  else if (rowBox.bottom > panelBox.bottom) panel.scrollTop += rowBox.bottom - panelBox.bottom;
}

/** The first button in the box outside its panel: the trigger, whoever drew it. */
function triggerIn(box: HTMLElement | null, panel: HTMLElement): HTMLElement | null {
  const buttons = box === null ? [] : Array.from(box.querySelectorAll<HTMLElement>("button"));
  return buttons.find((button) => !panel.contains(button)) ?? null;
}

/** Arrow keys on the panel element, never on window; Escape belongs to overlay.ts, and focus returns to the trigger on close. */
export function useListKeys(
  open: boolean,
  box: RefObject<HTMLElement | null>,
): {
  panelRef: RefObject<HTMLDivElement | null>;
  onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
} {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const returnRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (panel === null) return;
    // The trigger rather than activeElement: WebKit does not focus a clicked button, so after a click that is the body.
    returnRef.current = triggerIn(box.current, panel) ?? (document.activeElement as HTMLElement | null);
    const rows = focusableRows(panel);
    const selected = rows.findIndex((row) => row.getAttribute("aria-selected") === "true");
    const target = rows[selected < 0 ? 0 : selected] ?? panel;
    target.focus({ preventScroll: true });
    if (target !== panel) revealWithin(panel, target);
    return () => {
      const back = returnRef.current;
      returnRef.current = null;
      if (back === null) return;
      const active = document.activeElement;
      if (active !== null && active !== document.body && !panel.contains(active)) return;
      if (back.isConnected) back.focus({ preventScroll: true });
      else document.body.focus();
    };
  }, [open, box]);

  return {
    panelRef,
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>): void => {
      // Built by hand: isComposing lives only on the native event.
      const action = listNavKey({
        key: event.key,
        shiftKey: event.shiftKey,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        isComposing: event.nativeEvent.isComposing,
        keyCode: event.keyCode,
      });
      if (action === null) return;
      const panel = panelRef.current;
      if (panel === null) return;
      const rows = focusableRows(panel);
      const at = nextOptionIndex(action, rows.indexOf(document.activeElement as HTMLElement), rows.length);
      if (at === null) return;
      event.preventDefault();
      const row = rows[at];
      if (row === undefined) return;
      row.focus({ preventScroll: true });
      revealWithin(panel, row);
    },
  };
}
