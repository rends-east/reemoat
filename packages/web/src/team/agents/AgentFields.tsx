import { Plus, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button, Dropdown, FIELD, Icon, IconButton } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { CHECKBOX, Field } from "../../ui/kit/Field";
import { useApp } from "../context";
import { SettingRow } from "../settings/kit";
import type { FolderMode, Machine } from "../types";
import type { ModelChoice } from "./api";
import { FolderField } from "./FolderField";
import type { AccessChoice, Fields } from "./model";

type Change = (patch: Partial<Fields>) => void;

export const FOLDER_MODES: { value: FolderMode; name: string; about: string }[] = [
  { value: "in_place", name: "In the folder itself", about: "One run at a time, on your files as they are; nothing is committed or switched for you." },
  { value: "worktree", name: "In a copy of it", about: "Your folder is left as it is, and the work comes back as a branch." },
];

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

export const AREA = "w-full resize-y rounded-md border border-edge-strong bg-surface p-3 text-sm outline-none read-only:bg-raised";

/** The runtime's models as the person's own online machine lists them; null leaves a plain text field. */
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
      // The field takes free text either way.
      () => {},
    );
    return () => {
      live = false;
    };
  }, [store, machineId, asked]);
  return asked && held?.machineId === machineId ? (held.models[harness] ?? null) : null;
}

export function WhoFields({ fields, may, onChange, autoFocus = false }: { fields: Fields; may: boolean; onChange: Change; autoFocus?: boolean }): ReactNode {
  return (
    <>
      <Field label="Name">
        {({ id }) => <input id={id} autoFocus={autoFocus} readOnly={!may} maxLength={80} value={fields.name} onChange={(event) => onChange({ name: event.target.value })} className={`${FIELD} w-full`} />}
      </Field>
      <Field label="Description">
        {({ id }) => <input id={id} readOnly={!may} maxLength={255} value={fields.description} onChange={(event) => onChange({ description: event.target.value })} className={`${FIELD} w-full`} />}
      </Field>
    </>
  );
}

