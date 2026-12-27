import { useEffect, type ReactNode } from "react";
import { FormGroup, FormRow, QuietPick, Stack, Switch } from "@reemoat/ui";
import { Button, Skeleton } from "../../ui/bits";
import { useApp } from "../context";
import { SettingsBody } from "./kit";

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

/** The person's own, in this workspace; a change touches later notifications only. */
export function NotificationsSection(): ReactNode {
  const { store, state } = useApp();
  useEffect(() => {
    void store.box.loadPreferences();
  }, [store]);
  const held = state.preferences;
  /** A kind is "all" or "muted"; what was never chosen is as the server takes it. */
  const choice = (key: string, label: string, unset = "all"): ReactNode => (
    <FormRow label={label}>
      <Switch label={label} on={(held?.[key] ?? unset) === "all"} onChange={(on) => void store.box.prefer({ [key]: on ? "all" : "muted" })} />
    </FormRow>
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
          <Stack gap="s">
            <FormGroup title="About you" note="Choose which events reach your inbox.">
              {choice("assignments", "Assignments")}
              {choice("mentions", "Mentions")}
              {choice("new_issues", "Tasks created in your name")}
            </FormGroup>
            <FormGroup title="Tasks you follow">
              <FormRow label="Other people's tasks">
                <QuietPick label="Other people's tasks" value={chosen} items={others} onChange={(value) => void store.box.prefer({ others_issues: value })} look="words" align="right" trigger={<span>{others.find((one) => one.value === chosen)?.label}</span>} />
              </FormRow>
              {choice("status_changes", "Status changes")}
              {choice("comments", "Comments")}
              {choice("squad_handoffs", "Squad hand-offs", "muted")}
              {choice("updates", "Priority and date changes")}
            </FormGroup>
            <FormGroup title="Agents">{choice("agent_activity", "Failed runs")}</FormGroup>
            <FormGroup title="Leaving the inbox" note="A task leaves your inbox when you do one of these yourself.">
              {ARCHIVE.map(([key, label]) => (
                <FormRow key={key} label={label}>
                  <Switch label={label} on={held[key] === true} onChange={(on) => void store.box.prefer({ [key]: on })} />
                </FormRow>
              ))}
            </FormGroup>
          </Stack>
        </>
      )}
    </SettingsBody>
  );
}
