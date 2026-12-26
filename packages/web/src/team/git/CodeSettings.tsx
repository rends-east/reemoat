import type { ReactNode } from "react";
import { SettingsBody, SettingsGroup, ViewOnly } from "../settings/kit";
import { rightsOf } from "../roles";
import type { Workspace } from "../types";
import { Connections } from "./Connections";
import { GithubSwitches } from "./GithubSwitches";
import { RepoList } from "./RepoList";

/** Settings "Code": members read it, a guest has nothing of it. */
export function CodePage({ workspace }: { workspace: Workspace }): ReactNode {
  const rights = rightsOf(workspace.role);
  if (!rights.write) return null;
  return (
    <SettingsBody title="Code">
      {!rights.settings && <ViewOnly />}
      <SettingsGroup title="Code hosting">
        <Connections />
      </SettingsGroup>
      <SettingsGroup title="Repositories" note="Agents are told of these unless a project names its own. Nothing is cloned.">
        <RepoList workspace={workspace} writes={rights.settings} />
      </SettingsGroup>
      <SettingsGroup title="Pull requests">
        <GithubSwitches workspace={workspace} writes={rights.settings} />
      </SettingsGroup>
    </SettingsBody>
  );
}
