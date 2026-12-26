import { useEffect, useMemo, useState, type ReactNode } from "react";
import { elicitationAnswer, elicitationForm, displacedBy, type DraftValue, type ElicitationDraft, type ElicitationForm, type RenderField } from "../../elicitation";
import { errorText } from "../../http";
import { optionLabel, permissionButtons, permissionContext, permissionHeadline, permissionLayout, truncationNotice } from "../../permission";
import { CHECKBOX } from "../../ui/kit/Field";
import { AskAction, AskCard } from "../../ui/AskCard";
import { Spinner } from "../../ui/bits";
import { DiffView } from "../../ui/DiffView";
import { Markdown } from "../../ui/Markdown";
import { toast } from "../../ui/Toast";
import { drawnText } from "../../ui/Verbatim";
import { VERBATIM_FIELD } from "../../ui/composing";
import type { PendingElicitationSnapshot, PendingPermissionSnapshot, StoredEvent } from "../../wire";
import type { SessionConnection } from "./connection";

/** One answer at a time; a refusal is said and the card stays. */
function useAnswering(): { busy: string | null; run: (mark: string, work: () => Promise<void>) => void } {
  const [busy, setBusy] = useState<string | null>(null);
  const run = (mark: string, work: () => Promise<void>): void => {
    if (busy !== null) return;
    setBusy(mark);
    void work()
      .catch((error: unknown) => toast("error", errorText(error)))
      .finally(() => setBusy(null));
  };
  return { busy, run };
}

const block = "max-h-48 overflow-auto rounded-md bg-raised/60 px-2 py-1.5 font-mono text-2xs leading-snug whitespace-pre-wrap wrap-anywhere";

export function PermissionAsk({ connection, pending, events, agent }: { connection: SessionConnection; pending: PendingPermissionSnapshot; events: readonly StoredEvent[]; agent: string }): ReactNode {
  const { busy, run } = useAnswering();
  const context = useMemo(() => permissionContext(pending, events), [pending, events]);
  const buttons = permissionButtons(pending.options);
  const notice = truncationNotice(context, false);
  const shown = [context.command, context.command === null ? context.target : null, context.body, context.command === null ? context.rawInput : null].filter((one): one is string => one !== null && one !== "");
  return (
    <AskCard
      inline
      title={drawnText(permissionHeadline(agent, pending.title, context))}
      agent={agent}
      collapsed={false}
      onToggle={() => {}}
      more={0}
      busy={busy !== null}
      layout={permissionLayout(pending.options)}
      dismissLabel="Cancel this request"
      dismissBusy={busy === ""}
      onDismiss={() => run("", () => connection.answerPermission(pending.permissionId, { cancel: true }))}
      options={buttons.order.map((option, index) => ({
        id: option.optionId,
        label: optionLabel(pending.options, option, context.plan !== null),
        leading: index < buttons.leading,
        primary: option.optionId === buttons.primaryId,
        busy: busy === option.optionId,
        onPick: () => run(option.optionId, () => connection.answerPermission(pending.permissionId, { optionId: option.optionId })),
      }))}
      context={
        <div className="flex min-w-0 flex-col gap-2 text-xs">
          {context.plan !== null && <Markdown text={context.plan} finished />}
          {context.plan === null && shown.map((text, index) => <pre key={index} className={block}>{drawnText(text)}</pre>)}
          {context.text.map((text, index) => <p key={index} className="wrap-anywhere">{drawnText(text)}</p>)}
          {context.diffs.map((change, index) => <DiffView key={`${change.path}-${index}`} change={change} />)}
          {context.diffs.length === 0 && context.locations.map((path) => <p key={path} className="font-mono text-2xs wrap-anywhere">{path}</p>)}
          {context.unavailable && <p className="text-muted">The machine sent no details of this request.</p>}
          {notice !== null && <p className="text-muted">{notice}</p>}
        </div>
      }
    />
  );
}

const field = "w-full min-w-0 rounded-md border border-edge-strong bg-surface px-2 py-1.5 text-sm text-fg";

