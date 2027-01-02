import { ArrowLeft, RotateCw } from "lucide-react";
import { Button, Chevron, Confirm, CopyButton, Empty, Foot, Form, FormGroup, FormRow, Input, List, ListRow, Skeleton, Stack, Text } from "@reemoat/ui";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { ago } from "../parts";
import { go, href, redirect } from "../route";
import { SettingsGroup } from "../settings/kit";
import { useViewer } from "../settings/SettingsMenu";
import { SubPage } from "../settings/SubPage";
import { GithubConnect } from "./AppMaking";
import { useGit } from "./hooks";
import { HostMark } from "./Marks";
import { addressOf, allowEntryOf, ASK_ADMIN, deliveryWords, hookAddress, hookOf, NOT_ALLOWED, NOT_CONFIGURED, PROVIDER_NAME, providerName, refusalWords, tokenHint, tokenOf } from "./model";
import type { Connection, Provider } from "./types";

export function useConnections(): ReturnType<typeof useGit>["connections"] {
  const { store } = useApp();
  const { connections, epoch } = useGit();
  useEffect(() => void store.git.loadConnections(), [store, epoch]);
  return connections;
}

const HOSTS = Object.keys(PROVIDER_NAME) as Provider[];
const pageOf = (id: string): string => href.setting("code", `c-${id}`);

export function ConnectHosts(): ReactNode {
  return (
    <SubPage title="Connect an account" back={href.setting("code")} name="Code">
      <List label="Git servers">
        {HOSTS.map((host) => (
          <ListRow key={host} lead={<HostMark provider={host} />} title={PROVIDER_NAME[host]} href={href.setting("code", "account", host)}>
            <Chevron />
          </ListRow>
        ))}
      </List>
    </SubPage>
  );
}

export function ConnectHost({ host }: { host: string }): ReactNode {
  const { store } = useApp();
  const { installations, epoch } = useGit();
  const { admin } = useViewer();
  const held = useConnections();
  useEffect(() => void store.git.loadInstallations(), [store, epoch]);
  const provider = (host === "github-token" ? "github" : host) as Provider;
  const known = HOSTS.includes(provider);
  useEffect(() => {
    if (!known) redirect(href.setting("code", "account"));
  }, [known]);
  if (!known) return null;
  const app = host === "github" && installations !== null && installations !== "failed" && installations.configured;
  const waiting = held === null || (host === "github" && installations === null);
  return (
    <SubPage title={`Connect ${PROVIDER_NAME[provider]}`} back={href.setting("code", "account", host === "github-token" ? "github" : undefined)} name={host === "github-token" ? "GitHub" : "Accounts"}>
      {waiting ? (
        <Skeleton rows={3} />
      ) : held === "failed" ? (
        <Empty page act={{ icon: RotateCw, label: "Try again", onPress: () => void store.git.loadConnections(), fill: true }}>The accounts did not load</Empty>
      ) : app ? (
        <GithubConnect />
      ) : !held.configured ? (
        <Empty page>{NOT_CONFIGURED}</Empty>
      ) : (
        <Stack gap="s">
          {host === "github" && admin && (
            <FormGroup>
              <FormRow kind="act" label="Set up GitHub for this server" onPress={() => go(href.setting("server-settings", "github"))} />
            </FormGroup>
          )}
          <TokenForm provider={provider} old={null} />
        </Stack>
      )}
    </SubPage>
  );
}

export function NewTokenPage({ id }: { id: string }): ReactNode {
  const held = useConnections();
  const one = held !== null && held !== "failed" ? held.connections.find((c) => c.id === id) : undefined;
  return (
    <SubPage title="New token" back={pageOf(id)} name={one?.account ?? "Account"}>
      {held === null ? <Skeleton rows={2} /> : one === undefined ? <Empty page act={{ icon: ArrowLeft, label: "Go to Code", onPress: () => go(href.setting("code")), fill: true }}>There is no such account</Empty> : <TokenForm provider={one.provider as Provider} old={one} />}
    </SubPage>
  );
}

