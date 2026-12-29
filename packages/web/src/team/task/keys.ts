import { isTypingInto } from "../../keys";
import { currentLayers, shortcutsEnabled } from "../../ui/overlay";
import { quoteIntoReply } from "../comments/quote";
import { copy, taskKey } from "../parts";
import { href, shareable } from "../route";
import { chorded, taskKeyOf, type TaskKey } from "../shortcuts";
import type { Task } from "../types";

/** Asks the properties to open the picker of one that is not set, and so not drawn. */
export const ADD_EVENT = "reemoat-task-add";

/** A field of the page is worked by pressing its own control, so a key does what a click would. */
function press(what: TaskKey): boolean {
  const found = document.querySelector<HTMLElement>(`[data-key="${what}"] button, button[data-key="${what}"], [data-key="${what}"] input`);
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
export function taskKeyPressed(event: KeyboardEvent, task: Task, writes: boolean, reveal: () => void): void {
  if (event.defaultPrevented || !shortcutsEnabled(currentLayers())) return;
  const what = taskKeyOf(event);
  if (what === null || (isTypingInto(event.target) && !chorded(what))) return;
  const copies = what === "copyLink" || what === "copyKey";
  if (!copies && !writes) return;
  event.preventDefault();
  if (what === "copyLink") copy(shareable(href.task(task.id)), "Link");
  else if (what === "copyKey") copy(taskKey(task), "Key");
  else if (what === "reply" || what === "quote") {
    const chosen = window.getSelection()?.toString().trim() ?? "";
    if (what === "quote" && chosen !== "") quoteIntoReply(chosen);
    else document.querySelector<HTMLElement>("[data-composer] textarea, [data-composer] [contenteditable=true]")?.focus();
  } else if (!press(what)) {
    reveal();
    window.setTimeout(() => {
      if (!press(what)) window.dispatchEvent(new CustomEvent(ADD_EVENT, { detail: what }));
    }, 50);
  }
}
