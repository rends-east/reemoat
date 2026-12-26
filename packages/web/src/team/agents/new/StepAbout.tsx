import type { ReactNode } from "react";
import { Dropdown, FIELD } from "../../../ui/bits";
import { VERBATIM_FIELD } from "../../../ui/composing";
import { CHECKBOX } from "../../../ui/kit/Field";
import type { Agent } from "../../types";
import { SettingRow, SettingsCard, SettingsGroup } from "../../settings/kit";
import { AREA, CHOICES, EffortPick, ModelPick, PeoplePick } from "../AgentFields";
import { AvatarFace, AvatarPicker } from "../AvatarPicker";
import type { Extra } from "../extras";
import type { AccessChoice, Fields } from "../model";
import { type AboutProblems, type Draft } from "./steps";

const NAME_ID = "na-name";

export function StepAbout({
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
    <div className="[&>section:last-child]:mb-0 [&>section]:mb-4">
      <SettingsGroup>
        <SettingsCard>
          <SettingRow label="Picture">
            <AvatarPicker
              face={<AvatarFace agent={face} upload={upload?.url ?? null} size={40} />}
              has={has}
              onEmoji={onEmoji}
              onImage={onImage}
              onRemove={onRemove}
            />
          </SettingRow>
          <SettingRow label="Name" htmlFor={NAME_ID} stacked>
            <input
              id={NAME_ID}
              data-first=""
              {...VERBATIM_FIELD}
              aria-invalid={name !== null}
              aria-describedby={name === null ? undefined : `${NAME_ID}-error`}
              maxLength={80}
              placeholder="For example: Reviewer"
              value={fields.name}
              onChange={(event) => onFields({ name: event.target.value })}
              className={`${FIELD} w-full`}
            />
            {name !== null && (
              <p id={`${NAME_ID}-error`} role="alert" className="mt-1.5 text-xs text-danger">
                {name}
              </p>
            )}
          </SettingRow>
          <SettingRow label="Description" htmlFor="na-description" stacked>
            <input id="na-description" maxLength={255} placeholder="What it is for" value={fields.description} onChange={(event) => onFields({ description: event.target.value })} className={`${FIELD} w-full`} />
          </SettingRow>
        </SettingsCard>
      </SettingsGroup>
      <SettingsGroup title="Instructions">
        <textarea
          {...VERBATIM_FIELD}
          aria-label="Instructions"
          maxLength={16_000}
          rows={6}
          placeholder="What it should do, what to look out for, what to leave alone."
          value={fields.instructions}
          onChange={(event) => onFields({ instructions: event.target.value })}
          className={AREA}
        />
      </SettingsGroup>
      <SettingsGroup title="Options">
        <SettingsCard>
          <ModelPick fields={fields} may onChange={onFields} place={{ kind: "row", title: "Model" }} />
          <EffortPick fields={fields} may onChange={onFields} place={{ kind: "row", title: "Effort" }} />
          <Dropdown
            variant="row"
            title="Who may start it"
            items={CHOICES.map((one) => ({ value: one.value, label: one.name }))}
            value={who.choice}
            onChange={(choice) => onWho({ choice, people: who.people })}
            trigger={CHOICES.find((one) => one.value === who.choice)?.name ?? ""}
          />
          {who.choice === "people" && (
            <div className="px-4 py-2">
              <PeoplePick people={who.people} invalid={bad} onChange={(people) => onWho({ choice: "people", people })} />
            </div>
          )}
        </SettingsCard>
      </SettingsGroup>
      {source !== null && (
        <SettingsGroup title={`Copied from ${source.name}`}>
          <SettingsCard>
            {along.length > 0 && <SettingRow label="Comes along" note={along.map((one) => one.name).join(", ")} />}
            <SettingRow label="Does not come along" note={`Its environment${source.argsLeft ? " and arguments with hidden values" : ""}.`} />
            {asked.map((one) => (
              <label key={one.key} className="tap flex min-h-14 items-center gap-3 px-4 py-2.5 text-sm">
                <input
                  type="checkbox"
                  className={CHECKBOX}
                  checked={approved.includes(one.key)}
                  onChange={(event) => onApproved(event.target.checked ? [...approved, one.key] : approved.filter((key) => key !== one.key))}
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium wrap-anywhere">{one.name}</span>
                  <span className="block text-xs text-muted">Not approved yet. Tick to approve it and give it.</span>
                </span>
              </label>
            ))}
          </SettingsCard>
        </SettingsGroup>
      )}
    </div>
  );
}
