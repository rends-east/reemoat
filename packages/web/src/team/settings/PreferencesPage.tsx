import { RotateCcw } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { Button, FormGroup, FormRow, Inline, Pill, QuietPick, Segments, Switch, type DropdownItem } from "@reemoat/ui";
import { errorText } from "../../http";
import { usable } from "../chat/fresh";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { browserZone, CREATE_FIELD_NAME, CREATE_FIELDS, currentZone, setPrefs, tasksAreDefault, tasksReset, usePrefs } from "../prefs.js";
import { zoneItems } from "./zones";
import { SettingsBody, SettingsGroup } from "./kit";

export function PreferencesPage(): ReactNode {
  const { store, state } = useApp();
  const prefs = usePrefs();
  const items = useMemo<DropdownItem<string>[]>(() => zoneItems(browserZone(), prefs.timeZone, Date.now()), [prefs.timeZone]);
  const zone = currentZone();
  const workspace = state.workspace?.id ?? "";
  const agents = state.agents.filter(usable);
  const chosen = prefs.chatAgent[workspace] ?? "";
  const pickAgent = (id: string): void => {
    const { [workspace]: _before, ...rest } = prefs.chatAgent;
    setPrefs({ chatAgent: id === "" ? rest : { ...rest, [workspace]: id } });
  };
  const pickZone = (value: string): void => {
    const timeZone = value === "" ? null : value;
    const before = prefs.timeZone;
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
              value={prefs.timeZone ?? ""}
              items={items}
              onChange={pickZone}
              trigger={<span className="truncate">{prefs.timeZone === null ? `Browser: ${zone.replaceAll("_", " ")}` : zone.replaceAll("_", " ")}</span>}
            />
          </FormRow>
        </FormGroup>
      </SettingsGroup>

      <SettingsGroup title="Chat & agents">
        <FormGroup>
          <FormRow label="When replying to a running agent" long>
            <Segments
              label="When replying to a running agent"
              items={[{ value: "now", label: "Add to current run" }, { value: "after", label: "Start after this run" }]}
              value={prefs.reply}
              onChange={(reply) => setPrefs({ reply })}
            />
          </FormRow>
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
          <FormRow label="Images in comments" long>
            <Segments label="Images in comments" items={[{ value: "thumbnail", label: "Thumbnails" }, { value: "full", label: "Full size" }]} value={prefs.images} onChange={(images) => setPrefs({ images })} />
          </FormRow>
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
          <FormRow label="Clicking a task opens" long>
            <Segments label="Clicking a task opens" items={[{ value: "full", label: "Full page" }, { value: "side", label: "Side preview" }]} value={prefs.openTask} onChange={(openTask) => setPrefs({ openTask })} />
          </FormRow>
          <FormRow label="Fields shown when creating a task" whole field={
            <div role="group" aria-label="Fields shown when creating a task">
              <p aria-hidden="true">Fields shown when creating a task</p>
              <div className="mt-2">
                <Inline gap="2xs" wrap>
                  {CREATE_FIELDS.map((field) => (
                    <Pill key={field} selected={prefs.createFields[field]} onClick={() => setPrefs({ createFields: { ...prefs.createFields, [field]: !prefs.createFields[field] } })}>
                      {CREATE_FIELD_NAME[field]}
                    </Pill>
                  ))}
                </Inline>
              </div>
            </div>
          } />
        </FormGroup>
      </SettingsGroup>
    </SettingsBody>
  );
}
