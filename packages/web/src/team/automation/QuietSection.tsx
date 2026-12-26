import { useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { useApp } from "../context";
import { Button } from "../../ui/bits";
import { Panel } from "../settings/kit";
import { rightsOf } from "../roles";
import type { Workspace } from "../types";
import { QuietFields } from "./Fields";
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

  return (
    <Panel title="Quiet hours" note="No schedule fires in these hours; one firing follows when they end. An autopilot may have its own.">
      {rightsOf(workspace.role).settings ? (
        <>
          <QuietFields value={shown} onChange={setDraft} inherit={null} />
          {problem !== null && <p role="alert" className="mt-1 text-xs text-danger">{problem}</p>}
          {error !== null && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
          {changed && (
            <div className="mt-2 flex gap-2">
              <Button size="sm" tone="primary" disabled={problem !== null} onClick={() => void save()}>Save</Button>
              <Button size="sm" tone="ghost" onClick={() => { setDraft(null); setError(null); }}>Cancel</Button>
            </div>
          )}
        </>
      ) : (
        <p className="text-sm">{quietWords(workspace.quiet)}</p>
      )}
    </Panel>
  );
}
