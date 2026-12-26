import type { ReactNode } from "react";
import { Section } from "../people/TeamPage";
import { rightsOf } from "../roles";
import type { Workspace } from "../types";
import { Connections } from "./Connections";
import { GithubSwitches } from "./GithubSwitches";
import { RepoList } from "./RepoList";

/** Settings "Code": members read it, a guest has nothing of it. */
export function CodeSettings({ workspace }: { workspace: Workspace }): ReactNode {
  const rights = rightsOf(workspace.role);
  if (!rights.write) return null;
  return (
    <Section title="Code">
      {!rights.settings && <p className="mb-3 text-xs text-muted">Only an owner or an admin changes these.</p>}
      <RepoList workspace={workspace} writes={rights.settings} />
      <Connections />
      <GithubSwitches workspace={workspace} writes={rights.settings} />
    </Section>
  );
}
