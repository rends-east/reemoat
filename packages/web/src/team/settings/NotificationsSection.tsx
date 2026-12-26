import { useEffect, type ReactNode } from "react";
import { Button, Dropdown, Skeleton } from "../../ui/bits";
import { CHECKBOX } from "../../ui/kit/Field";
import { useApp } from "../context";
import { Section } from "../people/TeamPage";

const GROUPS: readonly (readonly [string, string])[] = [
  ["assignments", "Assignments"],
  ["mentions", "Mentions"],
  ["comments", "Comments"],
  ["status_changes", "Status changes"],
  ["updates", "Priority and date changes"],
  ["agent_activity", "Failed runs"],
  ["new_issues", "Tasks created in your name"],
];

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
  const choice = (key: string, label: string, options: readonly (readonly [string, string])[]): ReactNode => (
    <div key={key} className="flex min-h-10 items-center gap-2 text-sm">
      <span className="min-w-0 flex-1">{label}</span>
      <Dropdown
        label={label}
        title={label}
        items={options.map(([value, name]) => ({ value, label: name }))}
        value={String(held?.[key] ?? options[0]![0])}
        onChange={(value) => void store.box.prefer({ [key]: value })}
        trigger={<span className="truncate">{options.find(([value]) => value === held?.[key])?.[1] ?? options[0]![1]}</span>}
      />
    </div>
  );
  return (
    <>
      <Section title="Notifications">
        {held === null ? (
          <>
            <Skeleton rows={3} />
            <Button size="sm" tone="ghost" onClick={() => void store.box.loadPreferences()}>Retry</Button>
          </>
        ) : (
          <>
            <p className="mb-2 text-xs text-muted">What reaches your inbox in this workspace.</p>
            {GROUPS.map(([key, label]) => choice(key, label, [["all", "On"], ["muted", "Muted"]]))}
            {choice("squad_handoffs", "Squad hand-offs", [["muted", "Muted"], ["all", "On"]])}
            {choice("others_issues", "Tasks that are not yours", [["key_updates", "Key updates"], ["all", "Everything"]])}
          </>
        )}
      </Section>
      {held !== null && (
        <Section title="Archive automatically">
          <p className="mb-2 text-xs text-muted">A task leaves your inbox when you do one of these yourself.</p>
          {ARCHIVE.map(([key, label]) => (
            <label key={key} className="flex min-h-9 items-center gap-2 text-sm">
              <input type="checkbox" className={CHECKBOX} checked={held[key] === true} onChange={(event) => void store.box.prefer({ [key]: event.target.checked })} />
              <span>{label}</span>
            </label>
          ))}
        </Section>
      )}
    </>
  );
}
