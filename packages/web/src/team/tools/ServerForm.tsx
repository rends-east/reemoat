import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, FIELD, Icon, IconButton } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { CHECKBOX, Field } from "../../ui/kit/Field";
import { useApp } from "../context";
import { bodyOf, dropsHeaders, formOf, KIND_WORDS, refusalWords, RUNS_HERE, untouched, type Form, type Values } from "./model";
import type { Server, ServerKind } from "./types";

const INPUT = `w-full min-w-0 ${FIELD}`;

/** Makes a server, or changes `server`. What is typed as a value is held here alone and dropped once it is saved. */
export function ServerForm({ server, agentId, onSaved, onCancel }: { server: Server | null; agentId?: string; onSaved: (saved: Server) => void; onCancel?: () => void }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [base, setBase] = useState(server);
  const [form, setForm] = useState<Form>(() => formOf(server));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<Form>): void => setForm((held) => ({ ...held, ...patch }));

  const moved = server !== null && base !== null && JSON.stringify([server.name, server.content]) !== JSON.stringify([base.name, base.content]);
  const theirs = (): void => {
    setBase(server);
    setForm(formOf(server));
    setError(null);
  };
  // Keyed on what is read, not on `moved`: just after a save the read is the older of the two.
  useEffect(() => {
    if (moved && untouched(form, base)) theirs();
  }, [server?.name, server?.content]);

  const save = async (): Promise<void> => {
    if (busy) return;
    const read = bodyOf(form, base, agentId);
    if ("error" in read) return setError(read.error);
    setBusy(true);
    setError(null);
    try {
      const saved = base === null ? await store.client.tools.create(w, read.body) : await store.client.tools.patch(w, base.id, read.body);
      setBase(saved);
      setForm(formOf(saved));
      setBusy(false);
      onSaved(saved);
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(refusalWords(cause));
    }
  };

  const kind = (value: ServerKind): ReactNode => (
    <label className="flex min-h-9 items-center gap-2 text-sm">
      <input type="radio" name="server-kind" className={CHECKBOX} checked={form.kind === value} onChange={() => set({ kind: value })} />
      {KIND_WORDS[value]}
    </label>
  );

  return (
    <form
      className="flex flex-col gap-4"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {moved && !untouched(form, base) && (
        <div role="alert" className="rounded-lg border border-edge-strong p-3">
          <p className="mb-2 text-sm">Somebody else changed this server meanwhile. Saving replaces only what you changed here.</p>
          <Button size="sm" onClick={theirs}>Use theirs</Button>
        </div>
      )}
      <Field label="Name" hint="Letters, digits, - and _.">
        {({ id, describedBy }) => <input {...VERBATIM_FIELD} id={id} aria-describedby={describedBy} value={form.name} maxLength={40} onChange={(event) => set({ name: event.target.value })} className={INPUT} />}
      </Field>
      {base === null && (
        <fieldset>
          <legend className="sr-only">Kind</legend>
          {kind("command")}
          {kind("remote")}
        </fieldset>
      )}
      {form.kind === "command" ? (
        <>
          <p className="text-xs text-muted">{RUNS_HERE}</p>
          <Field label="Command" hint="The program alone. No shell reads it.">
            {({ id, describedBy }) => <input {...VERBATIM_FIELD} id={id} aria-describedby={describedBy} value={form.command} maxLength={1000} onChange={(event) => set({ command: event.target.value })} className={`${INPUT} font-mono`} />}
          </Field>
          <Field label="Arguments" hint="One a line, passed as written. They are shown to who accepts, so put secrets in variables.">
            {({ id, describedBy }) => (
              <textarea {...VERBATIM_FIELD} id={id} aria-describedby={describedBy} rows={4} value={form.args} onChange={(event) => set({ args: event.target.value })} className={`${INPUT} resize-y font-mono`} />
            )}
          </Field>
          <Secrets what="variable" title="Environment variables" held={base?.envKeys} value={form.env} onChange={(env) => set({ env })} />
        </>
      ) : (
        <>
          <Field label="Address" hint={base === null ? "A public https address." : "A public https address. What followed a ? is not shown: left alone it stays, and if you edit the address type it again."}>
            {({ id, describedBy }) => <input {...VERBATIM_FIELD} id={id} aria-describedby={describedBy} type="url" value={form.url} maxLength={2000} onChange={(event) => set({ url: event.target.value })} className={`${INPUT} font-mono`} />}
          </Field>
          {dropsHeaders(form, base) && <p role="status" className="text-xs text-danger">This is another host, so the saved headers are dropped. Replace them to send headers there.</p>}
          <Secrets what="header" title="Headers" held={base?.headerKeys} value={form.headers} onChange={(headers) => set({ headers })} />
        </>
      )}
      {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="submit" tone="primary" disabled={busy || form.name.trim() === "" || (base !== null && untouched(form, base))}>{base === null ? "Add" : "Save"}</Button>
        {base !== null && !untouched(form, base) && <Button size="sm" onClick={theirs}>Discard</Button>}
        {onCancel !== undefined && <Button size="sm" tone="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}

/** Names and values that are only written: what is saved is named, and replaced whole or left. */
function Secrets({ what, title, held, value, onChange }: { what: "variable" | "header"; title: string; held: string[] | undefined; value: Values; onChange: (next: Values) => void }): ReactNode {
  const serial = useRef(0);
  const row = (name: string): Values["rows"][number] => ({ key: (serial.current += 1), name, value: "" });
  const edit = (key: number, patch: { name?: string; value?: string }): void => onChange({ ...value, rows: value.rows.map((one) => (one.key === key ? { ...one, ...patch } : one)) });
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-sm font-medium">{title}</legend>
      {held !== undefined && (
        <p className="mb-1 text-xs text-muted wrap-anywhere">
          {held.length === 0 ? "None are saved." : `Saved: ${held.join(", ")}. Their values cannot be read again. They are left as they are, or all replaced.`}
        </p>
      )}
      {!value.replace ? (
        <Button size="sm" onClick={() => onChange({ replace: true, rows: (held ?? []).map(row) })}>{(held ?? []).length === 0 ? `Add ${what}s` : "Replace them all"}</Button>
      ) : (
        <div className="flex flex-col gap-2">
          {held !== undefined && held.length > 0 && <p role="status" className="text-xs">On saving, these rows replace everything saved. With no rows, all are removed.</p>}
          {value.rows.map((one, at) => (
            <div key={one.key} className="flex min-w-0 flex-wrap items-center gap-2">
              <input {...VERBATIM_FIELD} aria-label={`Name of ${what} ${at + 1}`} placeholder="Name" value={one.name} onChange={(event) => edit(one.key, { name: event.target.value })} className={`min-w-0 flex-1 basis-32 font-mono ${FIELD}`} />
              <input
                {...VERBATIM_FIELD}
                type="password"
                autoComplete="new-password"
                aria-label={`Value of ${what} ${at + 1}`}
                placeholder="Value"
                value={one.value}
                onChange={(event) => edit(one.key, { value: event.target.value })}
                className={`min-w-0 flex-1 basis-32 ${FIELD}`}
              />
              <IconButton icon={X} label={`Remove ${what} ${at + 1}`} size="sm" onClick={() => onChange({ ...value, rows: value.rows.filter((other) => other.key !== one.key) })} />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => onChange({ ...value, rows: [...value.rows, row("")] })}>
              <Icon as={Plus} size={13} />
              Add a {what}
            </Button>
            {held !== undefined && <Button size="sm" tone="ghost" onClick={() => onChange({ replace: false, rows: [] })}>Leave what is saved</Button>}
          </div>
        </div>
      )}
    </fieldset>
  );
}
