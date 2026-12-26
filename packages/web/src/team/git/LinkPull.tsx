import { useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, FIELD } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { toast } from "../../ui/Toast";
import { Labelled } from "../automation/Fields";
import { useApp } from "../context";
import { Modal } from "../parts";
import { linkRefusal, pullNoun } from "./model";

export function LinkPull({ taskId, merge = false, onClose }: { taskId: string; merge?: boolean; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined || busy || url.trim() === "") return;
    setBusy(true);
    setError(null);
    try {
      store.git.said(taskId, await store.client.git.link(w, taskId, url.trim()));
      toast("ok", merge ? "Merge request linked" : "Pull request linked");
      onClose();
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(linkRefusal(cause));
    }
  };
  return (
    <Modal
      title={`Link a ${pullNoun(merge)}`}
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" tone="primary" disabled={busy || url.trim() === ""} onClick={() => void save()}>Link</Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Labelled label="Address" hint={merge ? "The address of a merge request GitLab has told of." : "Like https://github.com/owner/repository/pull/12"}>
          {(id) => <input {...VERBATIM_FIELD} autoFocus id={id} inputMode="url" value={url} onChange={(event) => setUrl(event.target.value)} className={`w-full min-w-0 ${FIELD}`} />}
        </Labelled>
      </form>
      {error !== null && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}
    </Modal>
  );
}
