import { Button as KitButton, Foot, FootActs, FormGroup, FormRow, QuietPick, Switch, TimeField } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { useApp } from "../context";
import { SettingsGroup } from "../settings/kit";
import { rightsOf } from "../roles";
import type { Workspace } from "../types";
import { ZONES } from "./Fields";
import { quietBody, quietDraft, quietProblem, type QuietDraft } from "./form";
import { quietWords } from "./words";

export function QuietSection({ workspace }: { workspace: Workspace }): ReactNode {
  const { store } = useApp();
  const [draft, setDraft] = useState<QuietDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saved = quietDraft(workspace.quiet);
  const shown = draft ?? saved;
  const problem = quietProblem(shown);
  const changed = draft !== null && JSON.stringify(quietBody(draft)) !== JSON.stringify(quietBody(saved));

  const save = async (): Promise<void> => {
    setError(null);
    const body = JSON.stringify(quietBody(shown));
    try {
      await store.client.patchWorkspace(workspace.id, { quiet: quietBody(shown) });
      await store.rereadWorkspaces();
      setDraft((now) => (now !== null && JSON.stringify(quietBody(now)) !== body ? now : null));
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(errorText(cause));
    }
  };

  const own = shown.use === "own";
  const set = (patch: Partial<QuietDraft>): void => setDraft({ ...shown, ...patch });
  return (
    <SettingsGroup title="Quiet hours" note="No schedule fires in these hours; one firing follows when they end. An autopilot may have its own.">
      {rightsOf(workspace.role).settings ? (
        <>
          <FormGroup>
            <FormRow label="Pause schedules"><Switch label="Pause schedules" on={own} onChange={(on) => set({ use: on ? "own" : "workspace" })} /></FormRow>
            {own && <FormRow label="From"><TimeField label="From" value={shown.start} onChange={(start) => set({ start })} /></FormRow>}
            {own && <FormRow label="To"><TimeField label="To" value={shown.end} onChange={(end) => set({ end })} /></FormRow>}
            {own && (
              <FormRow label="Time zone">
                <QuietPick label="Time zone" search value={shown.timezone} items={ZONES.map((one) => ({ value: one, label: one }))} onChange={(timezone) => set({ timezone })} trigger={<span>{shown.timezone}</span>} align="right" look="words" />
              </FormRow>
            )}
          </FormGroup>
          {problem !== null && <p role="alert" className="mt-1 text-xs text-danger">{problem}</p>}
          {error !== null && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
          {changed && (
            <>
              <Foot>
                <KitButton wide kind="finish" disabled={problem !== null} onClick={() => void save()}>Save</KitButton>
              </Foot>
              <FootActs cancel={{ label: "Cancel", onPress: () => { setDraft(null); setError(null); } }} />
            </>
          )}
        </>
      ) : (
        <p className="text-sm">{quietWords(workspace.quiet)}</p>
      )}
    </SettingsGroup>
  );
}
