import { FormGroup, FormRow, QuietPick, Switch, TimeField } from "@reemoat/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useApp } from "../context";
import { SettingsGroup, useServer, type Report } from "../settings/kit";
import { rightsOf } from "../roles";
import type { Workspace } from "../types";
import { ZONES } from "./Fields";
import { quietBody, quietDraft, quietProblem, type QuietDraft } from "./form";
import { quietWords } from "./words";

/** The wheels tell every step, so a time is written once they rest. */
const SETTLE_MS = 650;

export function QuietSection({ workspace, report }: { workspace: Workspace; report: Report }): ReactNode {
  const { store } = useApp();
  const server = useServer();
  const [draft, setDraft] = useState<QuietDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const waiting = useRef<QuietDraft | null>(null);
  const timer = useRef(0);
  const queue = useRef(Promise.resolve());
  const shown = draft ?? quietDraft(workspace.quiet);
  const problem = quietProblem(shown);

  const send = (): void => {
    window.clearTimeout(timer.current);
    const next = waiting.current;
    if (next === null) return;
    waiting.current = null;
    report("saving");
    queue.current = queue.current.then(async () => {
      const refused = await server(async () => {
        await store.client.patchWorkspace(workspace.id, { quiet: quietBody(next) });
        await store.rereadWorkspaces();
      });
      setError(refused);
      report(refused === null ? "saved" : "idle");
      setDraft((now) => (now === next ? null : now));
    });
  };
  const sent = useRef(send);
  sent.current = send;
  useEffect(() => () => sent.current(), []);

  const set = (patch: Partial<QuietDraft>, after = 0): void => {
    const next = { ...shown, ...patch };
    setDraft(next);
    setError(null);
    window.clearTimeout(timer.current);
    waiting.current = quietProblem(next) === null ? next : null;
    if (waiting.current !== null) timer.current = window.setTimeout(() => sent.current(), after);
  };

  const own = shown.use === "own";
  const wrong = problem ?? error;
  return (
    <SettingsGroup title="Quiet hours">
      {rightsOf(workspace.role).settings ? (
        <FormGroup>
          <FormRow label="Pause schedules" {...(!own && wrong !== null && { error: wrong })}>
            <Switch label="Pause schedules" on={own} onChange={(on) => set({ use: on ? "own" : "workspace" })} />
          </FormRow>
          {own && <FormRow label="From"><TimeField label="From" value={shown.start} onChange={(start) => set({ start }, SETTLE_MS)} /></FormRow>}
          {own && <FormRow label="To" {...(wrong !== null && { error: wrong })}><TimeField label="To" value={shown.end} onChange={(end) => set({ end }, SETTLE_MS)} /></FormRow>}
          {own && (
            <FormRow label="Time zone">
              <QuietPick label="Time zone" search value={shown.timezone} items={ZONES.map((one) => ({ value: one, label: one }))} onChange={(timezone) => set({ timezone })} trigger={<span>{shown.timezone}</span>} align="right" look="words" />
            </FormRow>
          )}
        </FormGroup>
      ) : (
        <FormGroup>
          <FormRow label="Pause schedules" value={quietWords(workspace.quiet)} />
        </FormGroup>
      )}
    </SettingsGroup>
  );
}
