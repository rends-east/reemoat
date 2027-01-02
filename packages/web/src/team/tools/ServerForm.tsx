import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ApiError } from "../../http";
import { formReset } from "../parts";
import { Blocks, Button as KitButton, Foot, FootActs, Form as KitForm, FormGroup, FormRow, Grow, IconButton, Inline, Input, Notice, QuietPick, Text, TextArea } from "@reemoat/ui";
import { Trash2 } from "lucide-react";
import { useApp } from "../context";
import { bodyOf, dropsHeaders, formOf, KIND_WORDS, pastedOf, refusalWords, untouched, type Faults, type Form, type Pasted, type Values } from "./model";
import type { Server, ServerKind } from "./types";

export function ServerForm({ server, agentId, onSaved }: { server: Server | null; agentId?: string; onSaved: (saved: Server) => void }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [base, setBase] = useState(server);
  const [form, setForm] = useState<Form>(() => formOf(server));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [faults, setFaults] = useState<Faults>({});
  const serial = useRef(1000);
  const set = (patch: Partial<Form>): void => {
    setForm((held) => ({ ...held, ...patch }));
    setFaults({});
  };

  const moved = server !== null && base !== null && JSON.stringify([server.name, server.content]) !== JSON.stringify([base.name, base.content]);
  const theirs = (): void => {
    setBase(server);
    setForm(formOf(server));
    setError(null);
    setFaults({});
  };
  useEffect(() => {
    if (moved && untouched(form, base)) theirs();
  }, [server?.name, server?.content]);

  const reset = (): void => {
    setForm(formOf(null));
    setError(null);
    setFaults({});
    document.querySelector<HTMLInputElement>('input[aria-label="Name"]')?.focus();
    formReset(() => setForm(form));
  };

  const fill = (one: Pasted): void => {
    const rows = { replace: true, rows: one.values.map(([name, value]) => ({ key: (serial.current += 1), name, value })) };
    const name = /^[A-Za-z0-9_-]{1,40}$/.test(one.name) ? one.name : form.name;
    set({ name, kind: one.kind, command: one.command, args: one.args, url: one.url, ...(one.kind === "command" ? { env: rows } : { headers: rows }) });
  };

  const save = async (): Promise<void> => {
    if (busy) return;
    const read = bodyOf(form, base, agentId);
    setError(null);
    if ("error" in read) return setFaults(read.faults);
    setFaults({});
    setBusy(true);
    try {
      const saved = base === null ? await store.client.tools.create(w, read.body) : await store.client.tools.patch(w, base.id, read.body);
      setBase(saved);
      setForm(formOf(saved));
      setBusy(false);
      onSaved(saved);
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else if (ApiError.isApiError(cause) && cause.code === "name_taken") setFaults({ name: refusalWords(cause) });
      else if (ApiError.isApiError(cause) && cause.code === "address_not_allowed") setFaults({ url: refusalWords(cause) });
      else setError(refusalWords(cause));
    }
  };

  return (
    <KitForm onSubmit={() => void save()}>
      <Blocks>
        {moved && !untouched(form, base) && (
          <Notice tone="warn" action={<KitButton kind="secondary" size="sm" onClick={theirs}>Use theirs</KitButton>}>
            Somebody else changed this server meanwhile. Saving replaces only what you changed here.
          </Notice>
        )}
        {base === null && <PasteJson onPick={fill} />}
        <FormGroup>
          <FormRow label="Name" {...(faults.name !== undefined && { error: faults.name })} field={<Input bare verbatim autoFocus={base === null} label="Name" placeholder="Name this server…" value={form.name} maxLength={40} onChange={(name) => set({ name })} />} />
          {base === null && (
            <FormRow label="Kind">
              <QuietPick label="Kind" value={form.kind} items={(["command", "remote"] as ServerKind[]).map((one) => ({ value: one, label: KIND_WORDS[one] }))} onChange={(next) => set({ kind: next })} align="right" look="words" trigger={<span>{KIND_WORDS[form.kind]}</span>} />
            </FormRow>
          )}
        </FormGroup>
        {form.kind === "command" ? (
          <>
            <FormGroup>
              <FormRow label="Command" {...(faults.command !== undefined && { error: faults.command })} field={<Input bare verbatim mono label="Command" placeholder="Type the command…" value={form.command} maxLength={1000} onChange={(command) => set({ command })} />} />
            </FormGroup>
            <FormGroup title="Arguments" note="One argument a line.">
              <FormRow whole label="Arguments" field={<TextArea bare verbatim label="Arguments" placeholder="Optional" value={form.args} onChange={(args) => set({ args })} />} />
            </FormGroup>
            <Secrets what="variable" title="Environment variables" held={base?.envKeys} value={form.env} faults={faults.rows} serial={serial} onChange={(env) => set({ env })} />
          </>
        ) : (
          <>
            <FormGroup {...(base !== null && { note: "What followed a ? is not shown." })}>
              <FormRow label="Address" {...(faults.url !== undefined && { error: faults.url })} field={<Input bare verbatim mono type="url" label="Address" placeholder="https://example.com/mcp" value={form.url} maxLength={2000} onChange={(url) => set({ url })} />} />
            </FormGroup>
            {dropsHeaders(form, base) && <Text role="small" tone="danger" as="p">This is another host, so the saved headers are dropped.</Text>}
            <Secrets what="header" title="Headers" held={base?.headerKeys} value={form.headers} faults={faults.rows} serial={serial} onChange={(headers) => set({ headers })} />
          </>
        )}
        {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
        <Foot>
          <KitButton wide kind="finish" type="submit" busy={busy} disabled={base === null ? form.name.trim() === "" || (form.kind === "command" ? form.command : form.url).trim() === "" : untouched(form, base)}>{base === null ? "Add" : "Save"}</KitButton>
        </Foot>
        <FootActs
          {...(base !== null && !untouched(form, base) && { cancel: { label: "Undo changes", onPress: () => (theirs(), formReset(() => (setBase(base), setForm(form)))) } })}
          {...(base === null && JSON.stringify(form) !== JSON.stringify(formOf(null)) && { cancel: { label: "Reset", onPress: reset } })}
        />
      </Blocks>
    </KitForm>
  );
}

function PasteJson({ onPick }: { onPick: (one: Pasted) => void }): ReactNode {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [several, setSeveral] = useState<Pasted[]>([]);
  const change = (next: string): void => {
    setText(next);
    setSeveral([]);
    setError(null);
    if (next.trim() === "") return;
    const read = pastedOf(next);
    if (typeof read === "string") return setError(read);
    setText("");
    if (read.length === 1) onPick(read[0]!);
    else setSeveral(read);
  };
  return (
    <FormGroup>
      <FormRow label="Paste JSON" {...(error !== null && { error })} field={<TextArea bare verbatim label="Paste JSON" rows={1} placeholder="Optional" value={text} onChange={change} />} />
      {several.map((one) => (
        <FormRow key={one.name} kind="act" label={one.name} onPress={() => (onPick(one), setSeveral([]))} />
      ))}
    </FormGroup>
  );
}

function Secrets({ what, title, held, value, faults, serial, onChange }: { what: "variable" | "header"; title: string; held: string[] | undefined; value: Values; faults: Record<number, string> | undefined; serial: { current: number }; onChange: (next: Values) => void }): ReactNode {
  const card = useRef<HTMLDivElement | null>(null);
  const jump = useRef<number | null>(null);
  const row = (name: string): Values["rows"][number] => ({ key: (serial.current += 1), name, value: "" });
  const edit = (key: number, patch: { name?: string; value?: string }): void => onChange({ ...value, rows: value.rows.map((one) => (one.key === key ? { ...one, ...patch } : one)) });
  const add = (): void => {
    jump.current = value.rows.length * 2;
    onChange({ ...value, rows: [...value.rows, row("")] });
  };
  useEffect(() => {
    if (jump.current === null) return;
    card.current?.querySelectorAll("input")[jump.current]?.focus();
    jump.current = null;
  });
  const onward = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const all = [...(card.current?.querySelectorAll("input") ?? [])];
    const next = all[all.indexOf(event.currentTarget) + 1];
    if (next === undefined) add();
    else next.focus();
  };
  return (
    <div ref={card}>
      <FormGroup title={title}>
        {!value.replace ? (
          <>
            {(held ?? []).map((name) => (
              <FormRow key={name} label={name} value="••••••" />
            ))}
            <FormRow kind="act" label={(held ?? []).length === 0 ? `Add ${what}` : "Replace them all"} onPress={() => onChange({ replace: true, rows: (held ?? []).length === 0 ? [row("")] : (held ?? []).map(row) })} />
          </>
        ) : (
          <>
            {value.rows.map((one, at) => (
              <FormRow
                key={one.key}
                whole
                label={`${what} ${at + 1}`}
                {...(faults?.[one.key] !== undefined && { error: faults[one.key]! })}
                field={
                  <Inline gap="s">
                    <Grow>
                      <Input bare verbatim mono label={`Name of ${what} ${at + 1}`} placeholder="Name" value={one.name} onKeyDown={onward} onChange={(name) => edit(one.key, { name })} />
                    </Grow>
                    <Grow>
                      <Input bare verbatim type="password" autoComplete="new-password" label={`Value of ${what} ${at + 1}`} placeholder="Value" value={one.value} onKeyDown={onward} onChange={(next) => edit(one.key, { value: next })} />
                    </Grow>
                    <IconButton icon={Trash2} label={`Remove ${what} ${at + 1}`} size="sm" onClick={() => onChange({ ...value, rows: value.rows.filter((other) => other.key !== one.key) })} />
                  </Inline>
                }
              />
            ))}
            <FormRow kind="act" label={`Add ${what}`} onPress={add} />
            {held !== undefined && held.length > 0 && <FormRow kind="act" label="Keep what is saved" onPress={() => onChange({ replace: false, rows: [] })} />}
          </>
        )}
      </FormGroup>
    </div>
  );
}
