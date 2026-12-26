import { Copy, KeyRound, Plus, Trash2, Unplug } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Empty, FIELD, IconButton, Skeleton, TwoStep } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { toast } from "../../ui/Toast";
import { Choice, Labelled } from "../automation/Fields";
import { useApp } from "../context";
import { ago, copy } from "../parts";
import { useGit } from "./hooks";
import { Installations } from "./Installations";
import { Outside } from "./Marks";
import { addressOf, deliveryWords, hookAddress, hookOf, NOT_CONFIGURED, problemWords, PROVIDER_NAME, providerName, refusalWords, tokenHint, tokenOf } from "./model";
import type { Connected, Connection, Provider } from "./types";

export function Connections(): ReactNode {
  const { store } = useApp();
  const { connections: held, epoch } = useGit();
  /** Told once by the server; gone with the page. */
  const [told, setTold] = useState<Connected | null>(null);
  /** The form that is open: empty for a new one, or the connection whose token is replaced. */
  const [form, setForm] = useState<Connection | "new" | null>(null);
  useEffect(() => void store.git.loadConnections(), [store, epoch]);

  return (
    <div className="mt-4">
      <h3 className="mb-1 text-sm font-semibold">Connection to GitHub and other Git servers</h3>
      <Installations />
      {held === null ? (
        <Skeleton rows={2} />
      ) : held === "failed" ? (
        <Empty failed action={<Button onClick={() => void store.git.loadConnections()}>Retry</Button>}>The connections did not load.</Empty>
      ) : (
        <>
          {!held.configured && <p role="status" className="mb-2 rounded-md border border-edge-strong px-3 py-2 text-sm">{NOT_CONFIGURED}</p>}
          {held.connections.length === 0 && (held.configured || !held.canManage) && <p className="mb-2 text-sm text-muted">No token is connected.</p>}
          {held.connections.map((one) => (
            <Row key={one.id} connection={one} manages={held.canManage} onReplace={() => setForm(typeof form === "object" && form?.id === one.id ? null : one)} onSecret={setTold} />
          ))}
          {told !== null && <Secret told={told} onDone={() => setTold(null)} />}
          {held.canManage && held.configured && held.connections.length > 0 && form === null && (
            <Button size="sm" onClick={() => setForm("new")}>
              <Plus size={13} aria-hidden />
              Add a connection
            </Button>
          )}
          {held.canManage && held.configured && (held.connections.length === 0 || form !== null) && (
            <TokenForm
              key={form === null || form === "new" ? "new" : form.id}
              old={form === "new" ? null : form}
              onCancel={held.connections.length === 0 ? null : () => setForm(null)}
              onConnected={(answer) => {
                setTold(answer);
                setForm(null);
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
  const { provider } = connection;
  const act = async (work: (w: string) => Promise<void>): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined) return;
    try {
      await work(w);
      await store.git.loadConnections();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else toast("error", refusalWords(cause, provider));
    }
  };
  return (
    <div className="mb-2 rounded-lg border border-edge px-3 py-2">
      <p className="text-sm wrap-anywhere">
        <span className="font-medium">{connection.account}</span> on {providerName(provider)} at <Outside url={connection.instanceUrl}>{connection.instanceUrl}</Outside>
      </p>
      <p className="text-xs text-muted">{deliveryWords(connection, Date.now(), ago)}</p>
      {connection.problem !== null && <p role="alert" className="text-xs text-danger">{problemWords(connection.problem, provider)}</p>}
      <details className="mt-1 text-xs text-muted">
        <summary className="tap py-1">Webhook set-up</summary>
        <Hook provider={provider} path={connection.webhookPath} />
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
              question={
                provider === "github"
                  ? "Disconnect? The token and secret are erased; pull requests and their links stay."
                  : `Disconnect? The token and secret are erased, and its ${provider === "gitlab" ? "merge requests" : "pull requests"} leave every task.`
              }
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

/** What is typed at the server, where its webhooks are made. */
function Hook({ provider, path, secret }: { provider: string; path: string; secret?: string }): ReactNode {
  const hook = hookOf(provider);
  return (
    <div className="flex flex-col gap-1 text-xs">
      <p className="text-muted">{hook.where}</p>
      <Copied name="Address" value={hookAddress(window.location.origin, path)} />
      {secret !== undefined && <Copied name={hook.secretName} value={secret} />}
      <div className="flex min-w-0 items-center gap-1">
        <span className="w-16 shrink-0 text-muted">Events</span>
        <span className="min-w-0 flex-1 text-fg">{hook.events.join(", ")}</span>
        <IconButton icon={Copy} label="Copy the events" size="sm" onClick={() => copy(hook.events.join(", "), "Events")} />
      </div>
    </div>
  );
}

function Secret({ told, onDone }: { told: Connected; onDone: () => void }): ReactNode {
  const { provider, webhookPath } = told.connection;
  return (
    <div role="status" className="mb-2 rounded-lg border border-brand px-3 py-2">
      <p className="mb-1 text-sm font-medium">Copy the secret now: it is not shown again.</p>
      <Hook provider={provider} path={webhookPath} secret={told.webhookSecret} />
      <p className="mt-1 text-xs text-muted">
        {provider === "github" ? "Without a webhook, GitHub is asked every few minutes." : `Without a webhook, nothing is read from ${providerName(provider)}.`}
      </p>
      <Button size="sm" className="mt-2" onClick={onDone}>Done</Button>
    </div>
  );
}

function TokenForm({ old, onConnected, onCancel }: { old: Connection | null; onConnected: (answer: Connected) => void; onCancel: (() => void) | null }): ReactNode {
  const { store, state } = useApp();
  const [provider, setProvider] = useState<Provider>((old?.provider as Provider | undefined) ?? "github");
  const [address, setAddress] = useState(old?.instanceUrl ?? "");
  // Held here alone, and gone with the form.
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const server = provider !== "github";
  const save = async (): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined || busy) return;
    const at = server ? addressOf(address) : null;
    if (at !== null && "error" in at) return setError(at.error);
    const read = tokenOf(typed);
    if ("error" in read) return setError(read.error);
    setBusy(true);
    setError(null);
    try {
      const answer = await store.client.git.connect(w, { provider, ...(at !== null && { instanceUrl: at.url }), token: read.token });
      setTyped("");
      setBusy(false);
      onConnected(answer);
      void store.git.loadConnections();
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(refusalWords(cause, provider));
    }
  };
  return (
    <form
      aria-label={old === null ? "New connection" : `New token for ${old.account}`}
      className="mt-2 flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {old === null && (
        <Choice
          label="Git server"
          names={PROVIDER_NAME}
          value={provider}
          onChange={(next) => {
            setProvider(next);
            setError(null);
          }}
        />
      )}
      {server && old === null && (
        <Labelled label="Server address" hint={provider === "gitlab" ? "Like https://gitlab.com or your own GitLab." : `The address your ${providerName(provider)} is opened at.`}>
          {(id) => <input {...VERBATIM_FIELD} id={id} inputMode="url" value={address} onChange={(event) => setAddress(event.target.value)} className={`w-full min-w-0 ${FIELD}`} />}
        </Labelled>
      )}
      <Labelled label="Access token" hint={tokenHint(provider)}>
        {(id) => <input {...VERBATIM_FIELD} id={id} type="password" autoComplete="off" value={typed} onChange={(event) => setTyped(event.target.value)} className={`w-full min-w-0 ${FIELD}`} />}
      </Labelled>
      {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" tone="primary" disabled={busy || typed.trim() === "" || (server && address.trim() === "")}>Connect</Button>
        {onCancel !== null && <Button onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
