import type { TeamHandlerType, TeamProcess, TeamProcessPlan } from "@reemoat/protocol";
import { Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Dropdown, FIELD } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { CHECKBOX, FIELD_LABEL } from "../../ui/kit/Field";
import type { MenuItem } from "../../ui/kit/menuModel";
import { RowActions } from "../../ui/kit/RowActions";
import { useApp } from "../context";
import { LabelDot, StatusMark, useStatuses } from "../parts";
import { rightsOf } from "../roles";
import { CATEGORIES, CATEGORY_NAME, liveStatuses, type Category } from "../statuses";
import { LABEL_COLORS, type LabelColor } from "../types";
import { useStatusName, useWho } from "./hooks";
import { MappingDialog } from "./MappingDialog";
import {
  addStep, blankStep, DEFAULT, defaultNext, draftOf, fixedPlace, handled, handlerWords, moveStep, PROBLEM_WORDS, refOf, refusalText,
  removable, removeStep, startingSteps, statusOfStep, stepsInput, type DraftStep, type Mapping, type NewStatus,
} from "./model";

const AREA = "w-full resize-y rounded-md border border-edge-strong bg-surface p-3 text-sm outline-none";

export function ProcessEditor({ process, onDone }: { process: TeamProcess | null; onDone: (madeId: string | null) => void }): ReactNode {
  const { store, state } = useApp();
  const statuses = useStatuses();
  const statusName = useStatusName();
  const [base, setBase] = useState(process);
  const [name, setName] = useState(process?.name ?? "");
  const [description, setDescription] = useState(process?.description ?? "");
  const [steps, setSteps] = useState<DraftStep[]>(() => (process === null ? startingSteps() : draftOf(process.steps)));
  const [plan, setPlan] = useState<TeamProcessPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [said, setSaid] = useState("");
  const [dragged, setDragged] = useState<number | null>(null);
  const isDefault = base?.id === DEFAULT;
  const role = state.workspace?.role;
  const makes = rightsOf(role).settings;
  const words = (ref: string): string => (steps.some((one) => one.newStatus?.name === ref) ? ref : statusName(ref));
  const w = state.workspace?.id ?? "";

  const change = (ref: string, patch: Partial<DraftStep>): void => setSteps((held) => held.map((one) => (refOf(one) === ref ? { ...one, ...patch } : one)));
  const move = (from: number, to: number): void => {
    const next = moveStep(steps, from, to);
    if (next[to] !== steps[from]) return;
    setSteps(next);
    setSaid(`Moved ${words(refOf(steps[from]!))} to place ${to + 1}`);
  };

  const refused = (cause: unknown): string => {
    if (ApiError.isApiError(cause)) {
      if (cause.status === 401) store.signedOut();
      if (cause.code === "revision_conflict") setStale(true);
    }
    return refusalText(cause, words);
  };

  const input = () => ({ name: name.trim(), description: description.trim(), steps: stepsInput(steps) });
  const patch = () => ({ ...input(), baseRevision: base!.revision });

  const write = async (mapping?: Mapping): Promise<string | null> => {
    try {
      const made = base === null ? await store.client.processes.create(w, input()) : await store.client.processes.change(w, base.id, { ...patch(), ...(mapping !== undefined && { statusMapping: mapping }) });
      await Promise.all([store.loadStatuses(), store.loadProcesses()]);
      onDone(made.id);
      return null;
    } catch (cause) {
      const asked = ApiError.isApiError(cause) && cause.code === "mapping_required" ? (cause.detail as { plan?: TeamProcessPlan } | null)?.plan : undefined;
      if (asked !== undefined && mapping === undefined) {
        setPlan(asked);
        return null;
      }
      return refused(cause);
    }
  };

  const save = async (): Promise<void> => {
    if (name.trim() === "") return setError("A process needs a name.");
    setBusy(true);
    setError(null);
    let answer: string | null = null;
    try {
      const planned = base === null ? null : await store.client.processes.plan(w, base.id, patch());
      if (planned !== null && planned.required.length > 0) setPlan(planned);
      else answer = await write();
    } catch (cause) {
      answer = refused(cause);
    }
    setError(answer);
    setBusy(false);
  };

  const latest = async (): Promise<void> => {
    try {
      const all = await store.client.processes.list(w);
      const found = all.find((one) => one.id === base?.id);
      if (found === undefined) return onDone(null);
      setBase(found);
      setName(found.name);
      setDescription(found.description);
      setSteps(draftOf(found.steps));
      setStale(false);
      setError(null);
    } catch (cause) {
      setError(refused(cause));
    }
  };

  const menuOf = (step: DraftStep, at: number): MenuItem[] => [
      ...(fixedPlace(step) ? [] : ([
        { kind: "act", label: "Move up", disabled: at === 0 || fixedPlace(steps[at - 1]!), onPick: () => move(at, at - 1) },
        { kind: "act", label: "Move down", disabled: at === steps.length - 1 || fixedPlace(steps[at + 1]!), onPick: () => move(at, at + 1) },
      ] satisfies MenuItem[])),
      ...(!isDefault && removable(step) ? ([{ kind: "line" }, { kind: "act", label: "Remove", danger: true, onPick: () => setSteps(removeStep(steps, refOf(step))) }] satisfies MenuItem[]) : []),
  ];
  const unused = liveStatuses(statuses).filter((one) => !steps.some((step) => step.status === one.key));
  const keys = steps.map((one) => statusOfStep(statuses, one));
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p role="status" className="sr-only">{said}</p>
      <label className="flex flex-col gap-1">
        <span className={FIELD_LABEL}>Name</span>
        <input autoFocus={base === null} value={name} maxLength={64} disabled={isDefault} onChange={(event) => setName(event.target.value)} className={`w-full ${FIELD}`} />
      </label>
      <label className="flex flex-col gap-1">
        <span className={FIELD_LABEL}>Description</span>
        <input value={description} maxLength={256} onChange={(event) => setDescription(event.target.value)} className={`w-full ${FIELD}`} />
      </label>
      <h2 className="text-sm font-semibold">Steps</h2>
      <ol className="flex flex-col gap-2">
        {steps.map((step, at) => (
          <li
            key={refOf(step)}
            onDragOver={(event) => {
              if (dragged !== null) event.preventDefault();
            }}
            onDrop={(event) => {
              event.preventDefault();
              if (dragged !== null) move(dragged, at);
              setDragged(null);
            }}
            className="rounded-lg border border-edge px-3 py-2"
          >
            <div
              draggable={!fixedPlace(step)}
              onDragStart={() => setDragged(at)}
              onDragEnd={() => setDragged(null)}
              className="group/row relative flex flex-wrap items-center gap-2 pr-10"
            >
              {step.newStatus === null ? <StatusMark status={step.status} /> : <LabelDot color={step.newStatus.color} />}
              <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">
                {words(refOf(step))}
                {step.newStatus !== null && <span className="font-normal text-muted"> (new status)</span>}
              </h3>
              {menuOf(step, at).length > 0 && <RowActions label={`Actions for ${words(refOf(step))}`} items={menuOf(step, at)} />}
            </div>
            <StepFields
              step={step}
              steps={steps}
              canHand={handled(keys[at]!)}
              words={words}
              problem={base?.steps.find((one) => one.status === step.status)?.problem ?? null}
              processId={base?.id ?? "new"}
              projectId={base?.projectIds.find((id) => state.projects.some((one) => one.id === id))}
              onChange={(patch) => change(refOf(step), patch)}
              defaultWords={(() => {
                const next = defaultNext(keys.concat(statuses), keys.map((one) => one.key), keys[at]!.key);
                return next === null ? "Not said" : `Usual (${words(next)})`;
              })()}
            />
          </li>
        ))}
      </ol>
      {!isDefault && (
        <AddStep
          unused={unused.map((one) => ({ value: one.key, label: one.name, adornment: <StatusMark status={one.key} /> }))}
          makes={makes}
          taken={(value) => [...liveStatuses(statuses).map((one) => one.name), ...steps.map(refOf)].some((one) => one.toLowerCase() === value.toLowerCase())}
          onPick={(key) => setSteps(addStep(steps, blankStep(key)))}
          onMake={(made) => setSteps(addStep(steps, blankStep("", made)))}
        />
      )}
      {isDefault && <p className="text-xs text-muted">The default process holds every status no other process has, so its steps are not added or removed here.</p>}
      {error !== null && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-danger">
          <span>{error}</span>
          {stale && <Button size="sm" onClick={() => void latest()}>Discard mine and load the latest</Button>}
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" onClick={() => onDone(null)}>Cancel</Button>
        <Button size="sm" type="submit" tone="primary" disabled={busy || name.trim() === ""}>{base === null ? "Create process" : "Save"}</Button>
      </div>
      {plan !== null && <MappingDialog plan={plan} into={keys} onClose={() => setPlan(null)} onApply={write} />}
    </form>
  );
}

