import { Button, Confirm, FormGroup, FormRow, Text } from "@reemoat/ui";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { ReadsOnly } from "./GithubAgents";
import { useBack } from "./hooks";
import { Outside } from "./Marks";
import { refusalWords } from "./model";
import { go, href } from "../route";
import type { GithubAppAnswer } from "./types";

/** Server settings' row of the GitHub App; nothing where there is none and none can be made. */
export function GithubAppRow(): ReactNode {
  const { store } = useApp();
  const [said, setSaid] = useState<GithubAppAnswer | null>(null);
  const [asking, setAsking] = useState(false);
  const failed = useCallback(
    (cause: unknown): void => {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else toast("error", refusalWords(cause));
    },
    [store],
  );
  useEffect(() => void store.client.git.app().then(setSaid, failed), [store, failed]);
  // A read that fails here leaves what is drawn.
  useBack(() => void store.client.git.app().then(setSaid, () => {}));
  if (said === null || (said.app === null && !said.canMake)) return null;
  const { app } = said;
  if (app === null) {
    return (
      <FormGroup title="GitHub">
        <FormRow label="GitHub App" value="Not set up">
          <Button size="sm" kind="secondary" flush="end" onClick={() => go(href.setting("server-settings", "github"))}>Set up</Button>
        </FormRow>
      </FormGroup>
    );
  }
  return (
    <FormGroup title="GitHub">
      <FormRow label="GitHub App" long {...(app.problem !== undefined && { error: "Its stored key cannot be read." })}>
        <Text wrap><Outside url={app.url}>{app.name}</Outside></Text>
        {app.from === "page" && <Button size="sm" kind="secondary" flush="end" onClick={() => setAsking(true)}>Remove…</Button>}
      </FormRow>
      {said.appLacks !== undefined && said.appLacks.length > 0 && <ReadsOnly lacks={said.appLacks} url={said.permissionsUrl} />}
      {asking && (
        <Confirm
          title="Remove the GitHub App?"
          confirm="Remove"
          danger
          onClose={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            void store.client.git.removeApp().then(() => setSaid({ app: null, canMake: said.canMake }), failed);
          }}
        >
          <Text as="p" wrap>Every workspace loses its installations. Pull requests stay.</Text>
        </Confirm>
      )}
    </FormGroup>
  );
}
