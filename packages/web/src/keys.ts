import { composing, isBareKey, isTypingInto, type KeyLike } from "@reemoat/ui";

export { composing, isBareKey, isTypingInto, listNavKey, nextOptionIndex, type KeyLike, type ListNavKey } from "@reemoat/ui";

export function entered(event: { key: string; keyCode: number; nativeEvent: { isComposing: boolean } }): boolean {
  return event.key === "Enter" && !composing({ key: event.key, keyCode: event.keyCode, isComposing: event.nativeEvent.isComposing });
}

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

export function composerKey(event: KeyLike, menuOpen: boolean, enterSends: boolean): ComposerKey {
  if (menuOpen) {
    const action = completionKey(event);
    if (action !== null) return action;
  }
  return enterSends && shouldSend(event) ? "send" : null;
}

export function answerKey(event: KeyLike, enterSends: boolean): "advance" | null {
  return enterSends && shouldSend(event) ? "advance" : null;
}

export function optionShortcut(event: KeyLike, target: unknown, count: number): number | null {
  if (!isBareKey(event) || event.shiftKey === true) return null;
  if (isTypingInto(target)) return null;
  if (!/^[1-9]$/.test(event.key)) return null;
  const index = Number(event.key) - 1;
  return index < count ? index : null;
}
