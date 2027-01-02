import { Blocks, Button, CopyButton, Foot, FootActs, FormGroup, FormRow, Notice, QuietPick, Text } from "@reemoat/ui";
import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { refusedWords } from "../ties";
import { IconButton } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { readDraft, writeDraft } from "../board/draft";
import { useApp } from "../context";
import { formReset, PageBody } from "../parts";
import { go, href } from "../route";
import { PageHeader, useShell } from "../shell/PageHeader";
import { AutopilotFields, QuietRows } from "./AutopilotFields";
import { ScheduleFields } from "./Fields";
import { createBody, draftOf, draftProblem, mergeDraft, patchBody, changedFields, type Draft, type Lost } from "./form";
import { templateOf, type Template } from "./templates";
import type { Autopilot } from "./types";
import { blankSchedule, fromCron, ownZone, quietWords, toCron, type Schedule } from "./words";

type Kind = "schedule" | "webhook" | "none";
const KINDS: readonly { value: Kind; label: string }[] = [{ value: "schedule", label: "Schedule" }, { value: "webhook", label: "Webhook" }, { value: "none", label: "By hand" }];

interface Kept {
  draft: Draft;
  kind: Kind;
  schedule: Schedule;
  zone: string;
  source: "generic" | "github";
  base?: Draft;
  revision?: number;
}

const SOURCE_NAME = { generic: "Any service", github: "GitHub" } as const;

const sameForm = (a: Kept, b: Kept): boolean => JSON.stringify([a.draft, a.kind, a.schedule, a.zone, a.source]) === JSON.stringify([b.draft, b.kind, b.schedule, b.zone, b.source]);

const fresh = (template: Template | undefined): Kept => ({
  draft: { ...draftOf(null), ...(template !== undefined && { title: template.name, prompt: template.runbook }) },
  kind: "schedule",
  schedule: template === undefined ? blankSchedule() : fromCron(template.cron),
  zone: ownZone(),
  source: "generic",
});

