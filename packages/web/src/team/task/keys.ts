import { isTypingInto } from "../../keys";
import { currentLayers, shortcutsEnabled } from "../../ui/overlay";
import { quoteIntoReply } from "../comments/quote";
import { taskKeyOf, type TaskKey } from "../shortcuts";

/** A field of the page is worked by pressing its own control, so a key does what a click would. */
function press(what: TaskKey): boolean {
  const found = document.querySelector<HTMLElement>(`[data-key="${what}"] button, [data-key="${what}"] input`);
  if (found === null) return false;
  found.focus();
  if (!(found instanceof HTMLInputElement)) found.click();
  else {
    try {
      found.showPicker();
    } catch {
      // Refused or unknown to the browser: the date field stays focused.
    }
  }
  return true;
}

/** `reveal` opens the properties where the control is not on the page. */
export function taskKeyPressed(event: KeyboardEvent, writes: boolean, reveal: () => void): void {
  if (event.defaultPrevented || isTypingInto(event.target) || !shortcutsEnabled(currentLayers())) return;
  const what = taskKeyOf(event);
  if (what === null || !writes) return;
  event.preventDefault();
  if (what === "reply" || what === "quote") {
    const chosen = window.getSelection()?.toString().trim() ?? "";
    if (what === "quote" && chosen !== "") quoteIntoReply(chosen);
    else document.querySelector<HTMLElement>("[data-composer] textarea")?.focus();
  } else if (!press(what)) {
    reveal();
    window.setTimeout(() => press(what), 50);
  }
}
