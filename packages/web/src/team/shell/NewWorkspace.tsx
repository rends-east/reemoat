import { Button as KitButton } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { FIELD } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { FIELD_LABEL } from "../../ui/kit/Field";
import { useApp } from "../context";
import { creationWords, workspaceField, type WorkspaceField as Field } from "../join/refusals";
import { Modal } from "../parts";

const suggested = (name: string): string => name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);

export function WorkspaceForm({ onDone }: { onDone: () => void }): ReactNode {
  const { store } = useApp();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [prefix, setPrefix] = useState("");
  const [error, setError] = useState<{ field: Field; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    if (name.trim() === "" || busy) return;
    setBusy(true);
    setError(null);
    try {
      await store.createWorkspace({ name: name.trim(), ...(slug.trim() !== "" && { slug: slug.trim() }), ...(prefix.trim() !== "" && { prefix: prefix.trim() }) });
      onDone();
    } catch (cause) {
      setError({ field: workspaceField(ApiError.isApiError(cause) ? cause.code : ""), text: creationWords(ApiError.isApiError(cause) ? cause.code : "") ?? errorText(cause) });
    } finally {
      setBusy(false);
    }
  };

  const field = (id: Field, label: string, value: string, set: (next: string) => void, placeholder: string, hint: string, max: number): ReactNode => (
    <div>
      <label htmlFor={`workspace-${id}`} className={FIELD_LABEL}>
        {label}
      </label>
      <input
        {...(id === "name" ? {} : VERBATIM_FIELD)}
        id={`workspace-${id}`}
        value={value}
        maxLength={max}
        onChange={(event) => set(event.target.value)}
        placeholder={placeholder}
        aria-invalid={error?.field === id}
        className={`mt-1 w-full ${FIELD}`}
      />
      {error?.field === id ? (
        <p role="alert" className="mt-1 text-xs text-danger">{error.text}</p>
      ) : (
        hint !== "" && <p className="mt-1 text-xs text-faint">{hint}</p>
      )}
    </div>
  );

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {field("name", "Name", name, setName, "Workspace name", "", 80)}
      {field("slug", "Address", slug, (next) => setSlug(next.toLowerCase()), suggested(name) || "made from the name", "It appears in links and cannot be changed later.", 48)}
      {field("prefix", "Task prefix", prefix, (next) => setPrefix(next.toUpperCase()), (suggested(name).replaceAll("-", "").slice(0, 4) || "WS").toUpperCase(), "Tasks are numbered like PREFIX-1.", 10)}
      <KitButton wide kind="finish" type="submit" disabled={name.trim() === ""} busy={busy}>Create workspace</KitButton>
    </form>
  );
}

export function NewWorkspace({ onClose }: { onClose: () => void }): ReactNode {
  return (
    <Modal title="New workspace" onClose={onClose}>
      <WorkspaceForm onDone={onClose} />
    </Modal>
  );
}
