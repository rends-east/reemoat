import { COARSE } from "@reemoat/ui";
import { shouldSend } from "../keys";

export function sends(event: KeyboardEvent): boolean {
  if (event.key !== "Enter" || event.isComposing) return false;
  return event.metaKey || event.ctrlKey || (shouldSend(event) && !window.matchMedia(COARSE).matches);
}

export const newKey = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
