import { Button, Foot, Form, FormGroup, FormRow, Input, Stack, Text } from "@reemoat/ui";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { refusalWords } from "../git/model";
import type { AllowEntry } from "../git/types";
import { go, href } from "../route";
import { SubPage } from "../settings/SubPage";

/** Server settings' list of private addresses a workspace may connect to. */
export function AllowGroup(): ReactNode {
  const { store } = useApp();
  const [entries, setEntries] = useState<AllowEntry[] | null>(null);
  const failed = useCallback(
    (cause: unknown): void => {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else toast("error", refusalWords(cause));
    },
    [store],
  );
  const load = useCallback(() => store.client.git.allow().then(setEntries, failed), [store, failed]);
  useEffect(() => void load(), [load]);
  if (entries === null) return null;
  return (
    <FormGroup title="Private Git servers">
      {entries.map((one) => (
        <FormRow key={one.entry} marker={false} label={<Text mono wrap>{one.entry}</Text>}>
          {one.from === "page" && (
            <Button size="sm" kind="quiet" flush="end" label={`Remove ${one.entry}`} onClick={() => void store.client.git.removeAllow(one.entry).then(load, failed)}>Remove</Button>
          )}
        </FormRow>
      ))}
      <FormRow kind="act" label="Add" marker={false} onPress={() => go(href.setting("server-settings", "git"))} />
    </FormGroup>
  );
}

const WORDS: Record<string, string> = {
  bad_entry: "A host and port. Some addresses are never open.",
  entry_exists: "It is listed already.",
};

export function AllowPage(): ReactNode {
  const { store } = useApp();
  const [entry, setEntry] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const back = href.setting("server-settings");
  const save = async (): Promise<void> => {
    if (busy || entry.trim() === "") return;
    setBusy(true);
    setError(null);
    try {
      await store.client.git.addAllow(entry.trim());
      return go(back);
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(ApiError.isApiError(cause) ? (WORDS[cause.code] ?? refusalWords(cause)) : refusalWords(cause));
    }
  };
  return (
    <SubPage title="Private Git server" back={back} name="Server settings">
      <Form onSubmit={() => void save()}>
        <Stack gap="s">
          <FormGroup note="e.g. git.home.lan:3000">
            <FormRow label="Host and port" {...(error !== null && { error })} field={<Input bare verbatim autoFocus label="Host and port" value={entry} onChange={(next) => (setError(null), setEntry(next))} />} />
          </FormGroup>
          <Foot>
            <Button wide kind="finish" type="submit" busy={busy} disabled={entry.trim() === ""}>Add</Button>
          </Foot>
        </Stack>
      </Form>
    </SubPage>
  );
}
