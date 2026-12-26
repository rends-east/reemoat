import { useState, type ReactNode } from "react";
import { Button, FIELD } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { TwinNotice } from "../board/TwinNotice";
import { useApp } from "../context";
import { Modal } from "../parts";
import { href } from "../route";
import { twinOf, type Twin } from "../texts";
import type { Comment } from "../types";

/** A subtask made out of a comment, with its thread quoted by the server. */
export function SubtaskFrom({ comment, onClose }: { comment: Comment; onClose: () => void }): ReactNode {
  const { store } = useApp();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [twin, setTwin] = useState<Twin | null>(null);

  const make = async (allowDuplicate = false): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setTwin(null);
    await store.act(async (w) => {
      try {
        const made = await store.client.subtaskOfComment(w, comment.id, { ...(title.trim() !== "" && { title: title.trim() }), ...(allowDuplicate && { allowDuplicate }) });
        await Promise.all([store.loadTask(made.id), store.loadTalk(comment.taskId)]);
        toast("ok", `${made.key} created`, { label: "Open", href: href.task(made.id) });
        onClose();
      } catch (cause) {
        const found = twinOf(cause);
        if (found === null) throw cause;
        setTwin(found);
      }
    });
    setBusy(false);
  };

  return (
    <Modal title="Make a subtask" onClose={onClose}>
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void make();
        }}
      >
        <input autoFocus value={title} maxLength={500} onChange={(event) => setTitle(event.target.value)} aria-label="Title" placeholder="Title (left empty, taken from the comment)" className={FIELD} />
        <p className="text-xs text-muted">The thread is quoted in it, and each links to the other.</p>
        {twin !== null && <TwinNotice twin={twin.twin} onOpen={onClose} onAnyway={() => void make(true)} />}
        <div className="flex justify-end gap-2">
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" type="submit" tone="primary" disabled={busy}>Create subtask</Button>
        </div>
      </form>
    </Modal>
  );
}
