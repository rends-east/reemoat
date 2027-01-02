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

export function optionShortcut(event: KeyLike, target: unknown, count: number): number | null {
  if (!isBareKey(event) || event.shiftKey === true) return null;
  if (isTypingInto(target)) return null;
  if (!/^[1-9]$/.test(event.key)) return null;
  const index = Number(event.key) - 1;
  return index < count ? index : null;
}
