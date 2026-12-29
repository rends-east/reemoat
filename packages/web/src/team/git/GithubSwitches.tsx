import { useState, type ReactNode } from "react";
import { FormRow, List, QuietPick, Stack, Text } from "@reemoat/ui";
import { useApp } from "../context";
import { useStatuses } from "../parts";
import { liveStatuses, statusName } from "../statuses";
import { SettingSwitch } from "../settings/kit";
import type { Workspace } from "../types";
import { saveCode } from "./save";
import type { GithubSettings, MergeStatus } from "./types";

const SWITCHES = [
  ["enabled", "Let pull requests link to tasks and move them"],
  ["autoLink", "Link a pull request that names a task's code"],
  ["sidebar", "Show pull requests on tasks"],
] as const;

export function GithubSwitches({ workspace, writes }: { workspace: Workspace; writes: boolean }): ReactNode {
  const { store } = useApp();
  const [error, setError] = useState<string | null>(null);
  const github: GithubSettings = workspace.github ?? { enabled: true, autoLink: true, sidebar: true };
  const statuses = useStatuses();
  // Any live status of the started or done kind, the workspace's own included; never Blocked, which the server refuses.
  const moves: MergeStatus[] = [...liveStatuses(statuses).filter((one) => one.key !== "blocked" && (one.category === "started" || one.category === "done")).map((one) => one.key), "none"];
  const status = moves.includes(github.mergeStatus ?? "done") ? (github.mergeStatus ?? "done") : "none";
  const moveName = (key: MergeStatus): string => (key === "none" ? "Leave it where it is" : statusName(statuses, key));
  const save = async (patch: Partial<GithubSettings>): Promise<void> => setError(await saveCode(store, workspace.id, { github: { ...github, mergeStatus: status, ...patch } }));
  const moving = writes && github.enabled;
  return (
    <Stack gap="xs">
      <List>
        {SWITCHES.map(([key, words]) => (
          <SettingSwitch key={key} label={words} on={key === "enabled" ? github.enabled : github.enabled && github[key]} disabled={!writes || (key !== "enabled" && !github.enabled)} onChange={(on) => void save({ [key]: on })} />
        ))}
        <FormRow label="When all are merged, move the task to" long>
          {moving ? (
            <QuietPick label="When all are merged, move the task to" items={moves.map((value) => ({ value, label: moveName(value) }))} value={status} onChange={(next) => void save({ mergeStatus: next })} align="right" look="words" trigger={<span>{moveName(status)}</span>} />
          ) : (
            <Text tone="muted">{moveName(status)}</Text>
          )}
        </FormRow>
      </List>
      {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
    </Stack>
  );
}
