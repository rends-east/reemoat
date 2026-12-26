import { useState, type ReactNode } from "react";
import { Pick } from "../automation/Fields";
import { useApp } from "../context";
import { useStatuses } from "../parts";
import { liveStatuses, statusName } from "../statuses";
import { SettingsCard, SettingSwitch } from "../settings/kit";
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
  const status = github.mergeStatus ?? "done";
  // Any live status of the started or done kind, the workspace's own included.
  const statuses = useStatuses();
  const moves: MergeStatus[] = [...liveStatuses(statuses).filter((one) => one.category === "started" || one.category === "done").map((one) => one.key), "none"];
  const moveName = (key: MergeStatus): string => (key === "none" ? "Leave it where it is" : statusName(statuses, key));
  const save = async (patch: Partial<GithubSettings>): Promise<void> => setError(await saveCode(store, workspace.id, { github: { ...github, mergeStatus: status, ...patch } }));
  return (
    <>
      <SettingsCard>
        {SWITCHES.map(([key, words]) => (
          <SettingSwitch key={key} label={words} on={github[key]} disabled={!writes} onChange={(on) => void save({ [key]: on })} />
        ))}
        <div className="px-4 py-3">
          {writes ? (
            <Pick label="When all are merged, move the task to" items={moves.map((value) => ({ value, label: moveName(value) }))} value={status} onChange={(next) => void save({ mergeStatus: next as MergeStatus })} />
          ) : (
            <p className="text-sm">When all are merged: {moveName(status)}.</p>
          )}
        </div>
      </SettingsCard>
      {error !== null && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
    </>
  );
}
