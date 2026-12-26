import { useState, type ReactNode } from "react";
import { Button, FIELD } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Field } from "../../ui/kit/Field";
import { useApp } from "../context";
import { useAct } from "./hooks";
import type { App } from "./types";
import { appBody, appFields, type AppFields } from "./words";

const INPUT = `w-full min-w-0 ${FIELD}`;

/** Makes an app, or changes `app`. The secret is only written and is dropped once saved. */
export function AppForm({ app, onSaved, onCancel }: { app: App | null; onSaved: (saved: App) => void; onCancel?: () => void }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [fields, setFields] = useState<AppFields>(() => appFields(app));
  const [wrong, setWrong] = useState<string | null>(null);
  const { busy, error, act } = useAct();
  const set = (patch: Partial<AppFields>): void => setFields((held) => ({ ...held, ...patch }));
  const same = JSON.stringify(fields) === JSON.stringify(appFields(app));

  const save = (): void => {
    const read = appBody(fields, app);
    setWrong("error" in read ? read.error : null);
    if ("error" in read || busy) return;
    void act(async () => {
      const saved = app === null ? await store.client.apps.create(w, read.body) : await store.client.apps.patch(w, app.id, read.body);
      setFields(appFields(saved));
      onSaved(saved);
    });
  };

  const text = (label: string, key: keyof AppFields, hint: string, type = "text"): ReactNode => (
    <Field label={label} hint={hint}>
      {({ id, describedBy }) => (
        <input
          {...VERBATIM_FIELD}
          id={id}
          aria-describedby={describedBy}
          type={type}
          autoComplete={type === "password" ? "new-password" : "off"}
          value={fields[key]}
          onChange={(event) => set({ [key]: event.target.value })}
          className={key === "name" ? INPUT : `${INPUT} font-mono`}
        />
      )}
    </Field>
  );

  return (
    <form
      className="flex flex-col gap-4"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      {text("Name", "name", "Letters, digits, - and _.")}
      {text("Address", "url", "The app's public https address for tools.", "url")}
      <details>
        <summary className="tap text-sm text-muted">Advanced</summary>
        <div className="mt-3 flex flex-col gap-4">
          {text("Client id", "clientId", "Only where the app does not register one by itself.")}
          {text("Client secret", "clientSecret", app?.clientSecretSet === true ? "Set. It cannot be read again; type to replace it." : "Goes with the client id. It cannot be read again.", "password")}
        </div>
      </details>
      {app !== null && <p className="text-xs text-muted">A new address ends every connected account; people sign in again.</p>}
      {(wrong ?? error) !== null && <p role="alert" className="text-xs text-danger">{wrong ?? error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="submit" tone="primary" disabled={busy || (app !== null && same)}>{app === null ? "Add" : "Save"}</Button>
        {app !== null && !same && <Button size="sm" onClick={() => (setFields(appFields(app)), setWrong(null))}>Discard</Button>}
        {onCancel !== undefined && <Button size="sm" tone="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
