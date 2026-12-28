import { ActionMenu, Button, Card, carried, Confirm, Empty, Foot, FootActs, FormGroup, FormRow, Grip, GrowArea, Inline, Input, List, ListRow, MoreMenu, QuietPick, RowActions, Stack, Switch, Text, useReorder, type MenuItem } from "@reemoat/ui";
import type { TeamHandlerType, TeamProcessPlan } from "@reemoat/protocol";
import { UserRound } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Icon } from "../../ui/bits";
import { useApp } from "../context";
import { LabelDot, StatusMark, useStatuses } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { SubPage } from "../settings/SubPage";
import { StatusForm, type StatusFields } from "../settings/StatusesSection";
import { liveStatuses } from "../statuses";
import { dirty, seeded, setDraft, startNew, useDraft, useLeaveGuard, type Draft } from "./draft";
import { Runner } from "./HandlerMark";
import { useStatusName, useWho } from "./hooks";
import { MappingDialog } from "./MappingDialog";
import {
  addStep, blankStep, DEFAULT, defaultNext, draftOf, fixedPlace, handled, handlerWords, moveStep, PROBLEM_WORDS, refOf, refusalText,
  removable, removeStep, statusOfStep, stepsInput, type DraftStep, type Mapping,
} from "./model";

const stepHref = (id: string, ref: string): string => `${href.process(id)}/${encodeURIComponent(ref)}`;

/** The draft of this process, with what every page of it needs. */
function useEditing(id: string) {
  const { state } = useApp();
  const statuses = useStatuses();
  const statusName = useStatusName();
  const process = state.processes?.find((one) => one.id === id);
  const draft = useDraft(state.workspace?.id ?? "", id, process);
  const guard = useLeaveGuard(id);
  const words = (ref: string): string => (draft?.steps.some((one) => one.newStatus?.name === ref) === true ? ref : statusName(ref));
  const write = rightsOf(state.workspace?.role).write;
  const may = id === "new" ? write : process?.may.change === true;
  return { statuses, process, draft, guard, words, may, missing: id !== "new" && process === undefined };
}

function Discard({ guard }: { guard: ReturnType<typeof useLeaveGuard> }): ReactNode {
  if (guard.asking === null) return null;
  return (
    <Confirm title="Discard changes?" confirm="Discard" danger onClose={guard.stay} onConfirm={guard.leave}>
      <Text as="p">The process is not saved.</Text>
    </Confirm>
  );
}

function Gone(): ReactNode {
  return (
    <SubPage title="Process" back={href.processes} name="Processes">
      <Empty>This process is not here. It was deleted, or it is not shared with you.</Empty>
    </SubPage>
  );
}

