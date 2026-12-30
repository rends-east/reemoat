import type { ReactNode } from "react";
import { Button, FormGroup, FormRow, QuietPick, Stack, Text, TextArea } from "@reemoat/ui";
import type { Agent } from "../../types";
import { CHOICES, EffortRow, PeoplePick, StarterRows, useModels } from "../AgentFields";
import { AvatarFace, AvatarPicker } from "../AvatarPicker";
import type { Extra } from "../extras";
import type { AccessChoice, Fields } from "../model";
import type { DraftKey } from "../builder";
import { SkillPick } from "./SkillPick";
import type { AboutProblems, Draft } from "./steps";

export interface Offered {
  words: string;
  onUse: () => void;
  onKeep: () => void;
}

const DESCRIPTION_MAX = 255;

/** Model by its name out of the machine's list, or as typed. */
function ModelSearch({ fields, onChange }: { fields: Fields; onChange: (patch: Partial<Fields>) => void }): ReactNode {
  const models = useModels(fields.machineId, fields.harness) ?? [];
  const known = [{ value: "", label: "Default" }, ...models.map((one) => ({ value: one.id, label: one.name }))];
  const items = known.some((one) => one.value === fields.model) ? known : [...known, { value: fields.model, label: fields.model }];
  return (
    <FormRow label="Model">
      <QuietPick
        label="Model"
        search
        takesTyped
        value={fields.model}
        items={items}
        onChange={(model) => onChange({ model: model.slice(0, 200) })}
        look="words"
        align="right"
        trigger={<span className="truncate">{items.find((one) => one.value === fields.model)?.label ?? fields.model}</span>}
      />
    </FormRow>
  );
}

/** What the chat proposes for a field a person is writing in: it waits to be taken. */
function Waits({ offered }: { offered: Offered | undefined }): ReactNode {
  if (offered === undefined) return null;
  return (
    <FormRow label={<Text role="small" tone="muted" truncate>{offered.words}</Text>}>
      <Button kind="secondary" size="sm" onClick={offered.onUse}>Use it</Button>
      <Button kind="quiet" size="sm" onClick={offered.onKeep}>Keep mine</Button>
    </FormRow>
  );
}

export function AgentForm({
  draft,
  face,
  has,
  problems,
  nameError,
  tried,
  extras = [],
  source = null,
  waiting = {},
  autoFocus = false,
  onFields,
  onWho,
  onSkills,
  onApproved,
  onEmoji,
  onImage,
  onRemove,
}: {
  draft: Draft;
  face: Agent;
  has: boolean;
  problems: AboutProblems;
  nameError: string | null;
  tried: boolean;
  extras?: readonly Extra[];
  source?: { name: string; argsLeft: boolean } | null;
  waiting?: Partial<Record<DraftKey, Offered>>;
  autoFocus?: boolean;
  onFields: (patch: Partial<Fields>) => void;
  onWho: (who: { choice: AccessChoice; people: string[] }) => void;
  onSkills: (skills: string[]) => void;
  onApproved?: (approved: string[]) => void;
  onEmoji: (emoji: string) => void;
  onImage: (file: File) => void;
  onRemove: () => void;
}): ReactNode {
  const { fields, who, approved, upload, skills } = draft;
  const name = nameError ?? (tried ? (problems.name ?? null) : null);
  const bad = tried && problems.who !== undefined;
  const along = extras.filter((one) => !one.asks);
  const asked = extras.filter((one) => one.asks);
  return (
    <Stack gap="s">
      <FormGroup>
        <FormRow label="Picture">
          <AvatarPicker face={<AvatarFace agent={face} upload={upload?.url ?? null} size={40} />} has={has} onEmoji={onEmoji} onImage={onImage} onRemove={onRemove} />
        </FormRow>
        <FormRow
          label="Name"
          {...(name !== null && { error: name })}
          field={<TextArea bare verbatim autoFocus={autoFocus} rows={1} label="Name" invalid={name !== null} maxLength={80} placeholder="For example: Reviewer" value={fields.name} onChange={(next) => onFields({ name: next.replace(/\s+/g, " ") })} />}
        />
        <Waits offered={waiting.name} />
        <FormRow label="Description" field={<TextArea bare verbatim label="Description" maxLength={DESCRIPTION_MAX} countFrom={200} placeholder="What it is for" value={fields.description} onChange={(next) => onFields({ description: next })} />} />
        <Waits offered={waiting.description} />
      </FormGroup>
      <FormGroup title="Instructions">
        <FormRow marker="Instructions" whole label="Instructions" field={<TextArea bare verbatim label="Instructions" maxLength={16_000} rows={6} placeholder="What it should do, what to look out for, what to leave alone." value={fields.instructions} onChange={(next) => onFields({ instructions: next })} />} />
        <Waits offered={waiting.instructions} />
      </FormGroup>
      <StarterRows starters={fields.starters} may empty="Three usual ones" error={tried ? problems.starters : undefined} onChange={(starters) => onFields({ starters })} />
      {waiting.starters !== undefined && <FormGroup><Waits offered={waiting.starters} /></FormGroup>}
      <SkillPick chosen={skills} onChange={onSkills} />
      {waiting.skills !== undefined && <FormGroup><Waits offered={waiting.skills} /></FormGroup>}
      <FormGroup title="Options">
        <ModelSearch fields={fields} onChange={onFields} />
        <Waits offered={waiting.model} />
        <EffortRow fields={fields} may onChange={onFields} />
        <Waits offered={waiting.effort} />
        <FormRow label="Who may start it" {...(bad && { error: problems.who })}>
          <QuietPick label="Who may start it" value={who.choice} items={CHOICES.map((one) => ({ value: one.value, label: one.name }))} onChange={(choice) => onWho({ choice, people: who.people })} look="words" align="right" trigger={<span>{CHOICES.find((one) => one.value === who.choice)?.name ?? ""}</span>} />
        </FormRow>
        <Waits offered={waiting.access} />
      </FormGroup>
      {who.choice === "people" && <PeoplePick people={who.people} invalid={bad} onChange={(people) => onWho({ choice: "people", people })} />}
      {source !== null && (
        <FormGroup title={`Copied from ${source.name}`} note={`Does not come along: its environment${source.argsLeft ? " and arguments with hidden values" : ""}.`}>
          {along.length > 0 && <FormRow label="Comes along" value={along.map((one) => one.name).join(", ")} />}
          {asked.map((one) => (
            <FormRow key={one.key} kind="check" marker={false} label={one.name} aside="Approve" checked={approved.includes(one.key)} onChange={(on) => onApproved?.(on ? [...approved, one.key] : approved.filter((key) => key !== one.key))} />
          ))}
        </FormGroup>
      )}
    </Stack>
  );
}
