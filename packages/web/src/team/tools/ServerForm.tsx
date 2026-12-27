import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button as KitButton, Dialog, DialogBody, DialogFoot, DialogHead, Foot, FootActs, Form as KitForm, FormGroup, FormRow, Input, Notice, QuietPick, Stack, Text, TextArea } from "@reemoat/ui";
import { useApp } from "../context";
import { bodyOf, dropsHeaders, formOf, KIND_WORDS, refusalWords, RUNS_HERE, untouched, type Form, type Values } from "./model";
import type { Server, ServerKind } from "./types";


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

  return (
    <KitForm onSubmit={() => void save()}>
      <Stack gap="s">
        {moved && !untouched(form, base) && (
          <Notice tone="warn" action={<KitButton kind="secondary" size="sm" onClick={theirs}>Use theirs</KitButton>}>
            Somebody else changed this server meanwhile. Saving replaces only what you changed here.
          </Notice>
        )}
        <FormGroup note="Letters, digits, - and _ in the name.">
          <FormRow label="Name" field={<Input bare verbatim label="Name" value={form.name} maxLength={40} onChange={(name) => set({ name })} />} />
          {base === null && (
            <FormRow label="Kind">
              <QuietPick label="Kind" value={form.kind} items={(["command", "remote"] as ServerKind[]).map((one) => ({ value: one, label: KIND_WORDS[one] }))} onChange={(next) => set({ kind: next })} align="right" look="words" trigger={<span>{KIND_WORDS[form.kind]}</span>} />
            </FormRow>
          )}
        </FormGroup>
        {form.kind === "command" ? (
          <>
            <FormGroup note={`${RUNS_HERE} The program alone, no shell reads it. Arguments one a line, passed as written; they are shown to who accepts, so put secrets in variables.`}>
              <FormRow label="Command" field={<Input bare verbatim mono label="Command" value={form.command} maxLength={1000} onChange={(command) => set({ command })} />} />
              <FormRow label="Arguments" field={<TextArea bare verbatim label="Arguments" rows={4} value={form.args} onChange={(args) => set({ args })} />} />
            </FormGroup>
            <Secrets what="variable" title="Environment variables" held={base?.envKeys} value={form.env} onChange={(env) => set({ env })} />
          </>
        ) : (
          <>
            <FormGroup note={base === null ? "A public https address." : "A public https address. What followed a ? is not shown: left alone it stays, and if you edit the address type it again."}>
              <FormRow label="Address" field={<Input bare verbatim mono type="url" label="Address" value={form.url} maxLength={2000} onChange={(url) => set({ url })} />} />
            </FormGroup>
            {dropsHeaders(form, base) && <Text role="small" tone="danger" as="p">This is another host, so the saved headers are dropped. Replace them to send headers there.</Text>}
            <Secrets what="header" title="Headers" held={base?.headerKeys} value={form.headers} onChange={(headers) => set({ headers })} />
          </>
        )}
        {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
        <Foot>
          <KitButton wide kind="finish" type="submit" busy={busy} disabled={form.name.trim() === "" || (base !== null && untouched(form, base))}>{base === null ? "Add" : "Save"}</KitButton>
        </Foot>
        <FootActs
          {...(base !== null && !untouched(form, base) && { cancel: { label: "Discard", onPress: theirs } })}
          {...(base === null && onCancel !== undefined && { cancel: { label: "Cancel", onPress: onCancel } })}
        />
      </Stack>
    </KitForm>
  );
}

/** Names and values that are only written: what is saved is named, and replaced whole or left. */
function Secrets({ what, title, held, value, onChange }: { what: "variable" | "header"; title: string; held: string[] | undefined; value: Values; onChange: (next: Values) => void }): ReactNode {
  const serial = useRef(0);
  const [open, setOpen] = useState<number | null>(null);
  const row = (name: string): Values["rows"][number] => ({ key: (serial.current += 1), name, value: "" });
  const edit = (key: number, patch: { name?: string; value?: string }): void => onChange({ ...value, rows: value.rows.map((one) => (one.key === key ? { ...one, ...patch } : one)) });
  const note =
    held === undefined
      ? undefined
      : held.length === 0
        ? "None are saved."
        : `Saved: ${held.join(", ")}. Their values cannot be read again. They are left as they are, or all replaced.${value.replace ? " On saving, these rows replace everything saved. With no rows, all are removed." : ""}`;
  const shown = value.rows.find((one) => one.key === open);
  return (
    <FormGroup title={title} note={note}>
      {!value.replace ? (
        <FormRow kind="act" label={(held ?? []).length === 0 ? `Add ${what}s` : "Replace them all"} onPress={() => onChange({ replace: true, rows: (held ?? []).map(row) })} />
      ) : (
        <>
          {value.rows.map((one) => (
            <FormRow key={one.key} label={one.name === "" ? `New ${what}` : one.name} value={one.value === "" ? "No value" : "••••••"} onPress={() => setOpen(one.key)} />
          ))}
          <FormRow
            kind="act"
            label={`Add a ${what}`}
            onPress={() => {
              const next = row("");
              onChange({ ...value, rows: [...value.rows, next] });
              setOpen(next.key);
            }}
          />
          {held !== undefined && <FormRow kind="act" label="Keep what is saved" onPress={() => onChange({ replace: false, rows: [] })} />}
        </>
      )}
      {shown !== undefined && (
        <Dialog title={shown.name === "" ? `New ${what}` : shown.name} width="sm" onClose={() => setOpen(null)}>
          <DialogHead />
          <DialogBody>
            <FormGroup>
              <FormRow label="Name" field={<Input bare verbatim autoFocus label={`Name of ${what}`} value={shown.name} onChange={(name) => edit(shown.key, { name })} />} />
              <FormRow label="Value" field={<Input bare verbatim type="password" autoComplete="new-password" label={`Value of ${what}`} value={shown.value} onChange={(next) => edit(shown.key, { value: next })} />} />
            </FormGroup>
          </DialogBody>
          <DialogFoot>
            <KitButton kind="danger" onClick={() => (onChange({ ...value, rows: value.rows.filter((other) => other.key !== shown.key) }), setOpen(null))}>Remove</KitButton>
            <KitButton kind="primary" onClick={() => setOpen(null)}>Done</KitButton>
          </DialogFoot>
        </Dialog>
      )}
    </FormGroup>
  );
}
