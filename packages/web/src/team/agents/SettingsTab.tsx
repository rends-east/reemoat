import { useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button as KitButton, Foot, FootActs, Form as KitForm, FormGroup, FormRow, Stack, Text, TextArea } from "@reemoat/ui";
import { useApp } from "../context";
import type { AgentDetail } from "../types";
import { AgentRows } from "./AgentFields";
import { AvatarFace, AvatarPicker } from "./AvatarPicker";
import { AGENT_REFUSALS, changedOf, fieldsOf, fieldsProblem, mayOf, mayWrite, patchOf, type Fields } from "./model";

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
      {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
      {dirty && (
        <>
          <Foot>
            <KitButton wide kind="finish" type="submit" busy={busy} disabled={problem !== null}>Save</KitButton>
          </Foot>
          <FootActs cancel={{ label: "Discard", onPress: () => setEdits({}) }} />
        </>
      )}
    </>
  );
  return { fields, change, save, bar };
}

function Form({ save, children }: { save: () => Promise<void>; children: ReactNode }): ReactNode {
  return <KitForm onSubmit={() => void save()}>{children}</KitForm>;
}

export function SettingsTab(props: Props): ReactNode {
  const may = mayOf(props.agent);
  const { fields, change, save, bar } = useForm(props);
  return (
    <Form save={save}>
      <Stack gap="s">
        {!may.edit && <Text role="small" tone="muted" as="p">Only its owner, or an owner or admin of the workspace, changes this agent.</Text>}
        <FormGroup>
          <FormRow label="Picture"><Picture agent={props.agent} fields={fields} may={may.edit} onChange={change} /></FormRow>
        </FormGroup>
        <AgentRows fields={fields} may={may.edit} words={mayWrite(may)} secrets={may.secrets} onChange={change} />
        {bar}
      </Stack>
    </Form>
  );
}

export function InstructionsTab(props: Props): ReactNode {
  const words = mayWrite(mayOf(props.agent));
  const { fields, change, save, bar } = useForm(props);
  return (
    <Form save={save}>
      <Stack gap="s">
        <FormGroup note="Given to the agent with every run.">
          {words ? (
            <FormRow whole label="Instructions" field={<TextArea bare verbatim label="Instructions" maxLength={16_000} rows={14} value={fields.instructions} onChange={(instructions) => change({ instructions })} />} />
          ) : (
            <FormRow label={fields.instructions === "" ? <Text tone="muted">None written.</Text> : <Text wrap><span className="whitespace-pre-wrap">{fields.instructions}</span></Text>} />
          )}
        </FormGroup>
        {bar}
      </Stack>
    </Form>
  );
}

/** The same picker as the maker's: an emoji waits for Save with the rest, a picture is sent at once. */
function Picture({ agent, fields, may, onChange }: { agent: AgentDetail; fields: Fields; may: boolean; onChange: (patch: Partial<Fields>) => void }): ReactNode {
  const { store } = useApp();
  const image = agent.avatar != null && "image" in agent.avatar ? agent.avatar : null;
  const shown = { ...agent, avatar: fields.emoji !== "" ? { emoji: fields.emoji } : image };
  return (
    <div className="flex items-center gap-3">
        <AvatarPicker
          align="left"
          disabled={!may}
          has={fields.emoji !== "" || image !== null}
          face={<AvatarFace agent={shown} upload={null} size={40} />}
          onEmoji={(emoji) => onChange({ emoji })}
          onImage={(file) => void store.act((w) => store.client.agent.putAvatar(w, agent.id, file))}
          onRemove={() => {
            onChange({ emoji: "" });
            if (image !== null) void store.act((w) => store.client.agent.deleteAvatar(w, agent.id));
          }}
        />
    </div>
  );
}
