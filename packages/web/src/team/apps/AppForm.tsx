import { Button as KitButton, Foot, FootActs, Form, FormGroup, FormRow, Input, Stack, Text, TextArea } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { formReset } from "../parts";
import { useApp } from "../context";
import { useAct } from "./hooks";
import type { App } from "./types";
import { appBody, appFields, type AppFields } from "./words";
import { entered } from "../enter";

export function AppForm({ app, onSaved, onDelete }: { app: App | null; onSaved: (saved: App) => void; onDelete?: () => void }): ReactNode {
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

  const [more, setMore] = useState(false);
  const text = (label: string, key: keyof AppFields, type: "text" | "url" | "password" = "text", mono = false): ReactNode => (
    <FormRow
      label={label}
      field={key === "url" ? <TextArea bare verbatim rows={1} label={label} placeholder="https://example.com/mcp" value={fields[key]} onChange={(next) => set({ [key]: next.replace(/\s+/g, "") })} /> : <Input bare verbatim mono={mono} label={label} placeholder={key === "name" ? "Name this app…" : "Optional"} type={type} autoComplete={type === "password" ? "new-password" : "off"} value={fields[key]} onChange={(next) => set({ [key]: next })} />}
    />
  );
  const secret = app?.clientSecretSet === true ? "Set. It cannot be read again; type to replace it." : "Goes with the client id. It cannot be read again.";

  return (
    <Form onSubmit={save}>
      <div className="contents" onKeyDown={entered}>
      <Stack gap="s">
      <FormGroup note={[app !== null ? "A new address ends every connected account; people sign in again." : "", more ? `Client id only where the app does not register one by itself. ${secret}` : ""].filter((one) => one !== "").join(" ") || undefined}>
        {text("Name", "name")}
        {text("Address", "url", "url", true)}
        {more && text("Client id", "clientId", "text", true)}
        {more && text("Client secret", "clientSecret", "password", true)}
        <FormRow kind="disclosure" open={more} label="Advanced" onPress={() => setMore(!more)} />
      </FormGroup>
      {(wrong ?? error) !== null && <Text role="small" tone="danger" as="p">{wrong ?? error}</Text>}
      {(app === null || !same) && (
        <Foot>
          <KitButton wide kind="finish" type="submit" disabled={busy || fields.name.trim() === "" || fields.url.trim() === ""}>{app === null ? "Add" : "Save"}</KitButton>
        </Foot>
      )}
      <FootActs
        {...(onDelete !== undefined && { danger: { label: "Delete the app", onPress: onDelete } })}
        {...(app !== null && !same && { cancel: { label: "Undo changes", onPress: () => (setFields(appFields(app)), setWrong(null), formReset(() => setFields(fields))) } })}
      />
      </Stack>
      </div>
    </Form>
  );
}
