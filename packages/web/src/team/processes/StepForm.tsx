import { ActionMenu, Card, FormGroup, FormRow, GrowArea, QuietPick, Switch, Text, type MenuItem } from "@reemoat/ui";
import type { TeamHandlerType } from "@reemoat/protocol";
import { UserRound } from "lucide-react";
import { useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Icon } from "../../ui/bits";
import { useApp } from "../context";
import { StatusMark, useStatuses } from "../parts";
import { Runner } from "./HandlerMark";
import { useWho } from "./hooks";
import { defaultNext, handled, handlerWords, PROBLEM_WORDS, problemWords, refOf, refusalText, statusOfStep, stepsInput, type DraftStep } from "./model";

const WRITTEN = 8000;

/** One step's fields, as the settings' page and the project's pane both draw them. */
export function StepForm({ w, processId, projectId, steps, wanted, problem, may, words, onChange }: {
  w: string;
  /** A process's id, or `new`. */
  processId: string;
  /** The project the preview is told of. */
  projectId: string | undefined;
  steps: readonly DraftStep[];
  wanted: string;
  problem: keyof typeof PROBLEM_WORDS | null;
  may: boolean;
  words: (ref: string) => string;
  onChange: (patch: Partial<DraftStep>) => void;
}): ReactNode {
  const { store, state } = useApp();
  const who = useWho();
  const statuses = useStatuses();
  const [brief, setBrief] = useState<{ of: string; text: string; failed: boolean } | null>(null);
  const [insert, setInsert] = useState<{ from: number; to: number } | null>(null);
  const area = useRef<HTMLTextAreaElement | null>(null);
  const adder = useRef<HTMLDivElement | null>(null);
  const step = steps.find((one) => refOf(one) === wanted);
  if (step === undefined) return null;
  const ref = wanted;
  const { type, id: handlerId } = step.handler;
  const named = type !== "none";
  const byAgent = type === "agent" || type === "squad";
  const canHand = handled(statusOfStep(statuses, step));
  const keys = steps.map((one) => statusOfStep(statuses, one));
  const handlers = [
    { value: "none", label: "Nobody" },
    ...state.agents.filter((one) => !one.archived).map((one) => ({ value: `agent:${one.id}`, label: one.name, adornment: <Runner handler={{ type: "agent", id: one.id }} /> })),
    ...state.squads.map((one) => ({ value: `squad:${one.id}`, label: one.name, adornment: <Runner handler={{ type: "squad", id: one.id }} /> })),
    ...state.members.filter((one) => one.role !== "guest").map((one) => ({ value: `member:${one.userId}`, label: one.name || (one.email ?? "Somebody"), adornment: <Runner handler={{ type: "member", id: one.userId }} /> })),
    { value: "project_lead", label: "The project's lead", adornment: <Icon as={UserRound} size={16} /> },
  ];
  const value = handlerId === undefined ? type : `${type}:${handlerId}`;
  const pick = (next: string): void => {
    const [kind = "none", target] = next.split(":");
    onChange({
      handler: { type: kind as TeamHandlerType, ...(target !== undefined && { id: target }) },
      ...(kind === "none" && { instructions: "" }),
      ...(kind !== "agent" && kind !== "squad" && { byInstructions: false }),
    });
  };
  const usual = defaultNext([...keys, ...statuses], keys.map((one) => one.key), statusOfStep(statuses, step).key);
  const others = [
    { value: "", label: usual === null ? "Not said" : `Usual (${words(usual)})` },
    ...steps.filter((one) => refOf(one) !== ref).map((one) => ({ value: refOf(one), label: words(refOf(one)) })),
  ];
  const back = [{ value: "", label: "None" }, ...others.slice(1)];
  const asked = JSON.stringify(stepsInput(steps));
  const show = async (): Promise<void> => {
    try {
      const text = await store.client.processes.brief(w, processId, { status: ref, steps: stepsInput(steps), ...(projectId !== undefined && { projectId }) });
      setBrief({ of: asked, text, failed: false });
    } catch (cause) {
      setBrief({ of: asked, text: refusalText(cause, words), failed: true });
    }
  };
  const typed = (event: ChangeEvent<HTMLTextAreaElement>): void => {
    const next = event.target.value;
    const at = event.target.selectionStart;
    onChange({ instructions: next });
    if (next.length === step.instructions.length + 1 && next[at - 1] === "#" && (at === 1 || /\s/.test(next[at - 2] ?? ""))) setInsert({ from: at - 1, to: at });
  };
  const mention = (key: string): void => {
    const { from, to } = insert!;
    const said = `mention://status/${key}`;
    onChange({ instructions: `${step.instructions.slice(0, from)}${said}${step.instructions.slice(to)}`.slice(0, WRITTEN) });
    setTimeout(() => {
      area.current?.focus();
      area.current?.setSelectionRange(from + said.length, from + said.length);
    });
  };
  // A status still to be made has no key to point at yet.
  const items: MenuItem[] = steps.filter((one) => one.newStatus === null).map((one) => ({ kind: "act", label: words(one.status), mark: <StatusMark status={one.status} />, onPick: () => mention(one.status) }));
  const choose = (label: string, list: { value: string; label: string }[], held: string, set: (next: string) => void): ReactNode => {
    const chosen = list.find((one) => one.value === held)?.label ?? "";
    if (step.byInstructions) return <FormRow label={label} value="As the instructions say" />;
    if (!may) return <FormRow label={label} value={chosen} />;
    return (
      <FormRow label={label}>
        <QuietPick look="words" align="right" label={`${label} for ${words(ref)}`} items={list} value={held} onChange={set} trigger={<span className="max-w-48 truncate">{chosen}</span>} />
      </FormRow>
    );
  };
  const shownWho = named ? handlerWords(step.handler, who) : "Nobody";

  return (
    <>
      {problem !== null && <Text role="small" tone={problem === "not_open_to_all" ? "muted" : "danger"} as="p">{problemWords(problem, step.handler.type === "agent" ? (state.agents.find((one) => one.id === handlerId)?.name ?? null) : null)}</Text>}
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
          <FormRow whole label="What to do" field={<GrowArea {...VERBATIM_FIELD} ref={area} look="bare" least={4} most="none" aria-label="What to do" maxLength={WRITTEN} readOnly={!may} value={step.instructions} onChange={typed} />} />
          {may && (
            <div ref={adder}>
              <FormRow
                kind="act"
                label="# Step"
                marker={false}
                onPress={() => {
                  const at = area.current?.selectionStart ?? step.instructions.length;
                  setInsert({ from: at, to: area.current?.selectionEnd ?? at });
                }}
              />
            </div>
          )}
        </FormGroup>
      )}
      {insert !== null && <ActionMenu anchor={adder} label="Steps" items={items} onClose={() => setInsert(null)} />}
      {named && (
        <FormGroup title="Where next">
          {byAgent && (
            <FormRow label="As the instructions say">
              <Switch label="Where it goes next: as the instructions say" disabled={!may} on={step.byInstructions} onChange={(on) => onChange({ byInstructions: on, ...(on && { next: "", back: "" }) })} />
            </FormRow>
          )}
          {choose("Next", others, step.next, (next) => onChange({ next }))}
          {choose("Back", back, step.back, (next) => onChange({ back: next }))}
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
    </>
  );
}