/** `shown` names what the reader may only read: another's machine is not among their own. */
export function WhereFields({ fields, may, onChange }: { fields: Fields; may: boolean; onChange: Change }): ReactNode {
  const { state } = useApp();
  const mine = state.machines.filter((one) => one.mine);
  const machine: Machine | undefined = state.machines.find((one) => one.id === fields.machineId);
  const runtime = machine?.harnesses.find((one) => one.id === fields.harness)?.name ?? (fields.harness || "Choose");
  return (
    <>
      <Field label="Machine">
        {({ id, labelledBy }) =>
          may ? (
            <Dropdown
              id={id}
              labelledBy={labelledBy}
              items={mine.map((one) => ({ value: one.id, label: one.name, description: one.online ? null : "Offline" }))}
              value={fields.machineId}
              onChange={(next) => {
                const harnesses = mine.find((one) => one.id === next)?.harnesses ?? [];
                onChange({ machineId: next, ...(!harnesses.some((one) => one.id === fields.harness) && { harness: harnesses[0]?.id ?? "" }) });
              }}
              trigger={machine?.name ?? "Choose"}
            />
          ) : (
            <p id={id} className="text-sm">{machine?.name ?? "Unknown machine"}</p>
          )
        }
      </Field>
      <Field label="Runtime">
        {({ id, labelledBy }) =>
          may ? (
            <Dropdown id={id} labelledBy={labelledBy} items={(machine?.harnesses ?? []).map((one) => ({ value: one.id, label: one.name }))} value={fields.harness} onChange={(harness) => onChange({ harness })} trigger={runtime} />
          ) : (
            <p id={id} className="text-sm">{runtime}</p>
          )
        }
      </Field>
      <FolderField machineId={fields.machineId} value={fields.cwd} onChange={(cwd) => onChange({ cwd })} may={may} label="Folder on that machine" />
      <fieldset className="flex flex-col gap-1" disabled={!may}>
        <legend className="mb-1 text-xs font-medium">Where it works</legend>
        {FOLDER_MODES.map((one) => (
          <label key={one.value} className="flex min-h-9 items-start gap-2 text-sm">
            <input type="radio" name="folder-mode" className="mt-1 accent-brand" checked={fields.mode === one.value} onChange={() => onChange({ mode: one.value })} />
            <span>
              {one.name}
              <span className="block text-xs text-muted">{one.about}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </>
  );
}

export type Place = { kind: "row"; title: string } | { kind: "field"; id: string; labelledBy: string };

const placed = (place: Place, trigger: ReactNode) =>
  place.kind === "row" ? ({ variant: "row", title: place.title, trigger } as const) : ({ variant: "field", id: place.id, labelledBy: place.labelledBy, trigger } as const);

const OTHER = "\u0000other";

/** Default, what the machine lists, then a way to type another; with no list the text field stands at once. */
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

export function ModelFields({ fields, may, onChange }: { fields: Fields; may: boolean; onChange: Change }): ReactNode {
  return (
    <>
      <Field label="Model" hint="Default is the runtime's own.">
        {({ id, labelledBy }) => <ModelPick fields={fields} may={may} onChange={onChange} place={{ kind: "field", id, labelledBy }} />}
      </Field>
      <Field label="Effort">{({ id, labelledBy }) => <EffortPick fields={fields} may={may} onChange={onChange} place={{ kind: "field", id, labelledBy }} />}</Field>
    </>
  );
}

const RUN_LIMITS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 50];

export function LimitFields({ fields, may, onChange }: { fields: Fields; may: boolean; onChange: Change }): ReactNode {
  const offered = RUN_LIMITS.includes(fields.maxRuns) ? RUN_LIMITS : [...RUN_LIMITS, fields.maxRuns].sort((a, b) => a - b);
  return (
    <>
      <Field label="Runs at once">
        {({ id, labelledBy }) =>
          may ? (
            <Dropdown id={id} labelledBy={labelledBy} items={offered.map((one) => ({ value: String(one), label: `${one} at once` }))} value={String(fields.maxRuns)} onChange={(next) => onChange({ maxRuns: Number(next) })} trigger={`${fields.maxRuns} at once`} />
          ) : (
            <p id={id} className="text-sm">{fields.maxRuns} at once</p>
          )
        }
      </Field>
      <label className="flex min-h-9 items-start gap-2 text-sm">
        <input type="checkbox" className={`mt-0.5 ${CHECKBOX}`} disabled={!may} checked={fields.toolDetails === "restricted"} onChange={(event) => onChange({ toolDetails: event.target.checked ? "restricted" : "everyone" })} />
        <span>
          Hide tool details
          <span className="block text-xs text-muted">What its tools were given and answered is shown only to its owner and admins.</span>
        </span>
      </label>
    </>
  );
}

export function StarterFields({ fields, may, onChange }: { fields: Fields; may: boolean; onChange: Change }): ReactNode {
  const starters = fields.starters;
  const set = (at: number, patch: { label?: string; text?: string }): void => onChange({ starters: starters.map((one, i) => (i === at ? { ...one, ...patch } : one)) });
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1 text-xs font-medium">Starters, offered in an empty chat</legend>
      {starters.map((one, at) => (
        <div key={at} className="flex min-w-0 items-start gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <input aria-label={`Label of starter ${at + 1}`} readOnly={!may} maxLength={80} value={one.label} placeholder="Label" onChange={(event) => set(at, { label: event.target.value })} className={`${FIELD} w-full`} />
            <textarea {...VERBATIM_FIELD} aria-label={`Message of starter ${at + 1}`} readOnly={!may} maxLength={4000} rows={2} value={one.text} placeholder="Message" onChange={(event) => set(at, { text: event.target.value })} className={AREA} />
          </div>
          {may && <IconButton icon={X} label={`Remove starter ${at + 1}`} size="sm" onClick={() => onChange({ starters: starters.filter((_, i) => i !== at) })} />}
        </div>
      ))}
      {starters.length === 0 && !may && <p className="text-xs text-faint">None.</p>}
      {may && starters.length < 3 && (
        <span>
          <Button size="sm" onClick={() => onChange({ starters: [...starters, { label: "", text: "" }] })}>
            <Icon as={Plus} size={13} />
            Add a starter
          </Button>
        </span>
      )}
    </fieldset>
  );
}

export const CHOICES: { value: AccessChoice; name: string }[] = [
  { value: "me", name: "Only me" },
  { value: "everyone", name: "Everyone here" },
  { value: "people", name: "People I pick" },
];

export function AccessPick({ choice, people, onChange }: { choice: AccessChoice; people: readonly string[]; onChange: (choice: AccessChoice, people: string[]) => void }): ReactNode {
  const name = useId();
  return (
    <fieldset className="flex flex-col">
      <legend className="mb-1 text-xs font-medium">Who may start it</legend>
      {CHOICES.map((one) => (
        <label key={one.value} className="flex min-h-9 items-center gap-2 text-sm">
          <input type="radio" name={name} className="accent-brand" checked={choice === one.value} onChange={() => onChange(one.value, [...people])} />
          {one.name}
        </label>
      ))}
      {choice === "people" && (
        <div className="ml-6">
          <PeoplePick people={people} onChange={(next) => onChange(choice, next)} />
        </div>
      )}
    </fieldset>
  );
}

export function PeoplePick({ people, onChange, invalid = false }: { people: readonly string[]; onChange: (people: string[]) => void; invalid?: boolean }): ReactNode {
  const { state } = useApp();
  const listed = state.members.filter((one) => one.role !== "guest" && one.userId !== state.me?.id);
  return (
    <div role="group" aria-label="People who may start it" aria-invalid={invalid} tabIndex={-1} className="flex flex-col">
      {listed.map((one) => (
        <label key={one.userId} className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" className={CHECKBOX} checked={people.includes(one.userId)} onChange={(event) => onChange(event.target.checked ? [...people, one.userId] : people.filter((id) => id !== one.userId))} />
          <span className="min-w-0 truncate">{one.name || one.email}</span>
        </label>
      ))}
      {listed.length === 0 && <p className="text-xs text-muted">There is nobody else to pick.</p>}
      {listed.length > 0 && people.length === 0 && <p className="text-xs text-danger">Pick at least one person.</p>}
    </div>
  );
}
