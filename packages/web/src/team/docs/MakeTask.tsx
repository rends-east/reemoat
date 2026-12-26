import { useState, type ReactNode } from "react";
import { Button, FIELD } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { TwinNotice } from "../board/TwinNotice";
import { useApp } from "../context";
import type { Twin } from "../texts";
import { Modal } from "../parts";
import { docLink, linkItem, plain, titled } from "./model";
import type { DocSession } from "./save";

export type TaskFrom = { kind: "selection"; text: string } | { kind: "item"; line: number; text: string };

const SHORT = 80;

export function MakeTask({ docId, session, from, onClose }: { docId: string; session: DocSession; from: TaskFrom; onClose: () => void }): ReactNode {
  const { store } = useApp();
  const [title, setTitle] = useState(() => plain(from.text).text.trim().slice(0, 200));
  const [busy, setBusy] = useState(false);
  const [twin, setTwin] = useState<Twin | null>(null);
  const make = async (allowDuplicate = false): Promise<void> => {
    if (busy || title.trim() === "") return;
    setBusy(true);
    const more = from.kind === "selection" && from.text.length > SHORT ? `\n\n> ${from.text.replaceAll("\n", "\n> ")}` : "";
    setTwin(null);
    const task = await store.createOrTwin({ title: title.trim(), description: `From ${docLink("doc", docId, titled(session.title))}${more}`, ...(allowDuplicate && { allowDuplicate }) });
    setBusy(false);
    if (task === null) return;
    if ("twin" in task) return setTwin(task);
    const link = docLink("task", task.id, task.key);
    if (from.kind === "item") session.edit({ content: linkItem(session.content, from.line, from.text, link) });
    // A short stretch that still stands alone in the text becomes the link.
    else if (from.text.length <= SHORT && !from.text.includes("\n") && session.content.split(from.text).length === 2) session.edit({ content: session.content.replace(from.text, () => link) });
    toast("ok", `${task.key} created`);
    onClose();
  };
  return (
    <Modal title="Create a task" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void make();
        }}
        className="flex flex-col gap-2"
      >
        <input autoFocus value={title} maxLength={500} onChange={(event) => setTitle(event.target.value)} aria-label="Task title" className={FIELD} />
        {twin !== null && <TwinNotice twin={twin.twin} onOpen={onClose} onAnyway={() => void make(true)} />}
        <p className="text-xs text-muted">The task links back to this document. No agent is started.</p>
        <div className="flex justify-end gap-2">
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" type="submit" tone="primary" disabled={busy || title.trim() === ""}>Create task</Button>
        </div>
      </form>
    </Modal>
  );
}
