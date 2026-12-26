import { Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { Button, DangerButton } from "../ui/bits";
import { useApp } from "./context";
import { Modal, taskKey } from "./parts";
import { rightsOf } from "./roles";
import type { Role, Task } from "./types";

/** An owner, an admin, or whoever made it. */
export const mayDeleteTask = (task: Pick<Task, "createdBy">, role: Role | undefined, me: string | undefined): boolean => rightsOf(role).people || (rightsOf(role).write && task.createdBy === me);

export function DeleteTask({ task, onClose, onDone }: { task: Task; onClose: () => void; onDone?: () => void }): ReactNode {
  const { store } = useApp();
  const remove = (): void => {
    onClose();
    void store.deleteTask(task.id).then((done) => {
      if (done) onDone?.();
    });
  };
  return (
    <Modal
      title={`Delete ${taskKey(task)}?`}
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <DangerButton size="sm" icon={Trash2} onClick={remove}>Delete</DangerButton>
        </>
      }
    >
      <p className="text-sm">
        <strong className="wrap-anywhere">{task.title}</strong> goes with its comments, files and history. Runs on it are stopped. This cannot be undone.
      </p>
    </Modal>
  );
}