export function ProcessPage({ id }: { id: string }): ReactNode {
  const { store, state } = useApp();
  const { statuses, process, draft, guard, words, may, missing } = useEditing(id);
  const [plan, setPlan] = useState<TeamProcessPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: boolean; words: string } | null>(null);
  const [stale, setStale] = useState(false);
  const [removing, setRemoving] = useState(false);
  if (missing) return <Gone />;
  if (draft === null) return null;
  const w = draft.w;
  const base = draft.base;
  const isDefault = draft.id === DEFAULT;
  const writes = rightsOf(state.workspace?.role).write;
  const projects = state.projects.filter((one) => process?.projectIds.includes(one.id));

  const refused = (cause: unknown): { field: boolean; words: string } => {
    if (ApiError.isApiError(cause)) {
      if (cause.status === 401) store.signedOut();
      if (cause.code === "revision_conflict") setStale(true);
    }
    return { field: ApiError.isApiError(cause) && cause.code === "process_name_taken", words: refusalText(cause, words) };
  };
  const input = () => ({ name: draft.name.trim(), description: draft.description.trim(), steps: stepsInput(draft.steps) });
  const patch = () => ({ ...input(), baseRevision: base!.revision });

  const send = async (mapping?: Mapping): Promise<{ field: boolean; words: string } | null> => {
    try {
      const made = base === null ? await store.client.processes.create(w, input()) : await store.client.processes.change(w, base.id, { ...patch(), ...(mapping !== undefined && { statusMapping: mapping }) });
      await Promise.all([store.loadStatuses(), store.loadProcesses()]);
      if (base === null) {
        setDraft(null);
        go(href.process(made.id));
      } else setDraft(seeded(w, made));
      setPlan(null);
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
    if (draft.name.trim() === "") return setError({ field: true, words: "A process needs a name." });
    setBusy(true);
    setError(null);
    let answer: { field: boolean; words: string } | null = null;
    try {
      const planned = base === null ? null : await store.client.processes.plan(w, base.id, patch());
      if (planned !== null && planned.required.length > 0) setPlan(planned);
      else answer = await send();
    } catch (cause) {
      answer = refused(cause);
    }
    setError(answer);
    setBusy(false);
  };
  const latest = async (): Promise<void> => {
    try {
      const found = (await store.client.processes.list(w)).find((one) => one.id === base?.id);
      setStale(false);
      setError(null);
      if (found === undefined) return setDraft(null);
      setDraft(seeded(w, found));
      await store.loadProcesses();
    } catch (cause) {
      setError(refused(cause));
    }
  };
  const remove = async (): Promise<void> => {
    try {
      await store.client.processes.remove(w, draft.id);
      setDraft(null);
      await store.loadProcesses();
      go(href.processes);
    } catch (cause) {
      setError(refused(cause));
    }
    setRemoving(false);
  };
  const duplicate = (): void => {
    const start = { name: `${draft.name} copy`.slice(0, 64), description: draft.description, steps: draftOf(process!.steps) };
    // Changes here are asked about by the guard before the copy takes the draft's place.
    if (dirty(draft)) return setError({ field: false, words: "Save or discard the changes first." });
    startNew(w, start);
    go(href.process("new"));
  };
  const set = (changed: Partial<Draft>): void => {
    setError(null);
    setDraft({ ...draft, ...changed });
  };
  const keys = draft.steps.map((one) => statusOfStep(statuses, one));
  const fieldError = error?.field === true ? error.words : null;

  return (
    <SubPage
      title={base === null ? "New process" : base.name}
      back={href.processes}
      name="Processes"
      acts={
        base !== null && writes && (
          <MoreMenu
            label="Process actions"
            items={[
              { kind: "act", label: "Duplicate", onPick: duplicate },
              ...(may && !isDefault ? ([{ kind: "line" }, { kind: "act", label: "Delete…", danger: true, onPick: () => setRemoving(true) }] satisfies MenuItem[]) : []),
            ]}
          />
        )
      }
    >
        <Stack gap="m">
          <FormGroup>
            {may && !isDefault ? (
              <FormRow label="Name" field={<Input bare label="Name" autoFocus={base === null} value={draft.name} maxLength={64} onChange={(name) => set({ name })} />} {...(fieldError !== null && { error: fieldError })} />
            ) : (
              <FormRow label="Name" value={draft.name} />
            )}
            {may ? (
              <FormRow label="Description" field={<Input bare label="Description" value={draft.description} maxLength={256} onChange={(description) => set({ description })} />} />
            ) : (
              draft.description !== "" && <FormRow label="Description" value={draft.description} />
            )}
          </FormGroup>
          {base !== null && (
            <Text role="small" tone="muted" as="p">
              {isDefault ? "Used by projects with no process of their own. " : ""}
              {projects.length === 0 ? "No project uses it." : "Used by "}
              {projects.map((project, at) => (
                <span key={project.id}>
                  {at > 0 && ", "}
                  <a href={href.project(project.id)} className="underline underline-offset-2">{project.name}</a>
                </span>
              ))}
              {!may && " You may read it and not change it."}
            </Text>
          )}
          <Steps draft={draft} may={may} words={words} onChange={(steps) => set({ steps })} />
          {error !== null && !error.field && <p role="alert"><Text role="small" tone="danger">{error.words}</Text></p>}
          {may && (
            <>
              <Foot>
                <Button wide kind="finish" busy={busy} disabled={draft.name.trim() === "" || (base !== null && !dirty(draft))} onClick={() => void save()}>{base === null ? "Create process" : "Save"}</Button>
              </Foot>
              {(base === null || dirty(draft) || stale) && (
                <FootActs
                  {...(stale && { danger: { label: "Discard mine and load the latest", onPress: () => void latest() } })}
                  cancel={{ label: base === null ? "Cancel" : "Discard", onPress: () => (setError(null), base === null ? (setDraft(null), go(href.processes)) : setDraft(seeded(w, process!))) }}
                />
              )}
            </>
          )}
        </Stack>
      {plan !== null && <MappingDialog plan={plan} into={keys} onClose={() => setPlan(null)} onApply={async (mapping) => (await send(mapping))?.words ?? null} />}
      {removing && (
        <Confirm title={`Delete ${draft.name}?`} confirm="Delete" danger onClose={() => setRemoving(false)} onConfirm={() => void remove()}>
          <Text as="p">Its instructions are lost. Tasks and statuses stay.</Text>
        </Confirm>
      )}
      <Discard guard={guard} />
    </SubPage>
  );
}

