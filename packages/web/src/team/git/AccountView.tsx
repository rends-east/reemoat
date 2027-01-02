import { ArrowLeft, RotateCw } from "lucide-react";
import { Confirm, DangerRow, Empty, FormGroup, FormRow, List, Skeleton, Stack, Text } from "@reemoat/ui";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { ago } from "../parts";
import { go, href } from "../route";
import { SubPage } from "../settings/SubPage";
import { useConnections } from "./Connections";
import { useAgents, useBack, useGit } from "./hooks";
import { AwayRow, Outside } from "./Marks";
import { hostOf, lacking, permissionWords, problemWords, refusalWords, WAITS_APPROVAL } from "./model";

export function AccountView({ kind, id }: { kind: "installation" | "connection"; id: string }): ReactNode {
  const { store, state } = useApp();
  const { installations, epoch } = useGit();
  const connections = useConnections();
  const [asking, setAsking] = useState(false);
  useEffect(() => void store.git.loadInstallations(), [store, epoch]);
  useBack(() => void store.git.loadInstallations());
  const agents = useAgents();
  const code = href.setting("code");

  const app = kind === "installation" && installations !== null && installations !== "failed" ? installations.installations.find((one) => one.id === id) : undefined;
  const token = kind === "connection" && connections !== null && connections !== "failed" ? connections.connections.find((one) => one.id === id) : undefined;
  const account = app?.account ?? token?.account;
  if (account === undefined) {
    const held = kind === "installation" ? installations : connections;
    return (
      <SubPage title="Account" back={code} name="Code">
        {held === null ? <Skeleton rows={4} /> : held === "failed" ? <Empty page act={{ icon: RotateCw, label: "Try again", fill: true, onPress: () => void (kind === "installation" ? store.git.loadInstallations() : store.git.loadConnections()) }}>The accounts did not load</Empty> : <Empty page act={{ icon: ArrowLeft, label: "Go to Code", fill: true, onPress: () => go(href.setting("code")) }}>There is no such account</Empty>}
      </SubPage>
    );
  }

  const provider = token?.provider ?? "github";
  const url = token === undefined || provider === "github" ? `${token?.instanceUrl ?? "https://github.com"}/${encodeURIComponent(account)}` : token.instanceUrl;
  const by = state.members.find((one) => one.userId === app?.connectedBy)?.name;
  const covered = app?.repositories ?? token?.repositories;
  const read = app === undefined ? (token?.lastPolledAt ?? null) : app.lastPolledAt;
  const when = read === undefined || read === null ? null : ago(read);
  const { waits, reading } = lacking(app?.missingPermissions ?? [], agents);
  const approve = app?.permissionsUrl !== undefined && <Outside url={app.permissionsUrl}>Approve on GitHub ↗</Outside>;
  const problem = app === undefined ? (token?.problem ?? null) : (app.problem ?? null);
  const retoken = token !== undefined && (problem === "unauthorized" || problem === "secret_unreadable");
  const newToken = <FormRow kind="act" label="New token" onPress={() => go(href.setting("code", `c-${id}`, "token"))} />;
  const add = <FormRow kind="act" label="Add repositories" onPress={() => go(href.setting("code", "repo", id))} />;

  const drop = async (): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined) return;
    try {
      if (app === undefined) await store.client.git.disconnect(w, id);
      else await store.client.git.removeInstallation(w, id);
      await Promise.all([store.git.loadInstallations(), store.git.loadConnections()]);
      go(code);
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else toast("error", refusalWords(cause, provider));
    }
  };

  return (
    <SubPage title={account} back={code} name="Code">
      <Stack gap="l">
        <FormGroup>
          <FormRow label="Host" long>
            <Text wrap><Outside url={url}>{hostOf(url)}</Outside></Text>
          </FormRow>
          {by !== undefined && <FormRow label="Connected by" value={by} />}
          {covered !== undefined && <FormRow label="Repositories" value={String(covered)} />}
          {(token !== undefined || read !== undefined) && <FormRow label="Last read" value={when === null ? "Not yet" : when === "now" ? "Just now" : when} />}
          {waits && (
            <FormRow label={<Text tone="danger" wrap>{WAITS_APPROVAL}</Text>} long marker={false}>
              {approve}
            </FormRow>
          )}
          {reading.length > 0 && (
            <FormRow label={<Text tone="danger" wrap>Missing permissions: {permissionWords(reading)}</Text>} long>
              {!waits && approve}
            </FormRow>
          )}
          {problem !== null && <FormRow label={<Text tone="danger" wrap>{problemWords(problem, provider)}</Text>} />}
          {retoken && newToken}
        </FormGroup>
        {app !== undefined ? (
          <List label="Actions">
            {add}
            {app.settingsUrl !== undefined && <AwayRow url={app.settingsUrl}>Choose what it sees on GitHub</AwayRow>}
          </List>
        ) : (
          <FormGroup>
            {add}
            {!retoken && newToken}
            <FormRow label="Webhook" value={token?.lastDeliveryAt === null ? "Off" : "On"} onPress={() => go(href.setting("code", `c-${id}`, "webhook"))} />
          </FormGroup>
        )}
        <DangerRow onPress={() => setAsking(true)}>Disconnect</DangerRow>
      </Stack>
      {asking && (
        <Confirm title="Disconnect?" confirm="Disconnect" danger onClose={() => setAsking(false)} onConfirm={() => (setAsking(false), void drop())}>
          <Text as="p" wrap>
            {app !== undefined
              ? "Its pull requests stay and stop updating. It stays installed on GitHub."
              : provider === "github"
                ? "The token and secret are erased; pull requests and their links stay."
                : `The token and secret are erased, and its ${provider === "gitlab" ? "merge requests" : "pull requests"} leave every task.`}
          </Text>
        </Confirm>
      )}
    </SubPage>
  );
}
