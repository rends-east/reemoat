import { COARSE } from "@reemoat/ui";
import { shouldSend } from "../keys";

/** Enter sends from a box, Cmd or Ctrl with it too; a touch keyboard's Enter stays a new line. */
export function sends(event: KeyboardEvent): boolean {
  if (event.key !== "Enter" || event.isComposing) return false;
  return event.metaKey || event.ctrlKey || (shouldSend(event) && !window.matchMedia(COARSE).matches);
}

export const newKey = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