function Field({ one, value, set }: { one: RenderField; value: DraftValue | undefined; set: (value: DraftValue) => void }): ReactNode {
  const kind = one.kind;
  const legend = (
    <span className="text-xs font-medium wrap-anywhere">
      {one.label}
      {one.required && <span className="text-faint"> (needed)</span>}
      {one.hint !== null && <span className="block font-normal text-muted">{one.hint}</span>}
    </span>
  );
  if (kind.k === "select" || kind.k === "multiselect") {
    const many = kind.k === "multiselect";
    const picked = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
    return (
      <fieldset className="flex min-w-0 flex-col gap-1">
        <legend className="mb-1">{legend}</legend>
        {kind.options.map((option) => (
          <label key={option.value} className="tap flex min-h-9 items-start gap-2 rounded-md border border-edge px-2 py-1.5 text-sm hover:bg-raised">
            <input
              type={many ? "checkbox" : "radio"}
              name={one.key}
              className={many ? `mt-1 ${CHECKBOX}` : "mt-1"}
              checked={picked.includes(option.value)}
              onChange={(event) => set(!many ? option.value : event.target.checked ? [...picked, option.value] : picked.filter((v) => v !== option.value))}
            />
            <span className="min-w-0 wrap-anywhere">
              {option.label}
              {option.description !== null && <span className="block text-xs text-muted">{option.description}</span>}
            </span>
          </label>
        ))}
      </fieldset>
    );
  }
  if (kind.k === "boolean") {
    return (
      <label className="flex min-h-9 items-center gap-2">
        <input type="checkbox" className={CHECKBOX} checked={value === true} onChange={(event) => set(event.target.checked)} />
        {legend}
      </label>
    );
  }
  const text = typeof value === "string" ? value : "";
  return (
    <label className="flex min-w-0 flex-col gap-1">
      {legend}
      {kind.k === "text" && kind.multiline ? (
        <textarea {...VERBATIM_FIELD} rows={kind.rows} value={text} onChange={(event) => set(event.target.value)} className={field} />
      ) : (
        <input {...VERBATIM_FIELD} inputMode={kind.k === "number" ? "decimal" : undefined} value={text} onChange={(event) => set(event.target.value)} className={field} />
      )}
    </label>
  );
}

export function QuestionAsk({ connection, pending, agent }: { connection: SessionConnection; pending: PendingElicitationSnapshot; agent: string }): ReactNode {
  const { busy, run } = useAnswering();
  const [form, setForm] = useState<ElicitationForm | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [draft, setDraft] = useState<ElicitationDraft>({});
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(null);
    connection
      .questionFields(pending.elicitationId)
      .then((fields) => live && setForm(elicitationForm(pending, fields)))
      .catch((error: unknown) => live && setFailed(errorText(error)));
    return () => {
      live = false;
    };
  }, [connection, pending.elicitationId, asked]);
  const answer = form === null ? null : elicitationAnswer(form, draft);
  const set = (key: string, value: DraftValue): void => {
    const next: Record<string, DraftValue> = { ...draft, [key]: value };
    // Writing your own answer clears the pick it replaces.
    if (form !== null && value !== "") for (const other of displacedBy(form, key)) next[other] = "";
    setDraft(next);
  };
  const problem = answer?.problems.find((one) => draft[one.key] !== undefined);
  return (
    <AskCard
      inline
      title={drawnText(pending.message)}
      agent={agent}
      collapsed={false}
      onToggle={() => {}}
      more={0}
      busy={busy !== null}
      options={[]}
      dismissLabel="Cancel the question"
      dismissBusy={busy === "cancel"}
      onDismiss={() => run("cancel", () => connection.answerQuestion(pending.elicitationId, { cancel: true }))}
      extra={
        failed !== null ? (
          <p role="alert" className="text-xs text-danger">
            {failed}{" "}
            <button type="button" className="underline" onClick={() => setAsked(asked + 1)}>Try again</button>
          </p>
        ) : form === null ? (
          <Spinner />
        ) : (
          <div className="flex min-w-0 flex-col gap-3">
            {form.fields.map((one) => (
              <Field key={one.key} one={one} value={draft[one.key] ?? one.fallback} set={(value) => set(one.key, value)} />
            ))}
            {problem !== undefined && <p role="alert" className="text-xs text-danger">{problem.reason}</p>}
          </div>
        )
      }
      actions={
        <div className="flex flex-1 flex-wrap justify-end gap-2">
          <AskAction disabled={busy !== null} busy={busy === "decline"} onClick={() => run("decline", () => connection.answerQuestion(pending.elicitationId, { decline: true }))}>Skip</AskAction>
          <AskAction tone="primary" disabled={busy !== null || answer?.canSubmit !== true} busy={busy === "send"} onClick={() => answer !== null && run("send", () => connection.answerQuestion(pending.elicitationId, { content: answer.content }))}>
            Answer
          </AskAction>
        </div>
      }
    />
  );
}
