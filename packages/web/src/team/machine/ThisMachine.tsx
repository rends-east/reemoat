import { Button as KitButton, Foot, FootActs, Stack } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { Button, FIELD } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { toast } from "../../ui/Toast";
import { useRefusal } from "../account/bits";
import { useApp } from "../context";
import type { Health } from "./daemon";

const ROW = "flex min-h-11 flex-wrap items-center gap-2 px-3 py-2 text-sm";

export function ThisMachine({ machineId, name, linked, health, onRenamed }: { machineId: string; name: string; linked: boolean; health: Health | null; onRenamed: (name: string) => void }): ReactNode {
  const { store } = useApp();
  const refusal = useRefusal();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rename = async (): Promise<void> => {
    const next = (draft ?? "").trim();
    if (next === "" || busy) return;
    if (next === name) return setDraft(null);
    setBusy(true);
    setError(null);
    try {
      await store.client.renameMachine(machineId, next);
      // The team server keeps its own copy of the name until the machine links again.
      if (linked) await store.client.renameHere(machineId, next);
      await store.refreshMachines();
      onRenamed(next);
      setDraft(null);
      toast("ok", `${name} is now ${next}.`);
    } catch (cause) {
      setError(refusal(cause));
    }
    setBusy(false);
  };
  return (
    <Stack gap="s">
    <div className="divide-y divide-edge rounded-lg bg-surface">
      {draft === null ? (
        <div className={ROW}>
          <span className="text-muted">Name</span>
          <span className="min-w-0 flex-1 text-right wrap-anywhere">{name}</span>
          <Button size="sm" ariaLabel={`Rename ${name}`} onClick={() => setDraft(name)}>Rename</Button>
        </div>
      ) : (
        <form
          className={ROW}
          onSubmit={(event) => {
            event.preventDefault();
            void rename();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") setDraft(null);
          }}
        >
          <input {...VERBATIM_FIELD} aria-label="Machine name" autoFocus value={draft} onChange={(event) => setDraft(event.target.value)} className={`min-w-0 flex-1 basis-40 ${FIELD}`} />
          {error !== null && <p role="alert" className="w-full text-xs text-danger">{error}</p>}
        </form>
      )}
      {health?.version !== undefined && (
        <div className={ROW}>
          <span className="text-muted">Reemoat</span>
          <span className="min-w-0 flex-1 text-right">{health.version}</span>
        </div>
      )}
      {health?.localOnly === true && (
        <div className={ROW}>
          <span className="text-muted">Kept to its own computer</span>
          <span className="min-w-0 flex-1 text-right">Yes</span>
        </div>
      )}
    </div>
      {draft !== null && (
        <>
          <Foot>
            <KitButton wide kind="finish" disabled={draft.trim() === ""} busy={busy} onClick={() => void rename()}>Save</KitButton>
          </Foot>
          <FootActs cancel={{ label: "Cancel", onPress: () => setDraft(null) }} />
        </>
      )}
    </Stack>
  );
}
