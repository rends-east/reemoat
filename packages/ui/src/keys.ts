// Key decisions as pure functions, so a check can assert them without a DOM.

export interface KeyLike {
  key: string;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  // On a React synthetic event this is nativeEvent.isComposing.
  isComposing?: boolean;
  keyCode?: number;
}

/** WebKit ends a composition before the keydown that committed it, so its Enter says it is composing by 229 alone. */
export function composing(event: KeyLike): boolean {
  return event.isComposing === true || event.keyCode === 229;
}

export function isTypingInto(target: unknown): boolean {
  // Duck-typed on unknown so webcheck can call it without a DOM.
  if (target === null || typeof target !== "object") return false;
  const element = target as { tagName?: string; isContentEditable?: boolean };
  if (element.isContentEditable === true) return true;
  const tag = (element.tagName ?? "").toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select";
}

/** No Cmd, Ctrl or Alt held and no IME composition; Shift is left to each caller. */
export function isBareKey(event: KeyLike): boolean {
  return (
    event.metaKey !== true &&
    event.ctrlKey !== true &&
    event.altKey !== true &&
    !composing(event)
  );
}

export type ListNavKey = "first" | "last" | "next" | "prev" | null;

/** Escape is left to overlay.ts, the single Escape arbiter; Enter and Space are left to the rows' own buttons. */
export function listNavKey(event: KeyLike): ListNavKey {
  if (!isBareKey(event)) return null;
  switch (event.key) {
    case "ArrowDown":
      return "next";
    case "ArrowUp":
      return "prev";
    case "Home":
      return "first";
    case "End":
      return "last";
    default:
      return null;
  }
}

/** Wraps; with nothing focused (current -1) next lands on the first row and prev on the last; null for an empty list. */
export function nextOptionIndex(action: ListNavKey, current: number, count: number): number | null {
  if (action === null || count <= 0) return null;
  switch (action) {
    case "first":
      return 0;
    case "last":
      return count - 1;
    case "next":
      return current < 0 || current >= count - 1 ? 0 : current + 1;
    case "prev":
      return current <= 0 ? count - 1 : current - 1;
  }
}
