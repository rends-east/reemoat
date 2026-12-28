import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Text } from "@reemoat/ui";
import { isTypingInto } from "../../keys";
import { IconButton } from "../../ui/bits";
import { currentLayers, keysFree, LAYER, useDismissible } from "../../ui/overlay";
import { go, href } from "../route";
import { ShellContext, useShell } from "../shell/PageHeader";
import { TaskPage } from "../task/TaskPage";
import { showPreview, usePreview } from "./open";

/** The task's own page at the right: beside the board from 1280, over it below that. */
export function TaskPreview(): ReactNode {
  const id = usePreview();
  const shell = useShell();
  const around = useAround(id);
  const close = (): void => showPreview(null);
  useDismissible("menu", close, id !== null);
  useEffect(() => () => showPreview(null), []);
  if (id === null) return null;
  const step = (by: number): void => {
    const next = around.ids[around.ids.indexOf(id) + by];
    if (next !== undefined) showPreview(next);
  };
  const at = around.ids.indexOf(id);
  return (
    <aside aria-label="Task preview" data-preview="" className={`animate-rise pt-safe fixed inset-y-0 right-0 ${LAYER.header} flex w-[min(46rem,100vw)] flex-col border-l border-edge bg-page xl:static xl:w-[min(40rem,45%)] xl:shrink-0`}>
      <ShellContext.Provider value={{ ...shell, collapsed: false, hasPanel: false }}>
        <TaskPage
          key={id}
          id={id}
          preview={{
            onClose: close,
            onFull: () => go(href.task(id)),
            ...(at >= 0 && {
              steps: (
                <>
                  <IconButton icon={ChevronUp} label="Previous task" size="nav" disabled={at === 0} onClick={() => step(-1)} />
                  <IconButton icon={ChevronDown} label="Next task" size="nav" disabled={at === around.ids.length - 1} onClick={() => step(1)} />
                  <Text role="small" tone="faint">{`${at + 1} of ${around.ids.length}`}</Text>
                </>
              ),
            }),
          }}
        />
      </ShellContext.Provider>
    </aside>
  );
}

const shownAs = (id: string): string => `[data-card="${CSS.escape(id)}"], a[data-row="${CSS.escape(id)}"]`;

/** The tasks of the column or the list the previewed one stands in, as drawn; its card is marked and ↑ ↓ walk them. */
function useAround(id: string | null): { ids: string[] } {
  const [around, setAround] = useState<{ ids: string[] }>({ ids: [] });
  useEffect(() => {
    if (id === null) return;
    const read = (): void => {
      const cards = [...document.querySelectorAll<HTMLElement>(shownAs(id))].filter((one) => one.closest("[data-preview]") === null);
      for (const card of cards) if (!card.hasAttribute("data-previewed")) card.setAttribute("data-previewed", "");
      const column = cards[0]?.closest<HTMLElement>("[data-column]") ?? document.body;
      const ids = [...new Set([...column.querySelectorAll<HTMLElement>("[data-card], a[data-row]")].filter((one) => one.closest("[data-preview]") === null).map((one) => one.dataset["card"] ?? one.dataset["row"] ?? ""))];
      setAround((now) => (now.ids.join() === ids.join() ? now : { ids }));
    };
    read();
    const watch = new MutationObserver(read);
    watch.observe(document.body, { childList: true, subtree: true });
    return () => {
      watch.disconnect();
      for (const one of document.querySelectorAll("[data-previewed]")) one.removeAttribute("data-previewed");
    };
  }, [id]);
  useEffect(() => {
    if (id === null) return;
    const keys = (event: KeyboardEvent): void => {
      const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
      const target = event.target as Element | null;
      if (by === 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || isTypingInto(event.target)) return;
      // Inside the preview the arrows scroll it, and a list or menu has its own.
      if (target?.closest("[data-preview], [role=listbox], [role=menu], [role=dialog]") != null) return;
      // The top layer is the preview itself; anything under a menu or a sheet is not heard.
      if (currentLayers().length > 1 && !keysFree(currentLayers())) return;
      const next = around.ids[around.ids.indexOf(id) + by];
      if (next === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      showPreview(next);
      document.querySelector(shownAs(next))?.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    window.addEventListener("keydown", keys, true);
    return () => window.removeEventListener("keydown", keys, true);
  }, [id, around]);
  return around;
}
