import { useEffect, useState, type ReactNode } from "react";
import { orderKeys, rememberRevokedKey, thisBrowsersKey } from "../../account";
import * as cp from "../../cp";
import type { ApiKeyRecord } from "../../cp";
import { navigate } from "../../router";
import { settingsLeafPath, settingsPath } from "../../settings";
import type { Me } from "../../wire";
import { Button, Empty, SkeletonRow } from "../bits";
import { MeUnread } from "../Unreachable";
import { EmptyRow, Group } from "../kit/List";
import { KeyRow, KeyTable } from "./KeyRow";
import { OneTimeSecret } from "./OneTimeSecret";
import { ProvenAct } from "./ProvenAct";

/** Your own keys are one tap to revoke (Q3.219), and revoking this browser's signs it out. */
export function KeysSection({ me }: { me: Me | null }): ReactNode {
  const [keys, setKeys] = useState<ApiKeyRecord[] | "failed" | null>(null);

  const load = (): void => {
    void cp
      .myKeys()
      .then((rows) => setKeys(orderKeys(rows)))
      .catch(() => setKeys("failed"));
  };
  useEffect(load, []);

  // Not asked yet is a wait; only a read that failed is said (Q3.708).
  if (me === null) return <MeUnread />;

  const live = keys === null || keys === "failed" ? 0 : keys.filter((key) => key.revokedAt === null).length;
  const atCeiling = live >= MAX_KEYS;
  // Waits for the list but not for a failed read: minting does not need it, and the control plane refuses at its ceiling.
  const newKeyWaits = keys === null;
  const credential = cp.currentCredential();

  const revokeOwn = (record: ApiKeyRecord): (() => void) => {
    if (!thisBrowsersKey(credential, record.prefix)) return load;
    // Clear the credential before any re-read, or the dead key 401s into a session-expired gate. Only the notice is guarded.
    return () => {
      try {
        rememberRevokedKey(window.sessionStorage, record.prefix);
      } catch {
        // Private browsing, or storage disabled: the sign-in screen is still right.
      }
      cp.clearSession();
      window.location.href = "/";
    };
  };

  const newKey = (
    <Button tone="primary" size="sm" disabled={newKeyWaits || atCeiling} onClick={() => navigate(settingsLeafPath("new-key"))}>
      New key
    </Button>
  );

  return (
    // No title: "Keys" under a screen named API keys would say the screen's name twice.
    <Group
      count={keys === null || keys === "failed" ? undefined : `${String(live)} of ${String(MAX_KEYS)}`}
      action={newKey}
      footer={atCeiling ? `${MAX_KEYS} of ${MAX_KEYS}; revoke one first.` : "Keys never expire."}
    >
      {keys === null ? (
        <SkeletonRow />
      ) : keys === "failed" ? (
        <Empty failed action={<Button size="sm" onClick={load}>Try again</Button>}>
          Could not read your keys.
        </Empty>
      ) : keys.length === 0 ? (
        <EmptyRow>No keys yet.</EmptyRow>
      ) : (
        <KeyTable>
          {keys.map((record) => (
            <KeyRow
              key={record.id}
              record={record}
              thisBrowser={thisBrowsersKey(credential, record.prefix)}
              revoke={() => cp.revokeMyKey(record.id)}
              onRevoked={revokeOwn(record)}
            />
          ))}
        </KeyTable>
      )}
    </Group>
  );
}

/** Mints on a password, then shows the key once: it is in this screen's state and nowhere else, so leaving is the end of it. */
export function NewKeyScreen({ me }: { me: Me | null }): ReactNode {
  const [minted, setMinted] = useState<string | null>(null);
  const back = (): void => navigate(settingsPath("keys"), true);

  if (me === null) return <MeUnread />;
  if (minted === null) {
    return <ProvenAct me={me} label="Create key" run={(current) => cp.mintMyKey(current).then((answer) => setMinted(answer.apiKey))} onCancel={back} />;
  }
  return (
    <OneTimeSecret
      label="Your new API key"
      value={minted}
      note="Shown once. cpctl reads it from REEMOAT_CP_KEY."
      onDone={back}
    />
  );
}

/** Mirrors `MAX_KEYS_PER_USER` on the control plane; pincheck compares both declarations. */
const MAX_KEYS = 10;
