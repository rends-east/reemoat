import { useEffect, useState, type ReactNode } from "react";
import { Button, FormGroup, FormRow, QuietPick, Skeleton, Stack, Switch } from "@reemoat/ui";
import { Button as PlainButton } from "../../ui/bits";
import { useApp } from "../context";
import { useStored } from "../hooks";
import { allowed, NOTE_CHOICE_KEY, readNoteChoice, type NoteChoice } from "../noteRows";
import { SettingsBody } from "./kit";

/** The person's own, in this workspace; a change touches later notifications only. */
export function NotificationsSection(): ReactNode {
  const { store, state } = useApp();
  useEffect(() => {
    void store.box.loadPreferences();
  }, [store]);
  const held = state.preferences;
  /** A kind is "all" or "muted"; what was never chosen is as the server takes it. */
  const on = (key: string, unset = "all"): boolean => (held?.[key] ?? unset) === "all";
  const choice = (key: string, label: string, unset = "all"): ReactNode => (
    <FormRow label={label}>
      <Switch label={label} on={on(key, unset)} onChange={(next) => void store.box.prefer({ [key]: next ? "all" : "muted" })} />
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
              {choice("assignments", "Assignments")}
              {choice("mentions", "Mentions")}
              {choice("reactions", "Reactions")}
              {choice("own_issues", "Tasks created in your name")}
            </FormGroup>
            <FormGroup title="Tasks you follow">
              <FormRow label="Other people's tasks">
                <QuietPick label="Other people's tasks" value={chosen} items={others} onChange={(value) => void store.box.prefer({ others_issues: value })} look="words" align="right" trigger={<span>{others.find((one) => one.value === chosen)?.label}</span>} />
              </FormRow>
              {choice("status_changes", "Status changes")}
              {choice("comments", "Comments")}
              {on("comments") && choice("squad_handoffs", "Squad hand-offs", "muted")}
              {choice("updates", "Priority and date changes")}
            </FormGroup>
            <FormGroup title="Projects you follow">{choice("new_issues", "New tasks")}</FormGroup>
            <FormGroup title="Agents">{choice("agent_activity", "Failed runs")}</FormGroup>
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
