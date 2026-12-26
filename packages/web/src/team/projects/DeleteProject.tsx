import { Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, DangerButton } from "../../ui/bits";
import type { ProjectTasks } from "../api";
import { useApp } from "../context";
import { Modal } from "../parts";
import type { Project } from "../types";
import { countWords, mayDeleteAll } from "./words";

export function DeleteProject({ project, onClose, onDone }: { project: Project; onClose: () => void; onDone: () => void }): ReactNode {
  const { store, state } = useApp();
  // The server's count, once it has asked.
  const [asked, setAsked] = useState<number | null>(null);
  const count = asked ?? project.progress.total;
  const closed = project.access === "private";
  const all = mayDeleteAll(state.workspace?.role ?? "guest", state.me?.id ?? "", project, state.tasks);
  // Of a private project nothing is chosen for the reader: keeping opens the tasks to others.
  const [choice, setChoice] = useState<ProjectTasks | null>(closed ? null : "keep");
  const [busy, setBusy] = useState(false);
  const remove = async (): Promise<void> => {
    setBusy(true);
    const answer = await store.deleteProject(project.id, count === 0 ? null : choice);
    setBusy(false);
    if (answer === "done") return onDone();
    if (answer === "refused") return onClose();
    setAsked(answer.ask);
    setChoice(null);
  };
  const option = (value: ProjectTasks, title: string, text: string, off = false): ReactNode => (
    <label className={`flex gap-2.5 rounded-md border border-edge-strong p-3 ${off ? "text-muted" : ""}`}>
      <input type="radio" name="project-tasks" className="mt-0.5 shrink-0 accent-current" checked={choice === value} disabled={off} onChange={() => setChoice(value)} />
      <span className="min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted">{text}</span>
      </span>
    </label>
  );
  return (
    <Modal
      title="Delete project?"
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <DangerButton size="sm" icon={Trash2} disabled={busy || (count > 0 && choice === null)} onClick={() => void remove()}>Delete project</DangerButton>
        </>
      }
    >
      <p className="text-sm wrap-anywhere">
        <strong>{project.name}</strong> is removed for everybody. This cannot be undone.
      </p>
      {count > 0 && (
        <fieldset className="mt-3 flex flex-col gap-2">
          <legend className="mb-2 text-sm">
            {closed ? `This project is private. What should happen to its ${countWords(count)}?` : `What should happen to its ${countWords(count)}?`}
          </legend>
          {option("keep", "Keep the tasks", closed ? "They stay, in no project, and everybody in the workspace but guests can then see them." : "They stay, in no project.")}
          {option(
            "delete",
            "Delete the tasks too",
            all ? "Each goes with its comments, files and history. Runs on them are stopped." : "Only an owner or admin may do this: not all of these tasks are yours.",
            !all,
          )}
        </fieldset>
      )}
    </Modal>
  );
}
