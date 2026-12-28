import { useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { isTypingInto, listNavKey, nextOptionIndex } from "./keys.js";
import { typeahead } from "./menuModel.js";

function focusableRows(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>("button:not(:disabled), a[href]"));
}

/** Scrolls only the panel, since focus alone would also scroll the enclosing sheet. */
function revealWithin(panel: HTMLElement, row: HTMLElement): void {
  const rowBox = row.getBoundingClientRect();
  const panelBox = panel.getBoundingClientRect();
  if (rowBox.top < panelBox.top) panel.scrollTop -= panelBox.top - rowBox.top;
  else if (rowBox.bottom > panelBox.bottom) panel.scrollTop += rowBox.bottom - panelBox.bottom;
}

/** A list of buttons on a `Floating`: its first focus, the arrows, Home, End and typing a letter. */
export function useListKeys(): {
  initialFocus: (panel: HTMLElement) => HTMLElement;
  onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
} {
  const typed = useRef({ text: "", at: 0 });

  return {
    initialFocus: (panel) => {
      const rows = focusableRows(panel);
      const chosen = rows.find((row) => row.getAttribute("aria-selected") === "true") ?? rows[0];
      if (chosen !== undefined) requestAnimationFrame(() => revealWithin(panel, chosen));
      return chosen ?? panel;
    },
    onKeyDown: (event) => {
      const panel = event.currentTarget;
      const field = isTypingInto(event.target);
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
      const rows = focusableRows(panel);
      const current = rows.indexOf(document.activeElement as HTMLElement);
      let at: number | null = null;
      if (action !== null) {
        if (field && (action === "first" || action === "last")) return;
        at = nextOptionIndex(action, current, rows.length);
      } else if (!field && event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const now = Date.now();
        const stale = now - typed.current.at > 700;
        if (event.key === " " && (stale || typed.current.text === "")) return;
        const text = stale ? event.key : typed.current.text + event.key;
        typed.current = { text, at: now };
        at = typeahead(rows.map((row) => row.innerText.trim()), current, text);
      }
      const row = at === null ? undefined : rows[at];
      if (row === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      row.focus({ preventScroll: true });
      revealWithin(panel, row);
    },
  };
}