function Steps({ draft, may, words, onChange }: { draft: Draft; may: boolean; words: (ref: string) => string; onChange: (steps: DraftStep[]) => void }): ReactNode {
  const { state } = useApp();
  const statuses = useStatuses();
  const who = useWho();
  const [said, setSaid] = useState("");
  const [adding, setAdding] = useState(false);
  const adder = useRef<HTMLDivElement | null>(null);
  const steps = draft.steps;
  const refs = steps.map(refOf);
  const isDefault = draft.id === DEFAULT;
  const makes = rightsOf(state.workspace?.role).settings;
  const keys = steps.map((one) => statusOfStep(statuses, one));
  const move = (from: number, to: number): void => {
    const next = moveStep(steps, from, to);
    if (next[to] !== steps[from]) return;
    onChange(next);
    setSaid(`Moved ${words(refs[from]!)} to place ${to + 1}`);
  };
  const reorder = useReorder({
    ids: refs,
    enabled: may,
    grip: true,
    onMove: (next) => {
      const ref = carried(refs, next);
      if (ref !== undefined) move(refs.indexOf(ref), next.indexOf(ref));
    },
  });
  const nextWords = (step: DraftStep, at: number): string => {
    const handed = step.handler.type !== "none";
    const next = step.next !== "" ? step.next : handed && !step.byInstructions ? defaultNext([...keys, ...statuses], keys.map((one) => one.key), keys[at]!.key) : null;
    return [step.byInstructions ? "→ as instructed" : next === null ? "" : `→ ${words(next)}`, step.back === "" ? "" : `back to ${words(step.back)}`].filter((one) => one !== "").join(" · ");
  };
  const unused = liveStatuses(statuses).filter((one) => !steps.some((step) => step.status === one.key));
  const items: MenuItem[] = [
    ...unused.map((one): MenuItem => ({ kind: "act", label: one.name, mark: <StatusMark status={one.key} />, onPick: () => onChange(addStep(steps, blankStep(one.key))) })),
    ...(makes ? ([...(unused.length > 0 ? [{ kind: "line" as const }] : []), { kind: "act", label: "New status…", onPick: () => go(`${href.process(draft.id)}/+status`) }] satisfies MenuItem[]) : []),
  ];

  return (
    <>
      <p role="status" className="sr-only">{said}</p>
      <List label="Steps">
        {steps.map((step, at) => {
          const ref = refs[at]!;
          const movable = may && !fixedPlace(step);
          const problem = draft.base?.steps.find((one) => one.status === step.status)?.problem ?? null;
          const note = [nextWords(step, at), step.newStatus !== null ? "new status" : ""].filter((one) => one !== "").join(" · ");
          const menu: MenuItem[] = [
            ...(movable
              ? ([
                  { kind: "act", label: "Move up", disabled: at === 0 || fixedPlace(steps[at - 1]!), onPick: () => move(at, at - 1) },
                  { kind: "act", label: "Move down", disabled: at === steps.length - 1 || fixedPlace(steps[at + 1]!), onPick: () => move(at, at + 1) },
                ] satisfies MenuItem[])
              : []),
            ...(may && !isDefault && removable(step) ? ([{ kind: "line" }, { kind: "act", label: "Remove", danger: true, onPick: () => onChange(removeStep(steps, ref)) }] satisfies MenuItem[]) : []),
          ];
          return (
            <div key={ref} {...reorder.item(ref)}>
              <ListRow
                href={stepHref(draft.id, ref)}
                lead={
                  <Inline gap="2xs">
                    <Grip {...(movable && { label: `Move ${words(ref)}; arrows move it`, press: reorder.press(ref), onStep: (by: number) => move(at, at + by) })} />
                    {step.newStatus === null ? <StatusMark status={step.status} /> : <LabelDot color={step.newStatus.color} />}
                  </Inline>
                }
                title={words(ref)}
                {...((note !== "" || problem !== null) && {
                  note: (
                    <>
                      {note !== "" && <span className="block truncate">{note}</span>}
                      {problem !== null && <Text role="small" tone="danger">Needs attention</Text>}
                    </>
                  ),
                })}
                menu={menu.length > 0 ? <RowActions label={`Actions for ${words(ref)}`} items={menu} /> : <span className="absolute" />}
              >
                {step.handler.type !== "none" && (
                  <Inline gap="2xs">
                    <Runner handler={step.handler} />
                    <span className="max-w-40 truncate">{handlerWords(step.handler, who)}</span>
                  </Inline>
                )}
              </ListRow>
            </div>
          );
        })}
        {may && !isDefault && items.length > 0 && (
          <div ref={adder}>
            <FormRow kind="act" label="Add step" onPress={() => setAdding(!adding)} />
          </div>
        )}
      </List>
      {adding && <ActionMenu anchor={adder} label="Add step" items={items} onClose={() => setAdding(false)} />}
    </>
  );
}

