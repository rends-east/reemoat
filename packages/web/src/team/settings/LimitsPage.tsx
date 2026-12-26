import { useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { FIELD } from "../../ui/bits";
import { QuietSection } from "../automation/QuietSection";
import { useApp } from "../context";
import { rightsOf } from "../roles";
import type { Workspace } from "../types";
import { LimitsSection } from "../usage/LimitsSection";
import { Read, SaveMark, SettingRow, SettingsBody, SettingsCard, SettingsGroup, SettingSwitch, useAutosave, ViewOnly, type SaveState } from "./kit";

export function LimitsPage({ workspace }: { workspace: Workspace }): ReactNode {
  const { store } = useApp();
  const rights = rightsOf(workspace.role);
  const [status, setStatus] = useState<SaveState>("idle");
  const chain = useAutosave(
    String(workspace.chainLimit ?? 10),
    async (typed) => {
      const chainLimit = Number(typed);
      if (!(Number.isInteger(chainLimit) && chainLimit >= 1 && chainLimit <= 100)) return "The chain limit is a whole number from 1 to 100.";
      try {
        await store.client.patchWorkspace(workspace.id, { chainLimit });
        await store.rereadWorkspaces();
        return null;
      } catch (cause) {
        if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
        return errorText(cause);
      }
    },
    setStatus,
  );
  return (
    <SettingsBody title="Agents & limits" note="How far agents go by themselves, and what they may cost." actions={<SaveMark state={status} />}>
      {!rights.settings && <ViewOnly />}
      {(workspace.chainLimit !== undefined || workspace.childDone !== undefined) && (
        <SettingsGroup title="Agents">
          <SettingsCard>
            {workspace.chainLimit !== undefined && (
              <SettingRow label="Chain limit" note="How many runs agents may start from one another before a person has to step in: 1 to 100." htmlFor="setting-chain">
                {rights.settings ? (
                  <input id="setting-chain" type="number" min={1} max={100} value={chain.value} onChange={(event) => chain.change(event.target.value)} onBlur={chain.flush} className={`w-24 ${FIELD}`} />
                ) : (
                  <Read>{String(workspace.chainLimit)}</Read>
                )}
              </SettingRow>
            )}
            {workspace.childDone !== undefined && (
              <SettingSwitch
                label="Finished subtasks"
                note="Start the parent's agent when its subtasks, or a whole stage of them, are done."
                on={workspace.childDone}
                disabled={!rights.settings}
                onChange={(childDone) => void store.act((w) => store.client.patchWorkspace(w, { childDone })).then((done) => (done ? store.rereadWorkspaces() : undefined))}
              />
            )}
          </SettingsCard>
        </SettingsGroup>
      )}
      <QuietSection workspace={workspace} />
      <LimitsSection />
    </SettingsBody>
  );
}
