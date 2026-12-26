import { Plus, X } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { Button, Dropdown, FIELD, Icon, IconButton } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { CHECKBOX, Field } from "../../ui/kit/Field";
import { useApp } from "../context";
import type { FolderMode, Machine } from "../types";
import type { ModelChoice } from "./api";
import type { AccessChoice, Fields } from "./model";

type Change = (patch: Partial<Fields>) => void;

const FOLDER_MODES: { value: FolderMode; name: string; about: string }[] = [
  { value: "in_place", name: "In the folder itself", about: "One run at a time, on your files as they are; nothing is committed or switched for you." },
  { value: "worktree", name: "In a copy of it", about: "Your folder is left as it is, and the work comes back as a branch." },
];

const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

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
      <Field label="Emoji as avatar">
        {({ id }) => <input id={id} {...VERBATIM_FIELD} readOnly={!may} maxLength={32} value={fields.emoji} placeholder="None" onChange={(event) => onChange({ emoji: event.target.value })} className={`${FIELD} w-24`} />}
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
      <Field label="Folder on that machine" hint="A project's folder, not the home folder itself.">
        {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} {...VERBATIM_FIELD} readOnly={!may} value={fields.cwd} onChange={(event) => onChange({ cwd: event.target.value })} className={`${FIELD} w-full font-mono`} />}
      </Field>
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

export function ModelFields({ fields, may, onChange }: { fields: Fields; may: boolean; onChange: Change }): ReactNode {
  const models = useModels(fields.machineId, fields.harness);
  const list = useId();
  return (
    <>
      <Field label="Model" hint="Empty is the runtime's own default.">
        {({ id, describedBy }) => (
          <>
            <input id={id} aria-describedby={describedBy} {...VERBATIM_FIELD} list={`${list}-models`} readOnly={!may} maxLength={200} value={fields.model} placeholder="Default" onChange={(event) => onChange({ model: event.target.value })} className={`${FIELD} w-full`} />
            <datalist id={`${list}-models`}>
              {(models ?? []).map((one) => (
                <option key={one.id} value={one.id}>{one.name}</option>
              ))}
            </datalist>
          </>
        )}
      </Field>
      <Field label="Effort">
        {({ id }) => (
          <>
            <input id={id} {...VERBATIM_FIELD} list={`${list}-efforts`} readOnly={!may} maxLength={200} value={fields.effort} placeholder="Default" onChange={(event) => onChange({ effort: event.target.value })} className={`${FIELD} w-full`} />
            <datalist id={`${list}-efforts`}>
              {EFFORTS.map((one) => (
                <option key={one} value={one} />
              ))}
            </datalist>
          </>
        )}
      </Field>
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

const CHOICES: { value: AccessChoice; name: string }[] = [
  { value: "me", name: "Only me" },
  { value: "everyone", name: "Everyone here" },
  { value: "people", name: "People I pick" },
];

export function AccessPick({ choice, people, onChange }: { choice: AccessChoice; people: readonly string[]; onChange: (choice: AccessChoice, people: string[]) => void }): ReactNode {
  const { state } = useApp();
  const name = useId();
  const listed = state.members.filter((one) => one.role !== "guest" && one.userId !== state.me?.id);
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
        <div className="ml-6 flex flex-col">
          {listed.map((one) => (
            <label key={one.userId} className="flex min-h-9 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className={CHECKBOX}
                checked={people.includes(one.userId)}
                onChange={(event) => onChange(choice, event.target.checked ? [...people, one.userId] : people.filter((id) => id !== one.userId))}
              />
              <span className="min-w-0 truncate">{one.name || one.email}</span>
            </label>
          ))}
          {listed.length === 0 && <p className="text-xs text-muted">There is nobody else to pick.</p>}
          {listed.length > 0 && people.length === 0 && <p className="text-xs text-danger">Pick at least one person.</p>}
        </div>
      )}
    </fieldset>
  );
}
