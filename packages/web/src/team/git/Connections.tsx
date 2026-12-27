import { Copy, Unplug } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Notice, Button as KitButton, Foot, FootActs, Form, FormGroup, FormRow, Input, List, ListRow, QuietPick, Stack, Text } from "@reemoat/ui";
import { Button, Empty, IconButton, Skeleton } from "../../ui/bits";
import { RowActions } from "../../ui/kit/RowActions";
import { ConfirmAct } from "../settings/kit";
import { toast } from "../../ui/Toast";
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
    <Stack gap="s">
      <Installations />
      {held === null ? (
        <Skeleton rows={2} />
      ) : held === "failed" ? (
        <Empty failed action={<Button size="sm" onClick={() => void store.git.loadConnections()}>Retry</Button>}>The connections did not load.</Empty>
      ) : (
        <>
          {!held.configured && <Notice>{NOT_CONFIGURED}</Notice>}
          {held.connections.length === 0 && (held.configured || !held.canManage) && <FormGroup><FormRow label={<Text tone="muted">No token is connected.</Text>} /></FormGroup>}
          {held.connections.length > 0 && (
            <List label="Connections">
              {held.connections.map((one) => (
                <Row key={one.id} connection={one} manages={held.canManage} onReplace={() => setForm(typeof form === "object" && form?.id === one.id ? null : one)} onSecret={setTold} />
              ))}
              {held.canManage && held.configured && form === null && <FormRow kind="act" label="Add a connection" onPress={() => setForm("new")} />}
            </List>
          )}
          {told !== null && <Secret told={told} onDone={() => setTold(null)} />}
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
    </Stack>
  );
}

function Row({ connection, manages, onReplace, onSecret }: { connection: Connection; manages: boolean; onReplace: () => void; onSecret: (told: Connected | null) => void }): ReactNode {
  const { store, state } = useApp();
  const [armed, setArmed] = useState<"rotate" | "disconnect" | null>(null);
  const [hook, setHook] = useState(false);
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
    <>
      <ListRow
        title={
          <span className="wrap-anywhere">
            <span className="font-medium">{connection.account}</span> on {providerName(provider)} at <Outside url={connection.instanceUrl}>{connection.instanceUrl}</Outside>
          </span>
        }
        note={
          <>
            {deliveryWords(connection, Date.now(), ago)}
            {connection.problem !== null && <span role="alert" className="block text-danger">{problemWords(connection.problem, provider)}</span>}
          </>
        }
        {...(manages && {
          menu: (
            <RowActions
              label={`Actions for ${connection.account}`}
              items={[
                { kind: "act", label: "Replace token…", onPick: onReplace },
                { kind: "act", label: "New secret…", onPick: () => setArmed("rotate") },
                { kind: "line" },
                { kind: "act", label: "Disconnect…", danger: true, onPick: () => setArmed("disconnect") },
              ]}
            />
          ),
        })}
      />
      <FormRow kind="disclosure" label="Webhook set-up" open={hook} onPress={() => setHook(!hook)} />
      {hook && (
        <div className="px-4 pb-3">
          <Hook provider={provider} path={connection.webhookPath} />
        </div>
      )}
      {armed === "rotate" && (
        <ConfirmAct
          title="Make a new webhook secret?"
          words="The old one stops working at once."
          act="Make new"
          danger={false}
          onAct={() => void act(async (w) => onSecret(await store.client.git.rotateWebhook(w, connection.id)))}
          onClose={() => setArmed(null)}
        />
      )}
      {armed === "disconnect" && (
        <ConfirmAct
          title="Disconnect?"
          words={
            provider === "github"
              ? "The token and secret are erased; pull requests and their links stay."
              : `The token and secret are erased, and its ${provider === "gitlab" ? "merge requests" : "pull requests"} leave every task.`
          }
          act="Disconnect" icon={Unplug}
          onAct={() =>
            void act(async (w) => {
              await store.client.git.disconnect(w, connection.id);
              onSecret(null);
            })
          }
          onClose={() => setArmed(null)}
        />
      )}
    </>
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
    <Notice action={<Button size="sm" onClick={onDone}>Close</Button>}>
      <Stack gap="xs">
        <Text weight={500}>Copy the secret now: it is not shown again.</Text>
        <Hook provider={provider} path={webhookPath} secret={told.webhookSecret} />
        <Text role="small" tone="muted" as="p">
          {provider === "github" ? "Without a webhook, GitHub is asked every few minutes." : `Without a webhook, nothing is read from ${providerName(provider)}.`}
        </Text>
      </Stack>
    </Notice>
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
    <Form onSubmit={() => void save()}>
      <Stack gap="s">
        <FormGroup {...(server && old === null && { note: provider === "gitlab" ? "Like https://gitlab.com or your own GitLab." : `The address your ${providerName(provider)} is opened at.` })}>
          {old === null && (
            <FormRow label="Git server">
              <QuietPick
                label="Git server"
                value={provider}
                items={(Object.keys(PROVIDER_NAME) as Provider[]).map((one) => ({ value: one, label: PROVIDER_NAME[one] }))}
                onChange={(next) => {
                  setProvider(next);
                  setError(null);
                }}
                trigger={<span>{PROVIDER_NAME[provider]}</span>}
                align="right"
                look="words"
              />
            </FormRow>
          )}
          {server && old === null && <FormRow label="Server address" field={<Input bare verbatim label="Server address" type="url" value={address} onChange={setAddress} />} />}
        </FormGroup>
        <FormGroup note={tokenHint(provider)}>
          <FormRow label="Access token" field={<Input bare verbatim label="Access token" type="password" autoComplete="off" value={typed} onChange={setTyped} />} />
        </FormGroup>
        {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
        <Foot>
          <KitButton wide kind="finish" type="submit" busy={busy} disabled={typed.trim() === "" || (server && address.trim() === "")}>Connect</KitButton>
        </Foot>
        {onCancel !== null && <FootActs cancel={{ label: "Cancel", onPress: onCancel }} />}
      </Stack>
    </Form>
  );
}