function TokenForm({ provider, old }: { provider: Provider; old: Connection | null }): ReactNode {
  const { store, state } = useApp();
  const { admin } = useViewer();
  const [address, setAddress] = useState(old?.instanceUrl ?? "");
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<{ at: "address" | "token"; words: string; refused?: true } | null>(null);
  const [busy, setBusy] = useState(false);
  const server = provider !== "github";
  const failed = (cause: unknown): void => {
    setBusy(false);
    if (ApiError.isApiError(cause) && cause.status === 401) return store.signedOut();
    const code = ApiError.isApiError(cause) ? cause.code : "";
    if (code === "address_not_allowed" && server && old === null) return setError({ at: "address", words: admin ? NOT_ALLOWED : `${NOT_ALLOWED} ${ASK_ADMIN}`, refused: true });
    setError({ at: code === "untrusted_certificate" && server && old === null ? "address" : "token", words: refusalWords(cause, provider) });
  };
  const save = async (): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined || busy) return;
    const at = server ? addressOf(address) : null;
    if (at !== null && "error" in at) return setError({ at: "address", words: at.error });
    const read = tokenOf(typed);
    if ("error" in read) return setError({ at: "token", words: read.error });
    setBusy(true);
    setError(null);
    try {
      const answer = await store.client.git.connect(w, { provider, ...(at !== null && { instanceUrl: at.url }), token: read.token });
      await store.git.loadConnections();
      toast("ok", `${answer.connection.account} is connected`);
      go(old === null ? href.setting("code", "repo", answer.connection.id) : pageOf(answer.connection.id));
    } catch (cause) {
      failed(cause);
    }
  };
  const allow = async (): Promise<void> => {
    const entry = allowEntryOf(address.trim());
    if (entry === null || busy) return;
    setBusy(true);
    try {
      await store.client.git.addAllow(entry);
    } catch (cause) {
      if (!ApiError.isApiError(cause) || cause.code !== "entry_exists") return failed(cause);
    }
    setBusy(false);
    await save();
  };
  return (
    <Form onSubmit={() => void save()}>
      <Stack gap="s">
        {server && old === null && (
          <FormGroup>
            <FormRow label="Server address" {...(error?.at === "address" && { error: error.words })} field={<Input bare verbatim autoFocus label="Server address" placeholder="https://git.example.com" type="url" value={address} onChange={(next) => (setError(null), setAddress(next))} />} />
            {error?.refused === true && admin && <FormRow kind="act" label="Allow it" onPress={() => void allow()} />}
          </FormGroup>
        )}
        <FormGroup note={tokenHint(provider)}>
          <FormRow label="Access token" {...(error?.at === "token" && { error: error.words })} field={<Input bare verbatim autoFocus={!server || old !== null} label="Access token" placeholder="Paste the token…" type="password" autoComplete="off" value={typed} onChange={(next) => (setError(null), setTyped(next))} />} />
        </FormGroup>
        <Foot>
          <Button wide kind="finish" type="submit" busy={busy} disabled={typed.trim() === "" || (server && address.trim() === "")}>{old === null ? "Connect" : "Save"}</Button>
        </Foot>
      </Stack>
    </Form>
  );
}

function Copied({ name, value }: { name: string; value: string }): ReactNode {
  return (
    <FormRow label={name} long>
      <Text mono wrap>{value}</Text>
      <CopyButton value={value} label={name.toLowerCase()} />
    </FormRow>
  );
}

export function WebhookPage({ id }: { id: string }): ReactNode {
  const { store, state } = useApp();
  const held = useConnections();
  const [secret, setSecret] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const one = held !== null && held !== "failed" ? held.connections.find((c) => c.id === id) : undefined;
  if (one === undefined) {
    return (
      <SubPage title="Webhook" back={pageOf(id)} name="Account">
        {held === null ? <Skeleton rows={3} /> : <Empty page act={{ icon: ArrowLeft, label: "Go to Code", onPress: () => go(href.setting("code")), fill: true }}>There is no such account</Empty>}
      </SubPage>
    );
  }
  const hook = hookOf(one.provider);
  const make = async (): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined) return;
    try {
      setSecret((await store.client.git.rotateWebhook(w, id)).webhookSecret);
      await store.git.loadConnections();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else toast("error", refusalWords(cause, one.provider));
    }
  };
  const made = secret !== null || one.lastDeliveryAt !== null;
  return (
    <SubPage title="Webhook" back={pageOf(id)} name={one.account}>
      <Stack gap="l">
        {secret !== null && (
          <FormGroup title="Copy the secret now" note="It is not shown again.">
            <Copied name={hook.secretName} value={secret} />
          </FormGroup>
        )}
        {made ? (
          <SettingsGroup title={`In ${providerName(one.provider)}`} note={hook.where}>
            <FormGroup>
              <Copied name="Address" value={hookAddress(window.location.origin, one.webhookPath)} />
              <Copied name="Events" value={hook.events.join(", ")} />
              <FormRow label="Last delivery" value={deliveryWords(one, (at) => (ago(at) === "now" ? "Just now" : ago(at)))} />
              <FormRow kind="act" label="New secret" onPress={() => setAsking(true)} />
            </FormGroup>
          </SettingsGroup>
        ) : (
          <FormGroup note="Without it the server is read every few minutes.">
            <FormRow kind="act" label="Make a webhook secret" onPress={() => void make()} />
          </FormGroup>
        )}
      </Stack>
      {asking && (
        <Confirm title="Make a new webhook secret?" confirm="Make new" onClose={() => setAsking(false)} onConfirm={() => (setAsking(false), void make())}>
          <Text as="p" wrap>The old one stops working at once.</Text>
        </Confirm>
      )}
    </SubPage>
  );
}
