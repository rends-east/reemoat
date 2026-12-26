import { Copy, KeyRound, Trash2, Unplug } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Empty, FIELD, IconButton, Skeleton, TwoStep } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { toast } from "../../ui/Toast";
import { Labelled } from "../automation/Fields";
import { useApp } from "../context";
import { ago, copy } from "../parts";
import { useGit } from "./hooks";
import { Outside } from "./Marks";
import { deliveryWords, HOOK_EVENTS, hookAddress, NOT_CONFIGURED, problemWords, refusalWords, tokenOf } from "./model";
import type { Connected, Connection } from "./types";

export function Connections(): ReactNode {
  const { store } = useApp();
  const { connections: held, epoch } = useGit();
  /** Told once by the server; gone with the page. */
  const [told, setTold] = useState<Connected | null>(null);
  const [replacing, setReplacing] = useState(false);
  useEffect(() => void store.git.loadConnections(), [store, epoch]);

  return (
    <div className="mt-4">
      <h3 className="mb-1 text-sm font-semibold">Connection to GitHub</h3>
      {held === null ? (
        <Skeleton rows={2} />
      ) : held === "failed" ? (
        <Empty failed action={<Button onClick={() => void store.git.loadConnections()}>Retry</Button>}>The connection did not load.</Empty>
      ) : (
        <>
          {!held.configured && <p role="status" className="mb-2 rounded-md border border-edge-strong px-3 py-2 text-sm">{NOT_CONFIGURED}</p>}
          {held.connections.length === 0 && (held.configured || !held.canManage) && <p className="mb-2 text-sm text-muted">Not connected. Pull requests are only read where their repository is public.</p>}
          {held.connections.map((one) => (
            <Row key={one.id} connection={one} manages={held.canManage} onReplace={() => setReplacing(!replacing)} onSecret={setTold} />
          ))}
          {told !== null && <Secret told={told} onDone={() => setTold(null)} />}
          {held.canManage && held.configured && (held.connections.length === 0 || replacing) && (
            <TokenForm
              onConnected={(answer) => {
                setTold(answer);
                setReplacing(false);
              }}
            />
          )}
        </>
      )}
    </div>
  );
}

function Row({ connection, manages, onReplace, onSecret }: { connection: Connection; manages: boolean; onReplace: () => void; onSecret: (told: Connected | null) => void }): ReactNode {
  const { store, state } = useApp();
  const [armed, setArmed] = useState<"rotate" | "disconnect" | null>(null);
  const act = async (work: (w: string) => Promise<void>): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined) return;
    try {
      await work(w);
      await store.git.loadConnections();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else toast("error", refusalWords(cause));
    }
  };
  return (
    <div className="mb-2 rounded-lg border border-edge px-3 py-2">
      <p className="text-sm wrap-anywhere">
        <span className="font-medium">{connection.account}</span> at <Outside url={connection.instanceUrl}>{connection.instanceUrl}</Outside>
      </p>
      <p className="text-xs text-muted">{deliveryWords(connection, Date.now(), ago)}</p>
      {connection.problem !== null && <p role="alert" className="text-xs text-danger">{problemWords(connection.problem)}</p>}
      <details className="mt-1 text-xs text-muted">
        <summary className="tap py-1">Webhook set-up</summary>
        <Hook path={connection.webhookPath} />
      </details>
      {manages && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {armed === null && <Button size="sm" onClick={onReplace}>Replace token</Button>}
          {armed !== "disconnect" && (
            <TwoStep
              armed={armed === "rotate"}
              onArm={(next) => setArmed(next ? "rotate" : null)}
              question="Make a new webhook secret? The old one stops working at once."
              act={{ label: "Make new" }}
              onAct={() => act(async (w) => onSecret(await store.client.git.rotateWebhook(w, connection.id)))}
              rest={
                <Button size="sm" onClick={() => setArmed("rotate")}>
                  <KeyRound size={13} aria-hidden />
                  New secret
                </Button>
              }
            />
          )}
          {armed !== "rotate" && (
            <TwoStep
              armed={armed === "disconnect"}
              onArm={(next) => setArmed(next ? "disconnect" : null)}
              question="Disconnect? The token and secret are erased; pull requests and their links stay."
              act={{ label: "Disconnect", danger: true, icon: Trash2 }}
              onAct={() =>
                act(async (w) => {
                  await store.client.git.disconnect(w, connection.id);
                  onSecret(null);
                })
              }
              rest={
                <Button size="sm" onClick={() => setArmed("disconnect")}>
                  <Unplug size={13} aria-hidden />
                  Disconnect
                </Button>
              }
            />
          )}
        </div>
      )}
    </div>
  );
}

function Copied({ name, value }: { name: string; value: string }): ReactNode {
  return (
    <div className="flex min-w-0 items-center gap-1">
      <span className="w-16 shrink-0 text-muted">{name}</span>
      <code className="min-w-0 flex-1 break-all text-fg">{value}</code>
      <IconButton icon={Copy} label={`Copy the ${name.toLowerCase()}`} size="sm" onClick={() => copy(value, name)} />
    </div>
  );
}

/** What is typed at GitHub, under a repository's or an organisation's webhooks. */
function Hook({ path, secret }: { path: string; secret?: string }): ReactNode {
  return (
    <div className="flex flex-col gap-1 text-xs">
      <p className="text-muted">Add a webhook at GitHub with content type application/json and these events.</p>
      <Copied name="Address" value={hookAddress(window.location.origin, path)} />
      {secret !== undefined && <Copied name="Secret" value={secret} />}
      <div className="flex min-w-0 items-center gap-1">
        <span className="w-16 shrink-0 text-muted">Events</span>
        <span className="min-w-0 flex-1 text-fg">{HOOK_EVENTS.join(", ")}</span>
        <IconButton icon={Copy} label="Copy the events" size="sm" onClick={() => copy(HOOK_EVENTS.join(", "), "Events")} />
      </div>
    </div>
  );
}

function Secret({ told, onDone }: { told: Connected; onDone: () => void }): ReactNode {
  return (
    <div role="status" className="mb-2 rounded-lg border border-brand px-3 py-2">
      <p className="mb-1 text-sm font-medium">Copy the secret now: it is not shown again.</p>
      <Hook path={told.connection.webhookPath} secret={told.webhookSecret} />
      <p className="mt-1 text-xs text-muted">Without a webhook, GitHub is asked every few minutes.</p>
      <Button size="sm" className="mt-2" onClick={onDone}>Done</Button>
    </div>
  );
}

function TokenForm({ onConnected }: { onConnected: (answer: Connected) => void }): ReactNode {
  const { store, state } = useApp();
  // Held here alone, and gone with the form.
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined || busy) return;
    const read = tokenOf(typed);
    if ("error" in read) return setError(read.error);
    setBusy(true);
    setError(null);
    try {
      const answer = await store.client.git.connect(w, read.token);
      setTyped("");
      setBusy(false);
      onConnected(answer);
      void store.git.loadConnections();
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(refusalWords(cause));
    }
  };
  return (
    <form
      className="mt-2 flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Labelled label="Access token" hint="Read access to pull requests, checks, commit statuses and metadata; Actions too if you can.">
        {(id) => <input {...VERBATIM_FIELD} id={id} type="password" autoComplete="off" value={typed} onChange={(event) => setTyped(event.target.value)} className={`w-full min-w-0 ${FIELD}`} />}
      </Labelled>
      {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
      <div>
        <Button type="submit" tone="primary" disabled={busy || typed.trim() === ""}>Connect</Button>
      </div>
    </form>
  );
}