function StepFields({
  step, steps, canHand, words, problem, processId, projectId, onChange, defaultWords,
}: {
  step: DraftStep;
  steps: readonly DraftStep[];
  canHand: boolean;
  words: (ref: string) => string;
  problem: keyof typeof PROBLEM_WORDS | null;
  processId: string;
  projectId: string | undefined;
  onChange: (patch: Partial<DraftStep>) => void;
  defaultWords: string;
}): ReactNode {
  const { store, state } = useApp();
  const who = useWho();
  const [brief, setBrief] = useState<{ of: string; text: string; failed: boolean } | null>(null);
  const { type, id } = step.handler;
  const named = type !== "none";
  const ref = refOf(step);
  const handlers = [
    { value: "none", label: "Nobody" },
    ...state.agents.filter((one) => !one.archived).map((one) => ({ value: `agent:${one.id}`, label: one.name })),
    ...state.squads.map((one) => ({ value: `squad:${one.id}`, label: `The squad ${one.name}` })),
    ...state.members.filter((one) => one.role !== "guest").map((one) => ({ value: `member:${one.userId}`, label: one.name || (one.email ?? "Somebody") })),
    { value: "project_lead", label: "The project's lead" },
  ];
  const value = id === undefined ? type : `${type}:${id}`;
  const pick = (next: string): void => {
    const [kind = "none", target] = next.split(":");
    const handler = { type: kind as TeamHandlerType, ...(target !== undefined && { id: target }) };
    onChange({
      handler,
      ...(kind === "none" && { instructions: "" }),
      ...(kind !== "agent" && kind !== "squad" && { byInstructions: false }),
    });
  };
  const others = [{ value: "", label: defaultWords }, ...steps.filter((one) => refOf(one) !== ref).map((one) => ({ value: refOf(one), label: words(refOf(one)) }))];
  const back = [{ value: "", label: "None" }, ...others.slice(1)];
  const asked = JSON.stringify(stepsInput(steps));
  const show = async (): Promise<void> => {
    try {
      const text = await store.client.processes.brief(state.workspace!.id, processId, { status: ref, steps: stepsInput(steps), ...(projectId !== undefined && { projectId }) });
      setBrief({ of: asked, text, failed: false });
    } catch (cause) {
      setBrief({ of: asked, text: refusalText(cause, words), failed: true });
    }
  };
  const choose = (label: string, items: { value: string; label: string }[], held: string, set: (next: string) => void, disabled = false): ReactNode => (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <span className={FIELD_LABEL}>{label}</span>
      {disabled ? (
        <span className="text-sm text-muted">As the instructions say</span>
      ) : (
        <Dropdown variant="chip" label={`${label} for ${words(ref)}`} items={items} value={held} onChange={set} trigger={<span className="max-w-48 truncate">{items.find((one) => one.value === held)?.label ?? handlerWords(step.handler, who)}</span>} />
      )}
    </div>
  );
  return (
    <div className="mt-2 flex flex-col gap-2">
      {problem !== null && <p className="text-xs text-danger">{PROBLEM_WORDS[problem]}</p>}
      {canHand || named ? choose("Who gets it", handlers, value, pick) : <p className="text-xs text-muted">Nobody is handed a task here.</p>}
      {named && (
        <label className="flex flex-col gap-1">
          <span className={FIELD_LABEL}>Instructions</span>
          <textarea {...VERBATIM_FIELD} rows={3} maxLength={8000} value={step.instructions} onChange={(event) => onChange({ instructions: event.target.value })} className={AREA} />
        </label>
      )}
      {(type === "agent" || type === "squad") && (
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" className={CHECKBOX} checked={step.byInstructions} onChange={(event) => onChange({ byInstructions: event.target.checked, ...(event.target.checked && { next: "", back: "" }) })} />
          <span>Where it goes next: as the instructions say</span>
        </label>
      )}
      {named && (
        <div className="flex flex-wrap gap-3">
          {choose("Next", others, step.next, (next) => onChange({ next }), step.byInstructions)}
          {choose("Back", back, step.back, (next) => onChange({ back: next }), step.byInstructions)}
        </div>
      )}
      {named && (
        <div className="flex flex-col items-start gap-1">
          <Button size="sm" tone="ghost" onClick={() => void show()}>{brief === null ? "Show what they are told" : "Show it again"}</Button>
          {brief !== null && brief.of !== asked && <p className="text-xs text-muted">The steps have changed since this was made.</p>}
          {brief !== null &&
            (brief.failed ? (
              <p role="alert" className="text-xs text-danger">{brief.text}</p>
            ) : (
              <pre tabIndex={0} aria-label={`What a run in ${words(ref)} is told`} className="max-h-64 w-full overflow-auto rounded-md bg-raised p-3 text-xs whitespace-pre-wrap wrap-anywhere">{brief.text}</pre>
            ))}
        </div>
      )}
    </div>
  );
}

