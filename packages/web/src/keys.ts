// Keyboard decisions as pure functions, so webcheck can assert them without a DOM.
import { composing, isBareKey, isTypingInto, type KeyLike } from "@reemoat/ui";

export { composing, isBareKey, isTypingInto, listNavKey, nextOptionIndex, type KeyLike, type ListNavKey } from "@reemoat/ui";

/** Enter in a field that has only its own React event: pressed, and not the one that commits a composition. */
export function entered(event: { key: string; keyCode: number; nativeEvent: { isComposing: boolean } }): boolean {
  return event.key === "Enter" && !composing({ key: event.key, keyCode: event.keyCode, isComposing: event.nativeEvent.isComposing });
}

/** Bare Enter sends; Enter during IME composition commits the candidate and must not send. */
export function shouldSend(event: KeyLike): boolean {
  if (event.key !== "Enter") return false;
  if (composing(event)) return false;
  return (
    event.shiftKey !== true &&
    event.metaKey !== true &&
    event.ctrlKey !== true &&
    event.altKey !== true
  );
}

export type CompletionKey = "next" | "prev" | "choose" | "dismiss" | null;

/** Has its own IME guard, since Enter commits a composition candidate; Shift and other chords stay with the textarea. */
export function completionKey(event: KeyLike): CompletionKey {
  if (!isBareKey(event)) return null;
  if (event.shiftKey === true) return null;
  switch (event.key) {
    case "ArrowDown":
      return "next";
    case "ArrowUp":
      return "prev";
    case "Enter":
    case "Tab":
      return "choose";
    case "Escape":
      return "dismiss";
    default:
      return null;
  }
}

export type ComposerKey = CompletionKey | "send";

/** The menu takes Enter while open, shouldSend otherwise; enterSends is false on a soft keyboard so Enter inserts a newline there. */
export function composerKey(event: KeyLike, menuOpen: boolean, enterSends: boolean): ComposerKey {
  if (menuOpen) {
    const action = completionKey(event);
    if (action !== null) return action;
  }
  return enterSends && shouldSend(event) ? "send" : null;
}

/** The ask card's typed answer, on the composer's terms: Enter moves the card on where it would send, and is the newline on a soft keyboard (Q3.652). */
export function answerKey(event: KeyLike, enterSends: boolean): "advance" | null {
  return enterSends && shouldSend(event) ? "advance" : null;
}

/** Digits 1..count, ignored while typing into a field (the composer sits under the card) and with Shift held (Shift+1 is a character). */
export function optionShortcut(event: KeyLike, target: unknown, count: number): number | null {
  if (!isBareKey(event) || event.shiftKey === true) return null;
  if (isTypingInto(target)) return null;
  if (!/^[1-9]$/.test(event.key)) return null;
  const index = Number(event.key) - 1;
  return index < count ? index : null;
}
