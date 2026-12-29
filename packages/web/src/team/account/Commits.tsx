import { useEffect, useState, type ReactNode } from "react";
import { FormGroup, FormRow, Input } from "@reemoat/ui";
import { ApiError, errorText } from "../../http.js";
import type { MySettings } from "../api";
import { useApp } from "../context.js";
import { SaveMark, SettingsGroup, type SaveState } from "../settings/kit.js";

type Key = "gitName" | "gitEmail";

const AS_MACHINE = "As on the machine";

/** Who the commits of runs started by this person are signed as; empty leaves the machine's own. */
export function Commits(): ReactNode {
  const { store } = useApp();
  const [held, setHeld] = useState<MySettings | null>(null);
  const [draft, setDraft] = useState<Partial<Record<Key, string>>>({});
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [state, setState] = useState<SaveState>("idle");
  useEffect(() => {
    let gone = false;
    store.client.mySettings().then((next) => !gone && setHeld(next), () => !gone && setErrors({ gitName: "This did not load. Open the page again." }));
    return () => void (gone = true);
  }, [store]);

  const save = async (key: Key): Promise<void> => {
    const typed = draft[key];
    if (typed === undefined || held === null) return;
    if (typed.trim() === (held[key] ?? "")) return setDraft((now) => ({ ...now, [key]: undefined }));
    setState("saving");
    try {
      setHeld(await store.client.saveMySettings({ [key]: typed.trim() === "" ? null : typed.trim() }));
      setDraft((now) => (now[key] === typed ? { ...now, [key]: undefined } : now));
      setErrors((now) => ({ ...now, [key]: undefined }));
      setState("saved");
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) return store.signedOut();
      setState("idle");
      setErrors((now) => ({ ...now, [key]: errorText(cause) }));
    }
  };

  const row = (key: Key, label: string, type: "text" | "email"): ReactNode => (
    <FormRow
      label={label}
      {...(errors[key] !== undefined && { error: errors[key] })}
      field={
        <Input
          bare
          verbatim
          type={type}
          label={label}
          placeholder={AS_MACHINE}
          disabled={held === null}
          invalid={errors[key] !== undefined}
          maxLength={key === "gitName" ? 100 : 254}
          value={draft[key] ?? held?.[key] ?? ""}
          onChange={(value) => setDraft((now) => ({ ...now, [key]: value }))}
          onBlur={() => void save(key)}
          onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && void save(key)}
        />
      }
    />
  );

  return (
    <SettingsGroup title="Commits" action={<SaveMark state={state} />}>
      <FormGroup>
        {row("gitName", "Commit name", "text")}
        {row("gitEmail", "Commit email", "email")}
      </FormGroup>
    </SettingsGroup>
  );
}
