import { useState, type ReactNode } from "react";
import { FormGroup, FormRow, QuietPick, Text } from "@reemoat/ui";
import { useApp } from "../context";
import type { Workspace } from "../types";
import { useAgents, useGit } from "./hooks";
import { Outside } from "./Marks";
import { appNeeds } from "./model";
import { saveCode } from "./save";
import type { AgentsAs } from "./types";

/** The red row of an App that does not ask to write; the link is an admin's of this server, who alone is told the address. */
export function ReadsOnly({ lacks, url }: { lacks: readonly string[]; url: string | undefined }): ReactNode {
  return (
    <FormRow
      long
      marker={false}
      label={
        <>
          <Text tone="danger" wrap as="p">{appNeeds(lacks)}</Text>
          {url === undefined && <Text role="small" tone="muted" wrap as="p">An admin of this server allows more.</Text>}
        </>
      }
    >
      {url !== undefined && <Outside url={url}>Change it on GitHub ↗</Outside>}
    </FormRow>
  );
}

/** Under whose name agents work in GitHub, once an account is connected through the App. */
export function AgentsOnGithub({ workspace, staff }: { workspace: Workspace; staff: boolean }): ReactNode {
  const { store } = useApp();
  const { installations } = useGit();
  const agents = useAgents();
  const [error, setError] = useState<string | null>(null);
  if (agents === undefined || installations === null || installations === "failed" || installations.installations.length === 0) return null;
  const name = agents.bot.replace(/\[bot\]$/, "");
  const items: { value: AgentsAs; label: string }[] = [
    { value: "app", label: name },
    { value: "machine", label: "Their machine's git" },
  ];
  const words = items.find((one) => one.value === agents.as)?.label ?? name;
  const choose = async (agentsAs: AgentsAs): Promise<void> => {
    const github = workspace.github ?? { enabled: true, autoLink: true, sidebar: true };
    const failed = await saveCode(store, workspace.id, { github: { ...github, agentsAs } });
    setError(failed);
    if (failed === null) await store.git.loadInstallations();
  };
  return (
    <FormGroup title="Agents on GitHub">
      {staff ? (
        <FormRow label="Work as" {...(error !== null && { error })}>
          <QuietPick label="Work as" items={items} value={agents.as} onChange={(next) => void choose(next)} align="right" look="words" trigger={<span>{words}</span>} />
        </FormRow>
      ) : (
        <FormRow label="Work as" value={words} />
      )}
      {agents.as === "app" && agents.appLacks.length > 0 && <ReadsOnly lacks={agents.appLacks} url={agents.permissionsUrl} />}
    </FormGroup>
  );
}