export function StepPage({ id, step: wanted }: { id: string; step: string }): ReactNode {
  const { store, state } = useApp();
  const who = useWho();
  const { statuses, draft, guard, words, may, missing } = useEditing(id);
  const [brief, setBrief] = useState<{ of: string; text: string; failed: boolean } | null>(null);
  if (missing) return <Gone />;
  if (draft === null) return null;
  const step = draft.steps.find((one) => refOf(one) === wanted);
  const home = { back: href.process(id), name: draft.name === "" ? "Process" : draft.name };
  if (step === undefined) {
    return (
      <SubPage title="Step" {...home}>
        <Empty>This step is not here.</Empty>
        <Discard guard={guard} />
      </SubPage>
    );
  }
  const ref = wanted;
  const change = (patch: Partial<DraftStep>): void => setDraft({ ...draft, steps: draft.steps.map((one) => (refOf(one) === ref ? { ...one, ...patch } : one)) });
  const { type, id: handlerId } = step.handler;
  const named = type !== "none";
  const byAgent = type === "agent" || type === "squad";
  const canHand = handled(statusOfStep(statuses, step));
  const keys = draft.steps.map((one) => statusOfStep(statuses, one));
  const problem = draft.base?.steps.find((one) => one.status === step.status)?.problem ?? null;
  const handlers = [
    { value: "none", label: "Nobody" },
    ...state.agents.filter((one) => !one.archived).map((one) => ({ value: `agent:${one.id}`, label: one.name, adornment: <Runner handler={{ type: "agent", id: one.id }} /> })),
    ...state.squads.map((one) => ({ value: `squad:${one.id}`, label: `The squad ${one.name}`, adornment: <Runner handler={{ type: "squad", id: one.id }} /> })),
    ...state.members.filter((one) => one.role !== "guest").map((one) => ({ value: `member:${one.userId}`, label: one.name || (one.email ?? "Somebody"), adornment: <Runner handler={{ type: "member", id: one.userId }} /> })),
    { value: "project_lead", label: "The project's lead", adornment: <Icon as={UserRound} size={16} /> },
  ];
  const value = handlerId === undefined ? type : `${type}:${handlerId}`;
  const pick = (next: string): void => {
    const [kind = "none", target] = next.split(":");
    change({
      handler: { type: kind as TeamHandlerType, ...(target !== undefined && { id: target }) },
      ...(kind === "none" && { instructions: "" }),
      ...(kind !== "agent" && kind !== "squad" && { byInstructions: false }),
    });
  };
  const usual = defaultNext([...keys, ...statuses], keys.map((one) => one.key), statusOfStep(statuses, step).key);
  const others = [
    { value: "", label: usual === null ? "Not said" : `Usual (${words(usual)})` },
    ...draft.steps.filter((one) => refOf(one) !== ref).map((one) => ({ value: refOf(one), label: words(refOf(one)) })),
  ];
  const back = [{ value: "", label: "None" }, ...others.slice(1)];
  const asked = JSON.stringify(stepsInput(draft.steps));
  const show = async (): Promise<void> => {
    try {
      const projectId = draft.base?.projectIds.find((one) => state.projects.some((each) => each.id === one));
      const text = await store.client.processes.brief(draft.w, draft.id, { status: ref, steps: stepsInput(draft.steps), ...(projectId !== undefined && { projectId }) });
      setBrief({ of: asked, text, failed: false });
    } catch (cause) {
      setBrief({ of: asked, text: refusalText(cause, words), failed: true });
    }
  };
  const choose = (label: string, items: { value: string; label: string }[], held: string, set: (next: string) => void): ReactNode => {
    const chosen = items.find((one) => one.value === held)?.label ?? "";
    if (step.byInstructions) return <FormRow label={label} value="As the instructions say" />;
    if (!may) return <FormRow label={label} value={chosen} />;
    return (
      <FormRow label={label}>
        <QuietPick look="words" align="right" label={`${label} for ${words(ref)}`} items={items} value={held} onChange={set} trigger={<span className="max-w-48 truncate">{chosen}</span>} />
      </FormRow>
    );
  };
  const shownWho = named ? handlerWords(step.handler, who) : "Nobody";

  return (
    <SubPage title={words(ref)} {...home}>
        <Stack gap="m">
          {problem !== null && <Text role="small" tone="danger" as="p">{PROBLEM_WORDS[problem]}</Text>}
          {(canHand || named) && (
            <FormGroup>
              {may ? (
                <FormRow label="Who gets it">
                  <QuietPick look="words" align="right" search label={`Who gets ${words(ref)}`} items={handlers} value={value} onChange={pick} trigger={<span className="max-w-48 truncate">{shownWho}</span>} />
                </FormRow>
              ) : (
                <FormRow label="Who gets it" value={shownWho} />
              )}
            </FormGroup>
          )}
          {named && (
            <FormGroup title="What to do">
              <FormRow whole label="What to do" field={<GrowArea {...VERBATIM_FIELD} look="bare" least={4} most="none" aria-label="What to do" maxLength={8000} readOnly={!may} value={step.instructions} onChange={(event) => change({ instructions: event.target.value })} />} />
            </FormGroup>
          )}
          {named && (
            <FormGroup title="Where next">
              {byAgent && (
                <FormRow label="As the instructions say">
                  <Switch label="Where it goes next: as the instructions say" disabled={!may} on={step.byInstructions} onChange={(on) => change({ byInstructions: on, ...(on && { next: "", back: "" }) })} />
                </FormRow>
              )}
              {choose("Next", others, step.next, (next) => change({ next }))}
              {choose("Back", back, step.back, (next) => change({ back: next }))}
              <FormRow kind="act" label={brief === null ? "Show what they are told" : "Show it again"} onPress={() => void show()} />
            </FormGroup>
          )}
          {named && brief !== null && brief.of !== asked && <Text role="small" tone="muted" as="p">The steps have changed since this was made.</Text>}
          {named && brief !== null &&
            (brief.failed ? (
              <p role="alert"><Text role="small" tone="danger">{brief.text}</Text></p>
            ) : (
              <Card>
                <pre tabIndex={0} aria-label={`What a run in ${words(ref)} is told`} className="min-w-0 whitespace-pre-wrap wrap-anywhere">{brief.text}</pre>
              </Card>
            ))}
          {may && draft.id !== DEFAULT && removable(step) && (
            <FootActs
              danger={{
                label: "Remove step",
                onPress: () => {
                  setDraft({ ...draft, steps: removeStep(draft.steps, ref) });
                  go(href.process(id));
                },
              }}
            />
          )}
        </Stack>
      <Discard guard={guard} />
    </SubPage>
  );
}

