import type { KeyboardEvent } from "react";

export function entered(event: KeyboardEvent): void {
  const { target } = event;
  if (event.key !== "Enter" || event.defaultPrevented || event.nativeEvent.isComposing || !(target instanceof HTMLInputElement) || target.form === null) return;
  event.preventDefault();
  target.form.requestSubmit();
}
