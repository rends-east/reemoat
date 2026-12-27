import { Button as KitButton, Checkbox, Foot, FootActs, FormGroup, FormRow, Input, QuietPick, Stack, Swatches, TextArea } from "@reemoat/ui";
import type { TeamHandlerType, TeamProcess, TeamProcessPlan } from "@reemoat/protocol";
import { Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Dropdown } from "../../ui/bits";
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
      <FormGroup>
        <FormRow label="Name" field={<Input bare label="Name" autoFocus={base === null} value={name} maxLength={64} disabled={isDefault} onChange={setName} />} />
        <FormRow label="Description" field={<Input bare label="Description" value={description} maxLength={256} onChange={setDescription} />} />
      </FormGroup>
      <h2 className="text-sm font-semibold">Steps</h2>
      <ol className="flex flex-col gap-6">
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
            className="flex flex-col gap-2"
          >
            <div
              draggable={!fixedPlace(step)}
              onDragStart={() => setDragged(at)}
              onDragEnd={() => setDragged(null)}
              className="group/row relative flex flex-wrap items-center gap-2 px-4 pr-14"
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
        </div>
      )}
      <Foot>
        <KitButton wide kind="finish" type="submit" disabled={name.trim() === ""} busy={busy}>{base === null ? "Create process" : "Save"}</KitButton>
      </Foot>
      <FootActs {...(stale && { danger: { label: "Discard mine and load the latest", onPress: () => void latest() } })} cancel={{ label: "Cancel", onPress: () => onDone(null) }} />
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
    <FormRow
      label={label}
      {...(disabled && { value: "As the instructions say" })}
    >
      {!disabled && <QuietPick look="words" align="right" label={`${label} for ${words(ref)}`} items={items} value={held} onChange={set} trigger={<span className="max-w-48 truncate">{items.find((one) => one.value === held)?.label ?? (label === "Who gets it" ? handlerWords(step.handler, who) : "")}</span>} />}
    </FormRow>
  );
  return (
    <Stack gap="xs">
      {problem !== null && <p className="px-4 text-xs text-danger">{PROBLEM_WORDS[problem]}</p>}
      <FormGroup>
        {canHand || named ? choose("Who gets it", handlers, value, pick) : <FormRow label="Nobody is handed a task here." />}
        {named && <FormRow label="Instructions" field={<TextArea bare verbatim label="Instructions" rows={3} maxLength={8000} value={step.instructions} onChange={(next) => onChange({ instructions: next })} />} />}
        {(type === "agent" || type === "squad") && (
          <FormRow label="Where it goes next: as the instructions say">
            <Checkbox hideLabel label="Where it goes next: as the instructions say" checked={step.byInstructions} onChange={(on) => onChange({ byInstructions: on, ...(on && { next: "", back: "" }) })} />
          </FormRow>
        )}
        {named && choose("Next", others, step.next, (next) => onChange({ next }), step.byInstructions)}
        {named && choose("Back", back, step.back, (next) => onChange({ back: next }), step.byInstructions)}
        {named && <FormRow kind="act" label={brief === null ? "Show what they are told" : "Show it again"} onPress={() => void show()} />}
      </FormGroup>
      {named && brief !== null && brief.of !== asked && <p className="px-4 text-xs text-muted">The steps have changed since this was made.</p>}
      {named && brief !== null &&
        (brief.failed ? (
          <p role="alert" className="px-4 text-xs text-danger">{brief.text}</p>
        ) : (
          <pre tabIndex={0} aria-label={`What a run in ${words(ref)} is told`} className="max-h-64 w-full overflow-auto rounded-tile bg-raised p-4 text-xs whitespace-pre-wrap wrap-anywhere">{brief.text}</pre>
        ))}
    </Stack>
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
        <Stack gap="xs">
          <FormGroup title="New status">
            <FormRow
              label="Status name"
              field={
                <Input
                  bare
                  autoFocus
                  label="Status name"
                  value={name}
                  maxLength={64}
                  onChange={setName}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;
                    event.preventDefault();
                    make();
                  }}
                />
              }
              {...(name.trim() !== "" && taken(name.trim()) && { error: "There is already a status of that name." })}
            />
            <FormRow label="Kind">
              <QuietPick look="words" align="right" label="Kind" items={CATEGORIES.map((value) => ({ value, label: CATEGORY_NAME[value] }))} value={category} onChange={setCategory} trigger={<span>{CATEGORY_NAME[category]}</span>} />
            </FormRow>
            <FormRow label="Colour" long>
              <Swatches label="Colour" items={LABEL_COLORS.map((value) => ({ value, name: value.charAt(0).toUpperCase() + value.slice(1), color: `var(--color-label-${value})` }))} value={color} onChange={setColor} />
            </FormRow>
          </FormGroup>
          <KitButton wide kind="secondary" onClick={make} disabled={name.trim() === "" || taken(name.trim())}>Add</KitButton>
          <FootActs cancel={{ label: "Cancel", onPress: () => setMaking(false) }} />
        </Stack>
      )}
    </div>
  );
}
