import { useEffect, type ReactNode } from "react";
import { Button, Dropdown, Skeleton } from "../../ui/bits";
import { useApp } from "../context";
import { SettingRow, SettingsBody, SettingsCard, SettingsGroup, SettingSwitch } from "./kit";

const ARCHIVE: readonly (readonly [string, string])[] = [
  ["auto_archive_completed", "I finish or cancel the task"],
  ["auto_archive_on_agent_trigger", "I start or join a run on it"],
  ["auto_archive_on_comment", "I comment on it"],
  ["auto_archive_on_status", "I move it to in progress, in review or blocked"],
  ["auto_archive_on_assignee", "I change who does it"],
  ["auto_archive_on_priority", "I change its priority"],
  ["auto_archive_on_project", "I move it to a project"],
  ["auto_archive_on_dates", "I change its dates"],
  ["auto_archive_on_labels", "I change its labels"],
];

const Part = ({ children }: { children: string }): ReactNode => <h3 className="bg-raised/50 px-4 py-1.5 text-2xs font-semibold text-muted first:rounded-t-lg">{children}</h3>;

/** The person's own, in this workspace; a change touches later notifications only. */
export function NotificationsSection(): ReactNode {
  const { store, state } = useApp();
  useEffect(() => {
    void store.box.loadPreferences();
  }, [store]);
  const held = state.preferences;
  /** A kind is "all" or "muted"; what was never chosen is as the server takes it. */
  const choice = (key: string, label: string, unset = "all"): ReactNode => (
    <SettingSwitch label={label} on={(held?.[key] ?? unset) === "all"} onChange={(on) => void store.box.prefer({ [key]: on ? "all" : "muted" })} />
  );
  const others = [{ value: "key_updates", label: "Key updates only" }, { value: "all", label: "All activity" }];
  const chosen = String(held?.["others_issues"] ?? "key_updates");
  return (
    <SettingsBody title="Notifications" scope={`Only in ${state.workspace?.name ?? "this workspace"}`}>
      {held === null ? (
        <>
          <Skeleton rows={4} />
          <Button size="sm" tone="ghost" onClick={() => void store.box.loadPreferences()}>Retry</Button>
        </>
      ) : (
        <>
          <SettingsGroup title="Inbox" note="Choose which events reach your inbox.">
            <SettingsCard>
              <Part>About you</Part>
              {choice("assignments", "Assignments")}
              {choice("mentions", "Mentions")}
              {choice("new_issues", "Tasks created in your name")}
              <Part>Tasks you follow</Part>
              <SettingRow label="Other people's tasks">
                <Dropdown label="Other people's tasks" items={others} value={chosen} onChange={(value) => void store.box.prefer({ others_issues: value })} trigger={<span className="truncate">{others.find((one) => one.value === chosen)?.label}</span>} />
              </SettingRow>
              {choice("status_changes", "Status changes")}
              {choice("comments", "Comments")}
              {choice("squad_handoffs", "Squad hand-offs", "muted")}
              {choice("updates", "Priority and date changes")}
              <Part>Agents</Part>
              {choice("agent_activity", "Failed runs")}
            </SettingsCard>
          </SettingsGroup>
          <SettingsGroup title="Leaving the inbox" note="A task leaves your inbox when you do one of these yourself.">
            <SettingsCard>
              {ARCHIVE.map(([key, label]) => (
                <SettingSwitch key={key} label={label} on={held[key] === true} onChange={(on) => void store.box.prefer({ [key]: on })} />
              ))}
            </SettingsCard>
          </SettingsGroup>
        </>
      )}
    </SettingsBody>
  );
}
