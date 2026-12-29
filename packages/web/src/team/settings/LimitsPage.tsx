import { type ReactNode } from "react";
import { Figure, FormGroup, FormRow, Input, Switch } from "@reemoat/ui";
import { QuietSection } from "../automation/QuietSection";
import type { WorkspacePatch } from "../api";
import { useApp } from "../context";
import { rightsOf } from "../roles";
import type { Workspace } from "../types";
import { LimitsSection } from "../usage/LimitsSection";
import { Read, SaveMark, SettingsBody, SettingsGroup, useAct, useField, useSaveMark, useServer, ViewOnly } from "./kit";

export function LimitsPage({ workspace }: { workspace: Workspace }): ReactNode {
  const { store } = useApp();
  const rights = rightsOf(workspace.role);
  const [mark, setStatus] = useSaveMark();
  const server = useServer();
  const patch = (change: WorkspacePatch): Promise<string | null> =>
    server(async () => {
      await store.client.patchWorkspace(workspace.id, change);
      await store.rereadWorkspaces();
    });
  const chain = useField(
    String(workspace.chainLimit ?? 10),
    async (typed) => {
      const chainLimit = Number(typed);
      if (!(Number.isInteger(chainLimit) && chainLimit >= 1 && chainLimit <= 100)) return "A whole number from 1 to 100.";
      return patch({ chainLimit });
    },
    setStatus,
  );
  const [childFault, child] = useAct(setStatus);
  return (
    <SettingsBody title="Agents & limits" actions={<SaveMark {...mark} />}>
      {!rights.settings && <ViewOnly />}
      {(workspace.chainLimit !== undefined || workspace.childDone !== undefined) && (
        <SettingsGroup title="Agents">
          <FormGroup>
            {workspace.chainLimit !== undefined && (
              <FormRow label="Runs in a row without a person" {...(chain.error !== null && { error: chain.error })}>
                {rights.settings ? <Figure><Input bare label="Runs in a row without a person" value={chain.value} onChange={chain.change} onBlur={chain.leave} /></Figure> : <Read>{String(workspace.chainLimit)}</Read>}
              </FormRow>
            )}
            {workspace.childDone !== undefined && (
              <FormRow label="Start the parent's agent when subtasks are done" {...(childFault !== null && { error: childFault })}>
                <Switch label="Start the parent's agent when subtasks are done" on={workspace.childDone} disabled={!rights.settings} onChange={(childDone) => void child(() => patch({ childDone }))} />
              </FormRow>
            )}
          </FormGroup>
        </SettingsGroup>
      )}
      <QuietSection workspace={workspace} report={setStatus} />
      <LimitsSection report={setStatus} />
    </SettingsBody>
  );
}
