import { Eye, EyeOff, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, FIELD, Icon, IconButton } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { useApp } from "../context";
import type { AgentDetail } from "../types";
import { envBody, envProblem, envRows, leftEnv, mayOf, mergeEnv, type EnvRow } from "./model";

/** What "Show" answered lives in this state alone, and goes with the tab, the page and the window. */
interface Shown {
  rows: EnvRow[];
  removed: string[];
  revision: number;
}

export function EnvTab({ agent, active = true }: { agent: AgentDetail; active?: boolean }): ReactNode {
  const { store, state } = useApp();
  const [shown, setShown] = useState<Shown | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const w = state.workspace?.id ?? "";
  const live = useRef(true);
  const count = agent.envKeys ?? 0;

  useEffect(() => {
    live.current = true;
    const left = (): void => setShown((held) => (held === null ? null : { ...held, rows: leftEnv(held.rows) }));
    const hidden = (): void => void (document.visibilityState === "hidden" && left());
    const gone = (): void => setShown(null);
    window.addEventListener("blur", left);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", gone);
    return () => {
      live.current = false;
      window.removeEventListener("blur", left);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", gone);
    };
  }, []);

  useEffect(() => {
    if (!active) setShown((held) => (held === null ? null : { ...held, rows: leftEnv(held.rows) }));
  }, [active]);

  const failed = (cause: unknown): void => {
    if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
    else setSaid(errorText(cause));
  };

  const show = async (): Promise<void> => {
    setBusy(true);
    setSaid(null);
    try {
      const { env, revision } = await store.client.agent.env(w, agent.id);
      // Left before the answer came: nothing is put into a page that is gone.
      if (live.current && document.visibilityState === "visible") setShown({ rows: envRows(env), removed: [], revision });
    } catch (cause) {
      failed(cause);
    }
    setBusy(false);
  };

  const save = async (held: Shown): Promise<void> => {
    setBusy(true);
    setSaid(null);
    try {
      await store.client.agent.putEnv(w, agent.id, envBody(held.rows), held.revision);
      setShown(null);
      setSaid("Saved. The next run gets these.");
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.code === "revision_conflict") {
        try {
          const { env, revision } = await store.client.agent.env(w, agent.id);
          if (live.current) setShown({ rows: mergeEnv(env, held.rows, held.removed), removed: held.removed, revision });
          setSaid("Somebody else changed the environment. Theirs is read, with your changes on top: check it and save again.");
        } catch (again) {
          failed(again);
        }
      } else failed(cause);
    }
    setBusy(false);
  };

  if (!mayOf(agent).secrets) {
    return <p className="text-sm text-muted">{count === 0 ? "No variables are set." : `${count} ${count === 1 ? "variable is" : "variables are"} set.`} Only the owner sees or changes them.</p>;
  }
  if (shown === null) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-sm text-muted">{count === 0 ? "No variables are set." : `${count} ${count === 1 ? "variable is" : "variables are"} set. The values are hidden.`}</p>
        <Button size="sm" disabled={busy} onClick={() => void show()}>
          <Icon as={Eye} size={13} />
          Show
        </Button>
        {said !== null && <p role="status" className="text-xs text-muted">{said}</p>}
      </div>
    );
  }

  const problem = envProblem(shown.rows);
  const set = (at: number, patch: Partial<EnvRow>): void => setShown({ ...shown, rows: shown.rows.map((one, i) => (i === at ? { ...one, ...patch } : one)) });
  return (
    <form
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        if (problem === null && !busy) void save(shown);
      }}
      className="flex flex-col gap-2"
    >
      <p className="text-xs text-muted">**** keeps the value as it is.</p>
      {shown.rows.map((row, at) => (
        <div key={at} className="flex min-w-0 flex-wrap items-center gap-2">
          <input {...VERBATIM_FIELD} aria-label={`Name of variable ${at + 1}`} readOnly={row.kept} value={row.key} placeholder="NAME" onChange={(event) => set(at, { key: event.target.value })} className={`${FIELD} min-w-0 flex-1 basis-32 font-mono read-only:bg-raised`} />
          <input {...VERBATIM_FIELD} autoComplete="off" aria-label={row.key === "" ? `Value of variable ${at + 1}` : `Value of ${row.key}`} value={row.value} placeholder="Value" onChange={(event) => set(at, { value: event.target.value, typed: true })} className={`${FIELD} min-w-0 flex-[2] basis-40 font-mono`} />
          <IconButton
            icon={X}
            label={`Remove ${row.key || `variable ${at + 1}`}`}
            size="sm"
            onClick={() => setShown({ ...shown, rows: shown.rows.filter((_, i) => i !== at), removed: row.kept ? [...shown.removed, row.key] : shown.removed })}
          />
        </div>
      ))}
      <span>
        <Button size="sm" onClick={() => setShown({ ...shown, rows: [...shown.rows, { key: "", value: "", kept: false, typed: true }] })}>
          <Icon as={Plus} size={13} />
          Add a variable
        </Button>
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" type="submit" tone="primary" disabled={problem !== null || busy}>Save</Button>
        <Button size="sm" tone="ghost" onClick={() => setShown(null)}>
          <Icon as={EyeOff} size={13} />
          Hide and discard
        </Button>
        {problem !== null && <span className="text-xs text-danger">{problem}</span>}
      </div>
      {said !== null && <p role="status" className="text-xs text-muted">{said}</p>}
    </form>
  );
}