/** A status that is made with the process, on the same form as any other. */
export function NewStepStatus({ id }: { id: string }): ReactNode {
  const { state } = useApp();
  const { statuses, draft, guard, may, missing } = useEditing(id);
  const [fields, setFields] = useState<StatusFields>({ name: "", description: "", category: "started", color: "gray", parking: false });
  if (missing) return <Gone />;
  if (draft === null) return null;
  const home = { back: href.process(id), name: draft.name === "" ? "Process" : draft.name };
  const name = fields.name.trim();
  const taken = [...liveStatuses(statuses).map((one) => one.name), ...draft.steps.map(refOf)].some((one) => one.toLowerCase() === name.toLowerCase());
  const add = (): void => {
    if (name === "" || taken) return;
    const made = { name, category: fields.category, color: fields.color, ...(fields.description.trim() !== "" && { description: fields.description.trim() }), ...(fields.parking && { parking: true }) };
    setDraft({ ...draft, steps: addStep(draft.steps, blankStep("", made)) });
    go(href.process(id));
  };
  const allowed = may && rightsOf(state.workspace?.role).settings;
  return (
    <SubPage title="New status" {...home}>
        {allowed ? (
          <Stack gap="s">
            <StatusForm value={fields} onChange={setFields} error={name !== "" && taken ? "There is already a status of that name." : null} />
            <Foot>
              <Button wide kind="finish" disabled={name === "" || taken} onClick={add}>Add step</Button>
            </Foot>
            <FootActs cancel={{ label: "Cancel", onPress: () => go(href.process(id)) }} />
          </Stack>
        ) : (
          <Empty>Only an owner or an admin adds a status.</Empty>
        )}
      <Discard guard={guard} />
    </SubPage>
  );
}
