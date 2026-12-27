import type { ReactNode } from "react";
import { Checkbox, FormGroup, FormRow, QuietPick, Stack, TextArea } from "@reemoat/ui";
import type { Agent } from "../../types";
import { CHOICES, ModelRows, PeoplePick } from "../AgentFields";
import { AvatarFace, AvatarPicker } from "../AvatarPicker";
import type { Extra } from "../extras";
import type { AccessChoice, Fields } from "../model";
import { type AboutProblems, type Draft } from "./steps";

export function StepAbout({
  summary,
  draft,
  face,
  has,
  problems,
  nameError,
  tried,
  extras,
  source,
  onFields,
  onWho,
  onApproved,
  onEmoji,
  onImage,
  onRemove,
}: {
  summary: string;
  draft: Draft;
  face: Agent;
  has: boolean;
  problems: AboutProblems;
  nameError: string | null;
  tried: boolean;
  extras: readonly Extra[];
  source: { name: string; argsLeft: boolean } | null;
  onFields: (patch: Partial<Fields>) => void;
  onWho: (who: { choice: AccessChoice; people: string[] }) => void;
  onApproved: (approved: string[]) => void;
  onEmoji: (emoji: string) => void;
  onImage: (file: File) => void;
  onRemove: () => void;
}): ReactNode {
  const { fields, who, approved, upload } = draft;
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
          field={<TextArea bare verbatim autoFocus data-first="" rows={1} label="Name" maxLength={80} placeholder="For example: Reviewer" value={fields.name} onChange={(next) => onFields({ name: next.replace(/\s+/g, " ") })} />}
        />
        <FormRow label="Description" field={<TextArea bare verbatim label="Description" maxLength={255} placeholder="What it is for" value={fields.description} onChange={(next) => onFields({ description: next })} />} />
      </FormGroup>
      <FormGroup title="Instructions">
        <FormRow label={<TextArea bare verbatim label="Instructions" maxLength={16_000} rows={6} placeholder="What it should do, what to look out for, what to leave alone." value={fields.instructions} onChange={(next) => onFields({ instructions: next })} />} />
      </FormGroup>
      <FormGroup title="Options" note={summary}>
        <ModelRows fields={fields} may onChange={onFields} />
        <FormRow label="Who may start it" {...(bad && { error: problems.who })}>
          <QuietPick label="Who may start it" value={who.choice} items={CHOICES.map((one) => ({ value: one.value, label: one.name }))} onChange={(choice) => onWho({ choice, people: who.people })} look="words" align="right" trigger={<span>{CHOICES.find((one) => one.value === who.choice)?.name ?? ""}</span>} />
        </FormRow>
        {who.choice === "people" && <FormRow label={<PeoplePick people={who.people} invalid={bad} onChange={(people) => onWho({ choice: "people", people })} />} />}
      </FormGroup>
      {source !== null && (
        <FormGroup title={`Copied from ${source.name}`} note={`Does not come along: its environment${source.argsLeft ? " and arguments with hidden values" : ""}.`}>
          {along.length > 0 && <FormRow label="Comes along" value={along.map((one) => one.name).join(", ")} />}
          {asked.map((one) => (
            <FormRow key={one.key} label={one.name}>
              <Checkbox label={`Approve ${one.name}`} hideLabel checked={approved.includes(one.key)} onChange={(on) => onApproved(on ? [...approved, one.key] : approved.filter((key) => key !== one.key))} />
            </FormRow>
          ))}
        </FormGroup>
      )}
    </Stack>
  );
}
