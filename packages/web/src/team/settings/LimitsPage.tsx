import { type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { FormGroup, FormRow, Input, Switch } from "@reemoat/ui";
import { QuietSection } from "../automation/QuietSection";
import { useApp } from "../context";
import { rightsOf } from "../roles";
import type { Workspace } from "../types";
import { LimitsSection } from "../usage/LimitsSection";
import { Read, SaveMark, SettingsBody, SettingsGroup, useAutosave, useSaveMark, ViewOnly } from "./kit";

export function LimitsPage({ workspace }: { workspace: Workspace }): ReactNode {
  const { store } = useApp();
  const rights = rightsOf(workspace.role);
  const [mark, setStatus] = useSaveMark();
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
    <SettingsBody title="Agents & limits" note="How far agents go by themselves, and what they may cost." actions={<SaveMark {...mark} />}>
      {!rights.settings && <ViewOnly />}
      {(workspace.chainLimit !== undefined || workspace.childDone !== undefined) && (
        <SettingsGroup title="Agents">
          <FormGroup note={[workspace.chainLimit !== undefined ? "How many runs agents may start from one another before a person has to step in, 1 to 100." : "", workspace.childDone !== undefined ? "Start the parent's agent when its subtasks, or a whole stage of them, are done." : ""].filter((one) => one !== "").join(" ")}>
            {workspace.chainLimit !== undefined && (
              <FormRow label="Chain limit">
                {rights.settings ? <span className="w-24 [&_input]:text-right"><Input bare label="Chain limit" value={chain.value} onChange={chain.change} onBlur={chain.flush} /></span> : <Read>{String(workspace.chainLimit)}</Read>}
              </FormRow>
            )}
            {workspace.childDone !== undefined && (
              <FormRow label="Finished subtasks">
                <Switch
                  label="Finished subtasks"
                  on={workspace.childDone}
                  disabled={!rights.settings}
                  onChange={(childDone) => void store.act((w) => store.client.patchWorkspace(w, { childDone })).then((done) => (done ? store.rereadWorkspaces() : undefined))}
                />
              </FormRow>
            )}
          </FormGroup>
        </SettingsGroup>
      )}
      <QuietSection workspace={workspace} />
      <LimitsSection />
    </SettingsBody>
  );
}
