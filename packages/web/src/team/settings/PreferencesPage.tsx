import { CalendarDays, FolderKanban, RotateCcw, Tag } from "lucide-react";
import { useMemo, type ReactNode, useState } from "react";
import { Button, FormGroup, FormRow, Icon, QuietPick, Switch, type DropdownItem } from "@reemoat/ui";
import { errorText } from "../../http";
import { usable } from "../chat/fresh";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { PriorityMark, StatusMark } from "../parts";
import { browserZone, CREATE_FIELD_NAME, CREATE_FIELDS, type CreateField, setPrefs, tasksAreDefault, tasksReset, usePrefs } from "../prefs.js";
import { findZones, sameZone, takeZone, ownWords, zoneItems, zoneRow, zoneWords } from "../zones";
import { SettingsBody, SettingsGroup } from "./kit";

const FIELD_MARK: Record<CreateField, ReactNode> = {
  status: <StatusMark status="todo" />,
  priority: <PriorityMark priority="medium" size={14} choice />,
  labels: <Icon as={Tag} size={14} />,
  project: <Icon as={FolderKanban} size={14} />,
  due: <Icon as={CalendarDays} size={14} />,
  start: <Icon as={CalendarDays} size={14} />,
};

export function PreferencesPage(): ReactNode {
  const { store, state } = useApp();
  const prefs = usePrefs();
  const items = useMemo<DropdownItem<string>[]>(() => zoneItems(browserZone(), prefs.timeZone, Date.now()), [prefs.timeZone]);
  const [, setTaken] = useState(0);
  const follows = prefs.timeZone === null || (sameZone(prefs.timeZone, browserZone()) && zoneWords(prefs.timeZone) === ownWords(prefs.timeZone));
  const picked = follows ? "" : zoneRow(items, prefs.timeZone!);
  const workspace = state.workspace?.id ?? "";
  const agents = state.agents.filter(usable);
  const chosen = prefs.chatAgent[workspace] ?? "";
  const fields = CREATE_FIELDS.filter((one) => prefs.createFields[one]);
  const pickAgent = (id: string): void => {
    const { [workspace]: _before, ...rest } = prefs.chatAgent;
    setPrefs({ chatAgent: id === "" ? rest : { ...rest, [workspace]: id } });
  };
  const pickZone = (value: string): void => {
    const taken = takeZone(value, browserZone());
    const timeZone = taken === "" ? null : taken;
    const before = prefs.timeZone;
    setTaken((count) => count + 1);
    setPrefs({ timeZone });
    store.client.saveMySettings({ timeZone }).catch((cause: unknown) => {
      setPrefs({ timeZone: before });
      toast("error", errorText(cause));
    });
  };
  const toggle = (label: string, on: boolean, change: (on: boolean) => void): ReactNode => (
    <FormRow label={label}>
      <Switch label={label} on={on} onChange={change} />
    </FormRow>
  );
  const choose = <T extends string>(label: string, value: T, options: readonly { value: T; label: string }[], change: (next: T) => void): ReactNode => (
    <FormRow label={label}>
      <QuietPick<T> label={label} look="words" align="right" value={value} items={options} onChange={change} trigger={options.find((one) => one.value === value)?.label} />
    </FormRow>
  );
  return (
    <SettingsBody title="Preferences">
      <SettingsGroup title="Time">
        <FormGroup>
          <FormRow label="Time zone" long>
            <QuietPick
              label="Time zone"
              look="words"
              align="right"
              search
              wide
              value={picked}
              items={items}
              find={(query) => findZones(query, browserZone(), prefs.timeZone, Date.now())}
              onChange={pickZone}
              trigger={<span className="truncate">{prefs.timeZone === null ? `Browser: ${ownWords(browserZone())}` : zoneWords(prefs.timeZone)}</span>}
            />
          </FormRow>
          <FormRow label="Time format">
            <Switch label="Time format" of={[["24", "24-hour"], ["12", "12-hour"]]} on={!prefs.hours24} onChange={(twelve) => setPrefs({ hours24: !twelve })} />
          </FormRow>
        </FormGroup>
      </SettingsGroup>

      <SettingsGroup title="Chat & agents">
        <FormGroup>
          {choose("When replying to a running agent", prefs.reply, [{ value: "now", label: "Add to current run" }, { value: "after", label: "Start after this run" }], (reply) => setPrefs({ reply }))}
          {toggle("Chat window", prefs.chatWindow, (chatWindow) => setPrefs({ chatWindow }))}
          <FormRow label="Agent" long>
            <QuietPick
              label="Agent of the chat window"
              look="words"
              align="right"
              search
              disabled={!prefs.chatWindow}
              value={agents.some((one) => one.id === chosen) ? chosen : ""}
              items={[{ value: "", label: "Last used" }, ...agents.map((one) => ({ value: one.id, label: one.name }))]}
              onChange={pickAgent}
              trigger={<span className="truncate">{agents.find((one) => one.id === chosen)?.name ?? "Last used"}</span>}
            />
          </FormRow>
        </FormGroup>
      </SettingsGroup>

      <SettingsGroup title="Comments">
        <FormGroup>
          {choose("Images in comments", prefs.images, [{ value: "thumbnail", label: "Thumbnails" }, { value: "full", label: "Full size" }], (images) => setPrefs({ images }))}
          {toggle("Fold long comments", prefs.foldLong, (foldLong) => setPrefs({ foldLong }))}
          {toggle("Keep the comment field at the bottom", prefs.pinComposer, (pinComposer) => setPrefs({ pinComposer }))}
        </FormGroup>
      </SettingsGroup>

      <SettingsGroup
        title="Tasks"
        action={
          <Button size="sm" kind="quiet" icon={RotateCcw} disabled={tasksAreDefault(prefs)} onClick={() => setPrefs(tasksReset(prefs))}>
            Reset to defaults
          </Button>
        }
      >
        <FormGroup>
          {choose("Clicking a task opens", prefs.openTask, [{ value: "full", label: "Full page" }, { value: "side", label: "Side preview" }], (openTask) => setPrefs({ openTask }))}
          <FormRow label="Fields in a new task" long>
            <QuietPick<CreateField>
              label="Fields in a new task"
              look="words"
              align="right"
              value={null}
              ticked={fields}
              tickable={() => true}
              items={CREATE_FIELDS.map((field) => ({ value: field, label: CREATE_FIELD_NAME[field], adornment: <span aria-hidden="true" className="inline-flex">{FIELD_MARK[field]}</span> }))}
              onChange={(field) => setPrefs({ createFields: { ...prefs.createFields, [field]: !prefs.createFields[field] } })}
              trigger={<span className="max-w-80 truncate">{fields.map((field) => CREATE_FIELD_NAME[field]).join(", ") || "None"}</span>}
            />
          </FormRow>
        </FormGroup>
      </SettingsGroup>
    </SettingsBody>
  );
}
