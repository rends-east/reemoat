import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { FormGroup, FormRow, Input, QuietPick, SearchInput, Stack, Switch, TextArea, Text } from "@reemoat/ui";
import { Button, Dropdown, FIELD } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { useApp } from "../context";
import { SettingRow } from "../settings/kit";
import type { FolderMode, Machine, Starter } from "../types";
import type { ModelChoice } from "./api";
import { FolderBrowser, FolderRows } from "./FolderField";
import type { AccessChoice, Fields } from "./model";
import { AGENT_OWNER_ONLY, AGENT_ONLY } from "../roles";

type Change = (patch: Partial<Fields>) => void;

export const FOLDER_MODES: { value: FolderMode; name: string; about: string }[] = [
  { value: "in_place", name: "In the folder itself", about: "One run at a time, on your files as they are; nothing is committed or switched for you." },
  { value: "worktree", name: "In a copy of it", about: "Your folder is left as it is, and the work comes back as a branch." },
];

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

export const AREA = "w-full resize-y rounded-md bg-(--field) p-3 text-sm outline-none read-only:bg-raised";

export function useModels(machineId: string, harness: string): ModelChoice[] | null {
  const { store, state } = useApp();
  const machine = state.machines.find((one) => one.id === machineId);
  const asked = machine?.mine === true && machine.online;
  const [held, setHeld] = useState<{ machineId: string; models: Record<string, ModelChoice[]> } | null>(null);
  useEffect(() => {
    if (!asked) return;
    let live = true;
    store.client.agent.models(machineId, store.client.sessions).then(
      (models) => live && setHeld({ machineId, models }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [store, machineId, asked]);
  return asked && held?.machineId === machineId ? (held.models[harness] ?? null) : null;
}

export type Place = { kind: "row"; title: string } | { kind: "field"; id: string; labelledBy: string };

const placed = (place: Place, trigger: ReactNode) =>
  place.kind === "row" ? ({ variant: "row", title: place.title, trigger } as const) : ({ variant: "field", id: place.id, labelledBy: place.labelledBy, trigger } as const);

const OTHER = "\u0000other";

export function ModelPick({ fields, may, onChange, place }: { fields: Fields; may: boolean; onChange: Change; place: Place }): ReactNode {
  const models = useModels(fields.machineId, fields.harness);
  const [custom, setCustom] = useState(false);
  const own = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (custom) input.current?.focus();
  }, [custom]);
  const listed = models?.some((one) => one.id === fields.model) === true;
  const typed = models === null || custom || (fields.model !== "" && !listed);
  const shown = fields.model === "" ? "Default" : (models?.find((one) => one.id === fields.model)?.name ?? fields.model);
  const id = place.kind === "field" ? place.id : own;
  if (!may) return <p id={id} className="text-sm">{shown}</p>;
  if (typed) {
    const field = (
      <div className="flex items-center gap-2">
        <input ref={input} id={id} {...VERBATIM_FIELD} maxLength={200} value={fields.model} placeholder="Default" onChange={(event) => onChange({ model: event.target.value })} className={`${FIELD} min-w-0 flex-1`} />
        {models !== null && (
          <Button
            size="sm"
            tone="ghost"
            onClick={() => {
              setCustom(false);
              if (!listed) onChange({ model: "" });
            }}
          >
            List
          </Button>
        )}
      </div>
    );
    return place.kind === "row" ? <SettingRow label={place.title} htmlFor={id} stacked>{field}</SettingRow> : field;
  }
  return (
    <Dropdown
      items={[{ value: "", label: "Default" }, ...(models ?? []).map((one) => ({ value: one.id, label: one.name })), { value: OTHER, label: "Another…" }]}
      value={fields.model}
      onChange={(next) => {
        setCustom(next === OTHER);
        if (next !== OTHER) onChange({ model: next });
      }}
      {...placed(place, <span className="truncate">{shown}</span>)}
    />
  );
}

export function EffortPick({ fields, may, onChange, place }: { fields: Fields; may: boolean; onChange: Change; place: Place }): ReactNode {
  const shown = fields.effort === "" ? "Default" : fields.effort;
  const offered = fields.effort === "" || EFFORTS.includes(fields.effort) ? EFFORTS : [...EFFORTS, fields.effort];
  if (!may) return <p id={place.kind === "field" ? place.id : undefined} className="text-sm">{shown}</p>;
  return (
    <Dropdown
      items={[{ value: "", label: "Default" }, ...offered.map((one) => ({ value: one, label: one }))]}
      value={fields.effort}
      onChange={(effort) => onChange({ effort })}
      {...placed(place, <span className="truncate">{shown}</span>)}
    />
  );
}

const RUN_LIMITS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 50];

export const CHOICES: { value: AccessChoice; name: string }[] = [
  { value: "me", name: "Only me" },
  { value: "everyone", name: "Everyone here" },
  { value: "people", name: "People I pick" },
];

export function AccessPick({ choice, people, onChange, title = "Who may start it" }: { choice: AccessChoice; people: readonly string[]; onChange: (choice: AccessChoice, people: string[]) => void; title?: string }): ReactNode {
  return (
    <Stack gap="s">
      <FormGroup title={title}>
        {CHOICES.map((one) => (
          <FormRow key={one.value} kind="choose" chosen={choice === one.value} label={one.name} onPress={() => onChange(one.value, [...people])} />
        ))}
      </FormGroup>
      {choice === "people" && <PeoplePick people={people} onChange={(next) => onChange(choice, next)} />}
    </Stack>
  );
}

export function PeoplePick({ people, onChange, invalid = false }: { people: readonly string[]; onChange: (people: string[]) => void; invalid?: boolean }): ReactNode {
  const { state } = useApp();
  const listed = state.members.filter((one) => one.role !== "guest" && one.userId !== state.me?.id);
  const [query, setQuery] = useState("");
  const shown = listed.filter((one) => (one.name || one.email || "Somebody").toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div role="group" aria-label="People who may start it" aria-invalid={invalid} tabIndex={-1}>
      <Stack gap="xs">
        {listed.length > 0 && <SearchInput label="Search people" placeholder="Search" value={query} onChange={setQuery} />}
        <FormGroup title="People who may start it">
          {shown.map((one) => (
            <FormRow
              key={one.userId}
              kind="check"
              marker={false}
              label={one.name || one.email || "Somebody"}
              checked={people.includes(one.userId)}
              onChange={(on) => onChange(on ? [...people, one.userId] : people.filter((id) => id !== one.userId))}
            />
          ))}
          {shown.length === 0 && <FormRow label={<Text tone="muted">{listed.length === 0 ? "There is nobody else to pick." : "No match"}</Text>} />}
        </FormGroup>
        {listed.length > 0 && people.length === 0 && <Text role="small" tone="danger" as="p">Pick at least one person.</Text>}
      </Stack>
    </div>
  );
}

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
  const mine = state.machines.filter((one) => one.mine);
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
              items={mine.map((one) => ({ value: one.id, label: one.name, description: one.online ? null : "Offline" }))}
              onChange={(next) => {
                const harnesses = mine.find((one) => one.id === next)?.harnesses ?? [];
                onChange({ machineId: next, ...(!harnesses.some((one) => one.id === fields.harness) && { harness: harnesses[0]?.id ?? "" }) });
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
        {secrets && <AgentFolder fields={fields} onChange={onChange} />}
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
