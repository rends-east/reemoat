import { useEffect, type ReactNode } from "react";
import { LAYER, useDismissible } from "../../ui/overlay";
import { go, href } from "../route";
import { ShellContext, useShell } from "../shell/PageHeader";
import { TaskPage } from "../task/TaskPage";
import { showPreview, usePreview } from "./open";

/** The task's own page in a panel at the right; the board stays live beside it. */
export function TaskPreview(): ReactNode {
  const id = usePreview();
  const shell = useShell();
  const close = (): void => showPreview(null);
  useDismissible("menu", close, id !== null);
  useEffect(() => () => showPreview(null), []);
  if (id === null) return null;
  return (
    <aside aria-label="Task preview" className={`animate-rise pt-safe fixed inset-y-0 right-0 ${LAYER.header} flex w-[min(46rem,100vw)] flex-col border-l border-edge bg-surface shadow-2xl`}>
      <ShellContext.Provider value={{ ...shell, collapsed: false, hasPanel: false }}>
        <TaskPage key={id} id={id} preview={{ onClose: close, onFull: () => go(href.task(id)) }} />
      </ShellContext.Provider>
    </aside>
  );
}