export function AutopilotForm({ template = null, editing = null }: { template?: string | null; editing?: Autopilot | null }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const key = `reemoat.team.draft.autopilot.${w}.${state.me?.id ?? ""}${editing === null ? "" : `.${editing.id}`}`;
  const start = (): Kept => {
    if (editing === null) return fresh(templateOf(template));
    const read = draftOf(editing);
    return { ...fresh(undefined), draft: read, base: read, revision: editing.revision };
  };
  const [held, setHeld] = useState<Kept>(() => {
    const kept = templateOf(template) === undefined ? readDraft<Kept>(key) : null;
    return { ...start(), ...kept };
  });
  const [dirty, setDirty] = useState(() => readDraft(key) !== null || templateOf(template) !== undefined);
  const [lost, setLost] = useState<Lost[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const phone = useShell().phone;
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const { draft, kind, schedule, zone, source } = held;
  const problem = draftProblem(draft);
  const change = (patch: Partial<Kept>): void => {
    setDirty(true);
    setHeld((was) => ({ ...was, ...patch }));
  };
  useEffect(() => {
    if (dirty) writeDraft(key, held);
  }, [key, held, dirty]);

  const back = editing === null ? href.section("automations") : href.autopilot(editing.id);
  const opened = (): Kept => (editing === null ? fresh(templateOf(template)) : start());
  const changed = !sameForm(held, opened());
  const form = useRef<HTMLFormElement>(null);
  const reset = (): void => {
    const before = held;
    const was = dirty;
    writeDraft(key, null);
    setDirty(false);
    setHeld(opened());
    setError(null);
    setLost(null);
    form.current?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Name"]')?.focus();
    formReset(() => {
      setDirty(was);
      setHeld(before);
    });
  };

  const create = async (): Promise<string> => {
    const trigger = kind === "none" ? null : kind === "webhook" ? { kind, source } : { kind, cron: toCron(schedule), timezone: zone.trim() };
    const made = await store.client.automation.create(w, { ...createBody(draft), ...(trigger !== null && { trigger }) });
    return made.id;
  };

  const save = async (one: Autopilot): Promise<string | null> => {
    const base = held.base ?? draft;
    if (changedFields(base, draft).length === 0) return one.id;
    try {
      await store.client.automation.patch(w, one.id, patchBody(base, draft, held.revision ?? one.revision));
    } catch (cause) {
      if (!ApiError.isApiError(cause) || cause.code !== "autopilot_update_conflict") throw cause;
      const latest = (await store.client.automation.get(w, one.id)).autopilot;
      const theirs = draftOf(latest);
      const merged = mergeDraft(base, draft, theirs);
      setLost(merged.lost);
      change({ base: theirs, draft: merged.draft, revision: latest.revision });
      return null;
    }
    return one.id;
  };

  const send = async (): Promise<void> => {
    if (w === "" || problem !== null || busy) return;
    setBusy(true);
    setError(null);
    try {
      const made = editing === null ? await create() : await save(editing);
      if (made === null) return setBusy(false);
      writeDraft(key, null);
      if (editing !== null) await store.automation.open(made);
      void store.automation.load();
      go(href.autopilot(made));
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else {
        setError(refusedWords(cause));
        toast("error", refusedWords(cause));
      }
    }
  };

  const inherit = quietWords(state.workspace?.quiet);
  const trigger = (
    <FormRow label="Trigger">
      <QuietPick<Kind> label="Trigger" value={kind} items={KINDS} onChange={(next) => change({ kind: next })} trigger={<span>{KINDS.find((one) => one.value === kind)?.label}</span>} align="right" look="words" />
    </FormRow>
  );
  const hours = <QuietRows value={draft.quiet} onChange={(next) => change({ draft: { ...draft, quiet: next } })} inherit={inherit} writes />;
  const quiet = (
    <>
      <FormRow kind="disclosure" label="Advanced" open={more} onPress={() => setMore(!more)} />
      {more && hours}
    </>
  );
  return (
    <>
      <PageHeader title={editing === null ? "New autopilot" : editing.title} {...(phone && { back: <IconButton icon={ArrowLeft} label={editing === null ? "All autopilots" : "Back"} size="nav" onClick={() => go(back)} /> })} />
      <PageBody>
        <form
          ref={form}
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <Blocks>
            {lost !== null && lost.length === 0 && <Notice tone="warn">Somebody else changed this autopilot. Your changes are still here; save again.</Notice>}
            {lost !== null && lost.length > 0 && (
              <FormGroup title="Somebody else changed this autopilot" note="These fields now hold theirs.">
                {lost.map((one) => (
                  <FormRow key={one.name} label={one.name}>{one.text !== "" && <CopyButton value={one.text} label={`your ${one.name.toLowerCase()}`} />}</FormRow>
                ))}
              </FormGroup>
            )}
            <AutopilotFields named={editing === null && templateOf(template) !== undefined} draft={draft} onChange={(next) => change({ draft: next })} />
            {editing !== null ? (
              <FormGroup title="When it runs">{quiet}</FormGroup>
            ) : kind === "schedule" ? (
              <ScheduleFields value={schedule} timezone={zone} onChange={(next) => change({ schedule: next })} onZone={(next) => change({ zone: next })} before={trigger} more={hours} />
            ) : (
              <FormGroup title="When it runs">
                {trigger}
                {kind === "webhook" && (
                  <FormRow label="Source">
                    <QuietPick label="Source" value={source} items={(["generic", "github"] as const).map((one) => ({ value: one, label: SOURCE_NAME[one] }))} onChange={(next) => change({ source: next })} trigger={<span>{SOURCE_NAME[source]}</span>} align="right" look="words" />
                  </FormRow>
                )}
                {quiet}
              </FormGroup>
            )}
            {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
            <Foot>
              <Button wide kind="finish" type="submit" busy={busy} disabled={problem !== null}>{editing === null ? "Create autopilot" : "Save"}</Button>
            </Foot>
            <FootActs {...(changed && { cancel: { label: editing === null ? "Reset" : "Undo changes", onPress: reset } })} />
          </Blocks>
        </form>
      </PageBody>
    </>
  );
}
