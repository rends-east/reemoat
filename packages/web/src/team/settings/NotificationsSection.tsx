import { useEffect, useState, type ReactNode } from "react";
import { Button, FormGroup, FormRow, QuietPick, Skeleton, Stack, Switch } from "@reemoat/ui";
import { Button as PlainButton } from "../../ui/bits";
import { useApp } from "../context";
import { useStored } from "../hooks";
import { allowed, NOTE_CHOICE_KEY, readNoteChoice, type NoteChoice } from "../noteRows";
import { at, go } from "../route";
import type { Preferences } from "../types";
import { SettingsBody } from "./kit";
import { NOTIFY, notifyOn, type NotifyKey } from "./notify";

const ACTS = [
  ["completed", "Complete it"], ["on_agent_trigger", "Start an agent"], ["on_comment", "Comment"], ["on_status", "Start work"], ["on_assignee", "Assignee"],
  ["on_priority", "Priority"], ["on_project", "Project"], ["on_dates", "Dates"], ["on_labels", "Labels"],
].map(([act, label]) => ({ key: `auto_archive_${act}`, label: label! }));
/** The three ready choices, each by the switches it turns on. */
const PRESETS = [
  { value: "never", label: "Never", on: [] as string[] },
  { value: "complete", label: "Finished", on: ["auto_archive_completed"] },
  { value: "agent", label: "Finished or agent started", on: ["auto_archive_completed", "auto_archive_on_agent_trigger"] },
];

function ArchiveGroup({ held }: { held: Preferences }): ReactNode {
  const { store } = useApp();
  const [own, setOwn] = useState(false);
  const matched = PRESETS.find((one) => ACTS.every(({ key }) => (held[key] === true) === one.on.includes(key)));
  const chosen = own || matched === undefined ? "custom" : matched.value;
  const items = [...PRESETS.map(({ value, label }) => ({ value, label })), { value: "custom", label: "Custom" }];
  const choose = (value: string): void => {
    const preset = PRESETS.find((one) => one.value === value);
    setOwn(preset === undefined);
    if (preset !== undefined) void store.box.prefer(Object.fromEntries(ACTS.map(({ key }) => [key, preset.on.includes(key)])));
  };
  return (
    <FormGroup title="Archive">
      <FormRow label="When dealt with">
        <QuietPick label="When dealt with" value={chosen} items={items} onChange={choose} look="words" align="right" trigger={<span>{items.find((one) => one.value === chosen)?.label}</span>} />
      </FormRow>
      {chosen === "custom" &&
        ACTS.map(({ key, label }) => (
          <FormRow key={key} label={label}>
            <Switch label={label} on={held[key] === true} onChange={(next) => void store.box.prefer({ [key]: next })} />
          </FormRow>
        ))}
      <FormRow label="Archived" value="Open" onPress={() => go(at("work/inbox/archive"))} />
    </FormGroup>
  );
}

/** The person's own, in this workspace; a change touches later notifications only. */
export function NotificationsSection(): ReactNode {
  const { store, state } = useApp();
  useEffect(() => {
    void store.box.loadPreferences();
  }, [store]);
  const held = state.preferences;
  const on = (key: NotifyKey): boolean => notifyOn(held, key);
  const choice = (key: NotifyKey): ReactNode => (
    <FormRow label={NOTIFY[key]}>
      <Switch label={NOTIFY[key]} on={on(key)} onChange={(next) => void store.box.prefer({ [key]: next ? "all" : "muted" })} />
    </FormRow>
  );
  const others = [{ value: "key_updates", label: "Key updates only" }, { value: "all", label: "All activity" }];
  const chosen = String(held?.["others_issues"] ?? "key_updates");
  return (
    <SettingsBody title="Notifications" scope={`Only in ${state.workspace?.name ?? "this workspace"}`}>
      <Stack>
        {held === null ? (
          state.preferencesFailed ? (
            <PlainButton size="sm" tone="ghost" onClick={() => void store.box.loadPreferences()}>Retry</PlainButton>
          ) : (
            <Skeleton rows={4} />
          )
        ) : (
          <>
            <FormGroup title="About you">
              {choice("assignments")}
              {choice("mentions")}
              {choice("reactions")}
              {choice("own_issues")}
            </FormGroup>
            <FormGroup title="Tasks you follow">
              <FormRow label="Other people's tasks">
                <QuietPick label="Other people's tasks" value={chosen} items={others} onChange={(value) => void store.box.prefer({ others_issues: value })} look="words" align="right" trigger={<span>{others.find((one) => one.value === chosen)?.label}</span>} />
              </FormRow>
              {choice("status_changes")}
              {choice("comments")}
              {on("comments") && choice("squad_handoffs")}
              {choice("updates")}
            </FormGroup>
            <FormGroup title="Projects you follow">{choice("new_issues")}</FormGroup>
            <FormGroup title="Agents">{choice("agent_activity")}</FormGroup>
            <ArchiveGroup held={held} />
          </>
        )}
        <SystemGroup />
      </Stack>
    </SettingsBody>
  );
}

/** Kept on this device: what the browser says when the tab is not in front. */
function SystemGroup(): ReactNode {
  const [stored, setStored] = useStored(NOTE_CHOICE_KEY, "");
  const held = readNoteChoice(stored);
  const set = (patch: Partial<NoteChoice>): void => setStored(JSON.stringify({ ...held, ...patch }));
  const [permission, setPermission] = useState(allowed);
  useEffect(() => {
    // Changed in the browser's own settings while the page stood.
    const look = (): void => setPermission(allowed());
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, []);
  return (
    <FormGroup title="System notifications">
      <FormRow label="Show notifications">
        <Switch label="Show notifications" on={held.on} onChange={(on) => set({ on })} />
      </FormRow>
      {held.on && (
        <FormRow label="Chat replies">
          <Switch label="Chat replies" on={held.chat} onChange={(chat) => set({ chat })} />
        </FormRow>
      )}
      {held.on && permission === "default" && (
        <FormRow label="Permission">
          <Button size="sm" kind="quiet" onClick={() => void Notification.requestPermission().then(setPermission)}>Allow</Button>
        </FormRow>
      )}
      {(permission === "denied" || permission === "none") && <FormRow label="Permission" value={permission === "denied" ? "Blocked by the browser" : "Not supported here"} />}
    </FormGroup>
  );
}
