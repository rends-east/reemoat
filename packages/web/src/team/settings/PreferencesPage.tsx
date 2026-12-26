import { Check, ChevronDown, RotateCcw } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Button, FIELD, Icon, tabPill } from "../../ui/bits";
import { Modal } from "../parts";
import { browserZone, CREATE_FIELD_NAME, CREATE_FIELDS, currentZone, setPrefs, tasksAreDefault, tasksReset, usePrefs } from "../prefs.js";
import { Segments, SettingRow, SettingsBody, SettingsCard, SettingsGroup, SettingSwitch } from "./kit";

/** `GMT+3` and the like, as the zone stands now. */
function offsetWords(zone: string): string {
  const part = new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts(Date.now()).find((one) => one.type === "timeZoneName");
  return part?.value ?? "";
}

function ZonePicker({ chosen, onPick, onClose }: { chosen: string | null; onPick: (zone: string | null) => void; onClose: () => void }): ReactNode {
  const [query, setQuery] = useState("");
  const zones = useMemo(() => [...new Set(["UTC", ...Intl.supportedValuesOf("timeZone")])], []);
  const words = query.trim().toLowerCase().replaceAll(" ", "_");
  const found = zones.filter((one) => one.toLowerCase().includes(words));
  const row = (zone: string | null, label: string, offset: string): ReactNode => (
    <button key={zone ?? ""} type="button" aria-pressed={zone === chosen} onClick={() => onPick(zone)} className="tap flex min-h-10 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-raised">
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="text-xs text-faint">{offset}</span>
      <Icon as={Check} size={14} className={zone === chosen ? "" : "invisible"} />
    </button>
  );
  return (
    <Modal title="Time zone" onClose={onClose}>
      <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search time zones" placeholder="Search time zones" className={`${FIELD} mb-2 w-full`} />
      <div className="h-[50dvh] overflow-y-auto">
        {words === "" && row(null, `As the browser (${browserZone()})`, offsetWords(browserZone()))}
        {found.map((zone) => row(zone, zone.replaceAll("_", " "), offsetWords(zone)))}
        {found.length === 0 && <p className="px-2 py-3 text-sm text-muted">No zone of that name.</p>}
      </div>
    </Modal>
  );
}

export function PreferencesPage(): ReactNode {
  const prefs = usePrefs();
  const [zones, setZones] = useState(false);
  const zone = currentZone();
  return (
    <SettingsBody title="Preferences" scope="This device only">
      <SettingsGroup title="Time">
        <SettingsCard>
          <SettingRow label="Time zone" note="Dates and times are shown in it." stacked>
            <button type="button" aria-haspopup="dialog" onClick={() => setZones(true)} className={`${FIELD} tap flex w-full items-center gap-2 text-left`}>
              <span className="min-w-0 flex-1 truncate">{prefs.timeZone === null ? `As the browser (${zone.replaceAll("_", " ")})` : zone.replaceAll("_", " ")}</span>
              <span className="text-xs text-faint">{offsetWords(zone)}</span>
              <Icon as={ChevronDown} size={14} className="text-muted" />
            </button>
          </SettingRow>
        </SettingsCard>
      </SettingsGroup>

      <SettingsGroup title="Chat & agents">
        <SettingsCard>
          <SettingRow label="When replying to a running agent" note="In chats. Where the agent cannot take a message into its turn, that turn is stopped and yours goes next." stacked>
            <Segments
              label="When replying to a running agent"
              items={[{ value: "now", label: "Add to current run" }, { value: "after", label: "Start after this run" }]}
              value={prefs.reply}
              onChange={(reply) => setPrefs({ reply })}
            />
          </SettingRow>
        </SettingsCard>
      </SettingsGroup>

      <SettingsGroup title="Comments">
        <SettingsCard>
          <SettingRow label="Images in comments" stacked>
            <Segments label="Images in comments" items={[{ value: "thumbnail", label: "Thumbnails" }, { value: "full", label: "Full size" }]} value={prefs.images} onChange={(images) => setPrefs({ images })} />
          </SettingRow>
          <SettingSwitch label="Fold internal squad hand-offs" note="Work passed between a squad's agents shows as one line." on={prefs.foldHandoffs} onChange={(foldHandoffs) => setPrefs({ foldHandoffs })} />
          <SettingSwitch label="Fold long comments" on={prefs.foldLong} onChange={(foldLong) => setPrefs({ foldLong })} />
          <SettingSwitch label="Keep the comment field at the bottom" note="Off: it follows the last comment." on={prefs.pinComposer} onChange={(pinComposer) => setPrefs({ pinComposer })} />
        </SettingsCard>
      </SettingsGroup>

      <SettingsGroup
        title="Tasks"
        action={
          <Button size="sm" tone="ghost" disabled={tasksAreDefault(prefs)} onClick={() => setPrefs(tasksReset(prefs))}>
            <Icon as={RotateCcw} size={13} />
            Reset to defaults
          </Button>
        }
      >
        <SettingsCard>
          <SettingRow label="Clicking a task opens" note="Shift+click opens the other one." stacked>
            <Segments label="Clicking a task opens" items={[{ value: "full", label: "Full page" }, { value: "side", label: "Side preview" }]} value={prefs.openTask} onChange={(openTask) => setPrefs({ openTask })} />
          </SettingRow>
          <div className="px-4 py-3">
            <p id="create-fields" className="text-sm font-medium">Fields shown when creating a task</p>
            <p className="mt-0.5 text-xs text-muted">The others are under “More”.</p>
            <div role="group" aria-labelledby="create-fields" className="mt-2 flex flex-wrap gap-1.5">
              {CREATE_FIELDS.map((field) => {
                const on = prefs.createFields[field];
                return (
                  <button key={field} type="button" aria-pressed={on} onClick={() => setPrefs({ createFields: { ...prefs.createFields, [field]: !on } })} className={tabPill(on)}>
                    <Icon as={Check} size={12} className={on ? "" : "invisible"} />
                    {CREATE_FIELD_NAME[field]}
                  </button>
                );
              })}
            </div>
          </div>
        </SettingsCard>
      </SettingsGroup>

      {zones && (
        <ZonePicker
          chosen={prefs.timeZone}
          onClose={() => setZones(false)}
          onPick={(timeZone) => {
            setPrefs({ timeZone });
            setZones(false);
          }}
        />
      )}
    </SettingsBody>
  );
}