function AddStep({
  unused, makes, taken, onPick, onMake,
}: {
  unused: { value: string; label: string; adornment: ReactNode }[];
  makes: boolean;
  taken: (name: string) => boolean;
  onPick: (key: string) => void;
  onMake: (made: NewStatus) => void;
}): ReactNode {
  const [making, setMaking] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<Category>("started");
  const [color, setColor] = useState<LabelColor>("gray");
  const make = (): void => {
    if (name.trim() === "" || taken(name.trim())) return;
    onMake({ name: name.trim(), category, color });
    setName("");
    setMaking(false);
  };
  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {unused.length > 0 && <Dropdown variant="chip" label="Add a step" items={unused} value="" onChange={onPick} trigger={<span>Add a step</span>} />}
        {makes && !making && (
          <Button size="sm" tone="ghost" onClick={() => setMaking(true)}>
            <Plus size={14} aria-hidden="true" /> New status
          </Button>
        )}
      </div>
      {making && (
        <div role="group" aria-label="New status" className="flex w-full flex-wrap items-end gap-2 rounded-lg border border-edge p-3">
          <label className="flex min-w-0 flex-1 basis-40 flex-col gap-1">
            <span className={FIELD_LABEL}>Status name</span>
            <input
              autoFocus
              value={name}
              maxLength={64}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                make();
              }}
              className={`w-full ${FIELD}`}
            />
          </label>
          <Dropdown variant="chip" label="Kind" items={CATEGORIES.map((value) => ({ value, label: CATEGORY_NAME[value] }))} value={category} onChange={setCategory} trigger={<span>{CATEGORY_NAME[category]}</span>} />
          <Dropdown
            variant="chip"
            label="Colour"
            items={LABEL_COLORS.map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1), adornment: <LabelDot color={value} /> }))}
            value={color}
            onChange={setColor}
            trigger={<LabelDot color={color} />}
          />
          <Button size="sm" onClick={make} disabled={name.trim() === "" || taken(name.trim())}>Add</Button>
          <Button size="sm" tone="ghost" onClick={() => setMaking(false)}>Cancel</Button>
          {name.trim() !== "" && taken(name.trim()) && <p role="status" className="w-full text-xs text-muted">There is already a status of that name.</p>}
        </div>
      )}
    </div>
  );
}
