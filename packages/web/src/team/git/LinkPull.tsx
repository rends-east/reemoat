import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Form, FormGroup, FormRow, Input, Stack } from "@reemoat/ui";
import { Button } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { Modal } from "../parts";
import { useGit } from "./hooks";
import { linkExample, linkRefusal, pullNoun } from "./model";

export function LinkPull({ taskId, merge = false, onClose }: { taskId: string; merge?: boolean; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { installations, connections } = useGit();
  useEffect(() => {
    void store.git.loadInstallations();
    void store.git.loadConnections();
  }, [store]);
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
          <Button size="sm" tone="finish" disabled={busy || url.trim() === ""} onClick={() => void save()}>Link</Button>
        </>
      }
    >
      <Form onSubmit={() => void save()}>
        <Stack gap="s">
          <FormGroup note={linkExample(installations, connections)}>
            <FormRow label="Address" {...(error !== null && { error })} field={<Input bare verbatim autoFocus label="Address" type="url" value={url} onChange={(next) => (setError(null), setUrl(next))} />} />
          </FormGroup>
        </Stack>
      </Form>
    </Modal>
  );
}
