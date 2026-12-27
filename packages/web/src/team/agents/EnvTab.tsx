import { Button as KitButton, Foot, FootActs, Form, FormGroup, FormRow, Grow, Inline, Input, Stack, Text } from "@reemoat/ui";
import { X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { IconButton } from "../../ui/bits";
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
    return (
      <FormGroup note="Only the owner sees or changes them.">
        <FormRow label={count === 0 ? "No variables are set." : `${count} ${count === 1 ? "variable is" : "variables are"} set.`} />
      </FormGroup>
    );
  }
  if (shown === null) {
    return (
      <Stack gap="s">
        <FormGroup {...(count > 0 && { note: "The values are hidden." })}>
          <FormRow label={count === 0 ? "No variables are set." : `${count} ${count === 1 ? "variable" : "variables"}`} />
          <FormRow kind="act" label="Show" onPress={busy ? undefined : () => void show()} />
        </FormGroup>
        {said !== null && <Text role="small" tone="muted" as="p">{said}</Text>}
      </Stack>
    );
  }

  const problem = envProblem(shown.rows);
  const set = (at: number, patch: Partial<EnvRow>): void => setShown({ ...shown, rows: shown.rows.map((one, i) => (i === at ? { ...one, ...patch } : one)) });
  return (
    <Form
      onSubmit={() => {
        if (problem === null && !busy) void save(shown);
      }}
    >
      <Stack gap="s">
        <FormGroup note="**** keeps the value as it is.">
          {shown.rows.map((row, at) => (
            <FormRow
              key={at}
              label={<Input bare verbatim mono label={`Name of variable ${at + 1}`} disabled={row.kept} value={row.key} placeholder="NAME" onChange={(key) => set(at, { key })} />}
              field={
                <Inline gap="xs">
                  <Grow><Input bare verbatim mono autoComplete="off" label={row.key === "" ? `Value of variable ${at + 1}` : `Value of ${row.key}`} value={row.value} placeholder="Value" onChange={(value) => set(at, { value })} /></Grow>
                  <IconButton
                    icon={X}
                    label={`Remove ${row.key || `variable ${at + 1}`}`}
                    size="sm"
                    onClick={() => setShown({ ...shown, rows: shown.rows.filter((_, i) => i !== at), removed: row.kept ? [...shown.removed, row.key] : shown.removed })}
                  />
                </Inline>
              }
            />
          ))}
          <FormRow kind="act" label="Add a variable" onPress={() => setShown({ ...shown, rows: [...shown.rows, { key: "", value: "", kept: false, typed: true }] })} />
        </FormGroup>
        {problem !== null && <Text role="small" tone="danger" as="p">{problem}</Text>}
        <Foot>
          <KitButton wide kind="finish" type="submit" disabled={problem !== null || busy} busy={busy}>Save</KitButton>
        </Foot>
        <FootActs cancel={{ label: "Hide and discard", onPress: () => setShown(null) }} />
        {said !== null && <Text role="small" tone="muted" as="p">{said}</Text>}
      </Stack>
    </Form>
  );
}
