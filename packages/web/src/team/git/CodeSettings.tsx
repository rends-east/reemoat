import { useEffect, type ReactNode } from "react";
import { useApp } from "../context";
import { rightsOf } from "../roles";
import { href, redirect } from "../route";
import { SettingsBody, SettingsGroup, ViewOnly } from "../settings/kit";
import type { Workspace } from "../types";
import { AccountView } from "./AccountView";
import { AddRepos } from "./AddRepos";
import { ConnectHost, ConnectHosts, NewTokenPage, WebhookPage } from "./Connections";
import { AgentsOnGithub } from "./GithubAgents";
import { GithubSwitches } from "./GithubSwitches";
import { useAgents, useBack, useGit } from "./hooks";
import { Accounts } from "./Installations";
import { RepoList, RepoPage } from "./RepoList";

/** Settings "Code": members read it, a guest has nothing of it. `tab` names a page under it, which is staff's alone. */
export function CodePage({ workspace, tab = null, sub }: { workspace: Workspace; tab?: string | null; sub?: string | undefined }): ReactNode {
  const rights = rightsOf(workspace.role);
  const away = tab !== null && (!rights.settings || tab === "token");
  useEffect(() => {
    if (away) redirect(href.setting("code", rights.settings ? "account" : undefined));
  }, [away, rights.settings]);
  if (!rights.write || away) return null;
  if (tab === null) return <Code workspace={workspace} staff={rights.settings} />;
  if (tab === "account") return sub === undefined ? <ConnectHosts /> : <ConnectHost host={sub} />;
  if (tab === "repo") return <AddRepos workspace={workspace} account={sub ?? null} />;
  const repo = /^repo-(\d+)$/.exec(tab);
  if (repo !== null) return <RepoPage workspace={workspace} at={Number(repo[1])} />;
  const id = tab.slice(2);
  if (tab.startsWith("a-")) return <AccountView key={id} kind="installation" id={id} />;
  if (sub === "token") return <NewTokenPage id={id} />;
  if (sub === "webhook") return <WebhookPage id={id} />;
  return <AccountView key={id} kind="connection" id={id} />;
}

function Code({ workspace, staff }: { workspace: Workspace; staff: boolean }): ReactNode {
  const { store } = useApp();
  const { installations, connections, epoch } = useGit();
  useEffect(() => {
    void store.git.loadInstallations();
    void store.git.loadConnections();
  }, [store, epoch]);
  useBack(() => void store.git.loadInstallations());
  // Unknown until read, so the note does not stand for a moment over a workspace whose agents work as the App.
  const app = useAgents() !== undefined && installations !== null && installations !== "failed" && installations.installations.length > 0;
  const accounts =
    (installations !== null && installations !== "failed" && installations.configured && installations.installations.length > 0) ||
    (connections !== null && connections !== "failed" && connections.connections.length > 0);
  return (
    <SettingsBody title="Code">
      {!staff && <ViewOnly />}
      <SettingsGroup title="Repositories" {...(installations !== null && !app && { note: "Agents work in these with their own machine's git." })}>
        <RepoList workspace={workspace} staff={staff} />
      </SettingsGroup>
      <Accounts staff={staff} />
      <AgentsOnGithub workspace={workspace} staff={staff} />
      {accounts && (
        <SettingsGroup title="Pull requests">
          <GithubSwitches workspace={workspace} writes={staff} />
        </SettingsGroup>
      )}
    </SettingsBody>
  );
}
