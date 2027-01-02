import { Fragment, useEffect, useState, type ReactNode } from "react";
import { FormGroup, FormRow, Input, QuietPick, Switch, TextArea, Text } from "@reemoat/ui";
import { useApp } from "../context";
import type { FolderMode, Machine, Starter } from "../types";
import type { ModelChoice } from "./api";
import { FolderBrowser, FolderRows } from "./FolderField";
import type { Fields } from "./model";
import { ownedBy, usableMachines } from "./new/steps";
import { AGENT_OWNER_ONLY, AGENT_ONLY } from "../roles";

type Change = (patch: Partial<Fields>) => void;

export const FOLDER_MODES: { value: FolderMode; name: string; about: string }[] = [
  { value: "in_place", name: "In the folder itself", about: "One run at a time, on your files as they are; nothing is committed or switched for you." },
  { value: "worktree", name: "In a copy of it", about: "Your folder is left as it is, and the work comes back as a branch." },
];

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

export function useModels(machineId: string, harness: string): ModelChoice[] | null {
  const { store, state } = useApp();
  const machine = state.machines.find((one) => one.id === machineId);
  const asked = machine?.mine === true && machine.online;
  const lent = machine !== undefined && !machine.mine && machine.usable === true;
  const w = state.workspace?.id ?? "";
  const key = lent ? `${machineId} ${harness}` : machineId;
  const [held, setHeld] = useState<{ key: string; models: Record<string, ModelChoice[]> } | null>(null);
  useEffect(() => {
    if (!asked && !(lent && harness !== "" && machine?.online === true)) return;
    let live = true;
    const read = lent ? store.client.lentModels(w, machineId, harness).then((models) => ({ [harness]: models })) : store.client.agent.models(machineId, store.client.sessions);
    read.then(
      (models) => live && setHeld({ key, models }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [store, w, key, asked, lent, machine?.online]);
  const got = held?.key === key ? (held.models[harness] ?? null) : null;
  if (lent) return got ?? NO_MODELS;
  return asked ? got : null;
}

const NO_MODELS: ModelChoice[] = [];

export type Place = { kind: "row"; title: string } | { kind: "field"; id: string; labelledBy: string };

const OTHER = "\u0000other";

const RUN_LIMITS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 50];

function AgentFolder({ fields, onChange }: { fields: Fields; onChange: Change }): ReactNode {
  const { state } = useApp();
  const machine = state.machines.find((one) => one.id === fields.machineId);
  const [asked, setAsked] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const own = fields.cwd !== "" || asked;
  const mode = FOLDER_MODES.find((one) => one.value === fields.mode);
  const pick = (next: "each" | "one"): void => {
    if (next === "each") {
      setAsked(false);
      return onChange({ cwd: "" });
    }
    setAsked(true);
    if (machine?.mine === true && machine.online) setBrowsing(true);
  };
  return (
    <>
      <FormRow label="Folder">
        <QuietPick
          label="Folder"
          value={own ? "one" : "each"}
          items={[{ value: "each" as const, label: "One for each task" }, { value: "one" as const, label: "Always this one…" }]}
          onChange={pick}
          trigger={<span>{own ? "Always this one" : "One for each task"}</span>}
          align="right" look="words"
        />
      </FormRow>
      {own && (
        <>
          <FolderRows machineId={fields.machineId} value={fields.cwd} onChange={(cwd) => (setAsked(true), onChange({ cwd }))} may label="Path" />
          <FormRow label="Where it works">
            <QuietPick label="Where it works" value={fields.mode} items={FOLDER_MODES.map((one) => ({ value: one.value, label: one.name, description: one.about }))} onChange={(next) => onChange({ mode: next })} trigger={<span>{mode?.name}</span>} align="right" look="words" />
          </FormRow>
        </>
      )}
      {browsing && <FolderBrowser machineId={fields.machineId} machineName={machine?.name ?? "the machine"} start={fields.cwd} onUse={(cwd) => onChange({ cwd })} onClose={() => setBrowsing(false)} />}
    </>
  );
}

export function StarterRows({ starters, may, empty, note, error, onChange }: { starters: readonly Starter[]; may: boolean; empty: string; note?: string; error?: string | undefined; onChange: (next: Starter[]) => void }): ReactNode {
  const set = (at: number, patch: Partial<Starter>): void => onChange(starters.map((one, i) => (i === at ? { ...one, ...patch } : one)));
  return (
    <FormGroup title="Starters" {...(note !== undefined && { note })}>
      {starters.map((one, at) => (
        <Fragment key={at}>
          <FormRow {...(!may && { locked: AGENT_ONLY })} label={`Label ${at + 1}`} {...(at === 0 && { marker: "Starters" })} field={<Input bare verbatim label={`Label of starter ${at + 1}`} disabled={!may} maxLength={80} placeholder="Label" value={one.label} onChange={(label) => set(at, { label })} />} />
          <FormRow {...(!may && { locked: AGENT_ONLY })} label={`Message ${at + 1}`} field={<TextArea bare verbatim label={`Message of starter ${at + 1}`} disabled={!may} maxLength={4000} placeholder="Message" value={one.text} onChange={(text) => set(at, { text })} />} />
          {may && <FormRow kind="act" label={`Remove starter ${at + 1}`} onPress={() => onChange(starters.filter((_, i) => i !== at))} />}
        </Fragment>
      ))}
      {starters.length === 0 && <FormRow marker="Starters" label={<Text tone="muted">{empty}</Text>} />}
      {error !== undefined && <FormRow label={<Text role="small" tone="danger">{error}</Text>} />}
      {may && starters.length < 3 && <FormRow kind="act" label="Add a starter" onPress={() => onChange([...starters, { label: "", text: "" }])} />}
    </FormGroup>
  );
}

export function AgentRows({ fields, may, words, secrets, onChange }: { fields: Fields; may: boolean; words: boolean; secrets: boolean; onChange: Change }): ReactNode {
  const { state } = useApp();
  const usable = usableMachines(state.machines);
  const machine: Machine | undefined = state.machines.find((one) => one.id === fields.machineId);
  const runtime = machine?.harnesses.find((one) => one.id === fields.harness)?.name ?? (fields.harness || "Choose");
  const offered = RUN_LIMITS.includes(fields.maxRuns) ? RUN_LIMITS : [...RUN_LIMITS, fields.maxRuns].sort((a, b) => a - b);
  const starters = fields.starters;
  return (
    <>
      <FormGroup>
        <FormRow {...(!may && { locked: AGENT_ONLY })} label="Name" field={<Input bare verbatim label="Name" placeholder="Name this agent…" disabled={!may} maxLength={80} value={fields.name} onChange={(name) => onChange({ name })} />} />
        <FormRow {...(!may && { locked: AGENT_ONLY })} label="Description" field={<TextArea bare verbatim rows={1} label="Description" placeholder="What it is for" disabled={!may} maxLength={255} value={fields.description} onChange={(description) => onChange({ description })} />} />
      </FormGroup>
      <FormGroup note={secrets ? undefined : "Machine and runtime belong to its owner."}>
        <FormRow label="Machine" {...(!secrets && { locked: AGENT_OWNER_ONLY })}>
          {secrets ? (
            <QuietPick
              label="Machine"
              search
              value={fields.machineId}
              items={usable.map((one) => ({ value: one.id, label: one.name, group: one.mine ? null : "Shared with you", description: [ownedBy(one), one.online ? null : "Offline"].filter(Boolean).join(" · ") || null }))}
              onChange={(next) => {
                const to = usable.find((one) => one.id === next);
                const harnesses = to?.harnesses ?? [];
                onChange({ machineId: next, ...(!harnesses.some((one) => one.id === fields.harness) && { harness: harnesses[0]?.id ?? "" }), ...(to?.mine === false && fields.cwd !== "" && { cwd: "" }) });
              }}
              trigger={<span>{machine?.name ?? "Choose"}</span>}
              align="right" look="words"
            />
          ) : (
            <span className="text-muted">{machine?.name ?? "Unknown machine"}</span>
          )}
        </FormRow>
        <FormRow label="Runtime" {...(!secrets && { locked: AGENT_OWNER_ONLY })}>
          {secrets ? (
            <QuietPick label="Runtime" value={fields.harness} items={(machine?.harnesses ?? []).map((one) => ({ value: one.id, label: one.name }))} onChange={(harness) => onChange({ harness })} nothing={{ note: "No runtimes on this machine yet…" }} trigger={<span>{runtime}</span>} align="right" look="words" />
          ) : (
            <span className="text-muted">{runtime}</span>
          )}
        </FormRow>
        {secrets && machine?.mine !== false && <AgentFolder fields={fields} onChange={onChange} />}
      </FormGroup>
      <FormGroup>
        <ModelRows fields={fields} may={may} onChange={onChange} />
        {fields.waitLimit !== undefined && (
          <FormRow {...(!may && { locked: AGENT_ONLY })} label="Wait for the plan limit to reset">
            <Switch label="Wait for the plan limit to reset" on={fields.waitLimit} disabled={!may} onChange={(waitLimit) => onChange({ waitLimit })} />
          </FormRow>
        )}
        <FormRow label="Runs at once" {...(!may && { locked: AGENT_ONLY })}>
          {may ? (
            <QuietPick label="Runs at once" value={String(fields.maxRuns)} items={offered.map((one) => ({ value: String(one), label: `${one} at once` }))} onChange={(next) => onChange({ maxRuns: Number(next) })} trigger={<span>{fields.maxRuns} at once</span>} align="right" look="words" />
          ) : (
            <span className="text-muted">{fields.maxRuns} at once</span>
          )}
        </FormRow>
        <FormRow {...(!may && { locked: AGENT_ONLY })} label="Hide tool details">
          <Switch label="Hide tool details" on={fields.toolDetails === "restricted"} disabled={!may} onChange={(on) => onChange({ toolDetails: on ? "restricted" : "everyone" })} />
        </FormRow>
      </FormGroup>
      <StarterRows starters={starters} may={words} onChange={(next) => onChange({ starters: next })} empty="None." note="Offered in an empty chat. What its tools were given and answered is shown only to its owner and admins when tool details are hidden." />
    </>
  );
}

export function ModelRows({ fields, may, onChange }: { fields: Fields; may: boolean; onChange: Change }): ReactNode {
  const models = useModels(fields.machineId, fields.harness);
  const modelName = fields.model === "" ? "Default" : (models?.find((one) => one.id === fields.model)?.name ?? fields.model);
  const [customModel, setCustomModel] = useState(false);
  const typedModel = models === null || customModel || (fields.model !== "" && models.every((one) => one.id !== fields.model));
  return (
    <>
        {typedModel ? (
          <FormRow {...(!may && { locked: AGENT_ONLY })} label="Model" field={<Input bare verbatim mono label="Model" disabled={!may} maxLength={200} placeholder="Default" value={fields.model} onChange={(model) => onChange({ model })} />} />
        ) : (
          <FormRow label="Model" {...(!may && { locked: AGENT_ONLY })}>
            {may ? (
              <QuietPick
                label="Model"
                value={fields.model}
                items={[{ value: "", label: "Default" }, ...(models ?? []).map((one) => ({ value: one.id, label: one.name })), { value: OTHER, label: "Another…" }]}
                onChange={(next) => (next === OTHER ? setCustomModel(true) : onChange({ model: next }))}
                trigger={<span>{modelName}</span>}
                align="right" look="words"
              />
            ) : (
              <span className="text-muted">{modelName}</span>
            )}
          </FormRow>
        )}
        <EffortRow fields={fields} may={may} onChange={onChange} />
    </>
  );
}

const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

export function EffortRow({ fields, may, onChange }: { fields: Fields; may: boolean; onChange: Change }): ReactNode {
  const efforts = fields.effort === "" || EFFORTS.includes(fields.effort) ? EFFORTS : [...EFFORTS, fields.effort];
  const shown = fields.effort === "" ? "Default" : capital(fields.effort);
  return (
    <FormRow label="Effort" {...(!may && { locked: AGENT_ONLY })}>
      {may ? (
        <QuietPick label="Effort" value={fields.effort} items={[{ value: "", label: "Default" }, ...efforts.map((one) => ({ value: one, label: capital(one) }))]} onChange={(effort) => onChange({ effort })} trigger={<span>{shown}</span>} align="right" look="words" />
      ) : (
        <span className="text-muted">{shown}</span>
      )}
    </FormRow>
  );
}
