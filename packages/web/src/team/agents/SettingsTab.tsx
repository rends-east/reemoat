import { ImageUp, Trash2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, Icon } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Field } from "../../ui/kit/Field";
import { useApp } from "../context";
import type { AgentDetail } from "../types";
import { AREA, LimitFields, ModelFields, StarterFields, WhereFields, WhoFields } from "./AgentFields";
import { AGENT_REFUSALS, changedOf, fieldsOf, fieldsProblem, mayOf, patchOf, WHY_OWNER, type Fields } from "./model";

const IMAGE_BYTES = 256 * 1024;

export interface Edits {
  edits: Partial<Fields>;
  setEdits: (edits: Partial<Fields>) => void;
}

interface Props extends Edits {
  agent: AgentDetail;
  onSaved: (agent: AgentDetail) => void;
}

/** What was typed, over the agent as it is read now: what nobody touched here follows the server. */
function useForm({ agent, edits, setEdits, onSaved }: Props) {
  const { store, state } = useApp();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saved = fieldsOf(agent);
  const fields: Fields = { ...saved, ...edits };
  const change = (patch: Partial<Fields>): void => {
    // A new runtime has models of its own, as the server holds too.
    const cleared = patch.harness !== undefined && patch.harness !== fields.harness ? { model: "", effort: "" } : {};
    setEdits({ ...edits, ...cleared, ...patch });
  };
  const problem = fieldsProblem(fields);
  const dirty = changedOf(saved, edits).length > 0;
  const save = async (): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined || problem !== null) return;
    setBusy(true);
    setError(null);
    try {
      onSaved(await store.client.agent.patch(w, agent.id, patchOf(saved, edits)));
      setEdits({});
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError((ApiError.isApiError(cause) ? AGENT_REFUSALS[cause.code] : undefined) ?? errorText(cause));
    }
    setBusy(false);
  };
  const bar = (
    <>
      {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
      {dirty && (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" tone="primary" disabled={problem !== null || busy}>Save</Button>
          <Button tone="ghost" onClick={() => setEdits({})}>Discard changes</Button>
          {problem !== null && <span className="text-xs text-danger">{problem}</span>}
        </div>
      )}
    </>
  );
  return { fields, change, save, bar };
}

function Form({ save, children }: { save: () => Promise<void>; children: ReactNode }): ReactNode {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      className="flex flex-col gap-3"
    >
      {children}
    </form>
  );
}

export function SettingsTab(props: Props): ReactNode {
  const may = mayOf(props.agent);
  const { fields, change, save, bar } = useForm(props);
  return (
    <Form save={save}>
      {!may.edit && <p className="text-xs text-muted">Only its owner, or an owner or admin of the workspace, changes this agent.</p>}
      <WhoFields fields={fields} may={may.edit} onChange={change} />
      {may.edit && <Image agent={props.agent} />}
      {!may.secrets && <p className="text-xs text-muted">Machine, runtime, folder and mode: {WHY_OWNER.toLowerCase()}</p>}
      <div data-where="" className="flex flex-col gap-3">
        <WhereFields fields={fields} may={may.secrets} onChange={change} />
      </div>
      <ModelFields fields={fields} may={may.edit} onChange={change} />
      <LimitFields fields={fields} may={may.edit} onChange={change} />
      <StarterFields fields={fields} may={may.edit} onChange={change} />
      {bar}
    </Form>
  );
}

export function InstructionsTab(props: Props): ReactNode {
  const may = mayOf(props.agent);
  const { fields, change, save, bar } = useForm(props);
  return (
    <Form save={save}>
      <Field label="Instructions" hint="Given to the agent with every run.">
        {({ id, describedBy }) => (
          <textarea id={id} aria-describedby={describedBy} {...VERBATIM_FIELD} readOnly={!may.edit} maxLength={16_000} rows={14} value={fields.instructions} onChange={(event) => change({ instructions: event.target.value })} className={AREA} />
        )}
      </Field>
      {bar}
    </Form>
  );
}

function Image({ agent }: { agent: AgentDetail }): ReactNode {
  const { store } = useApp();
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const has = agent.avatar != null && "image" in agent.avatar;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button onClick={() => picker.current?.click()}>
        <Icon as={ImageUp} size={14} />
        {has ? "Change image" : "Upload an image"}
      </Button>
      <input
        ref={picker}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file === undefined) return;
          if (file.size > IMAGE_BYTES) return setError("An avatar is at most 256 KiB.");
          setError(null);
          void store.act((w) => store.client.agent.putAvatar(w, agent.id, file));
        }}
      />
      {has && (
        <Button tone="ghost" onClick={() => void store.act((w) => store.client.agent.deleteAvatar(w, agent.id))}>
          <Icon as={Trash2} size={13} />
          Remove image
        </Button>
      )}
      {error !== null && <span role="alert" className="text-xs text-danger">{error}</span>}
    </div>
  );
}
