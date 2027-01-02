import { PanelRename } from "@reemoat/ui";
import { useSyncExternalStore, type ReactNode } from "react";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { taskKey } from "../parts";
import type { Task } from "../types";

let held: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void): (() => void) => (listeners.add(listener), () => listeners.delete(listener));

export function renameTask(id: string | null): void {
  held = id;
  for (const listener of listeners) listener();
}

export const useRenaming = (id: string): boolean => useSyncExternalStore(subscribe, () => held === id);

export function RenameTitle({ task, onEnd }: { task: Task; onEnd?: () => void }): ReactNode {
  const { store } = useApp();
  const end = (): void => {
    renameTask(null);
    onEnd?.();
  };
  return (
    <PanelRename
      value={task.title}
      label={`Title of ${taskKey(task)}`}
      max={500}
      onDone={(title) => {
        end();
        void store.saveText(task.id, { title }, task.textRevision).then((saved) => {
          if (saved !== null && "conflict" in saved) toast("error", `Somebody renamed it to “${saved.conflict.title}” meanwhile`);
        });
      }}
      onCancel={end}
    />
  );
}
