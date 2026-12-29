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
  code?: string;
}

const CODE_CHARS: Record<string, string> = {
  Slash: "/", Period: ".", Comma: ",", Semicolon: ";", Quote: "'", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Minus: "-", Equal: "=", Backquote: "`",
};

const fromCode = (code: string): string | null => /^Key([A-Z])$/.exec(code)?.[1]?.toLowerCase() ?? /^Digit(\d)$/.exec(code)?.[1] ?? CODE_CHARS[code] ?? null;

/** What a shortcut reads: the letter typed, and the key's place where what is typed is not a Latin one (another layout, or Option). */
export function keyLetter(event: KeyLike): string {
  const key = event.key;
  const one = key.length === 1;
  if (/^[a-z]$/i.test(key)) return key.toLowerCase();
  const foreign = (one && key.charCodeAt(0) > 127) || key === "Dead" || (event.altKey === true && one);
  // A layout may put a full stop where the slash is.
  const slash = (event.metaKey === true || event.ctrlKey === true) && event.code === "Slash" && key === ".";
  return ((foreign && event.code !== undefined ? fromCode(event.code) : null) ?? (slash ? "/" : key)).toLowerCase();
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
