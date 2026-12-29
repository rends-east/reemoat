import { FormGroup, FormRow, SearchInput, Stack, Text } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { Button } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { BATCH_MAX } from "../board/select";
import { useApp } from "../context";
import { Modal } from "../parts";
import { closed } from "../ties";
import type { Project, Task } from "../types";
import { ProjectIcon } from "./ProjectIcon";
import { countWords } from "./words";

const SHOWN = 100;

/** Existing tasks pulled into a project: searched, ticked, moved in one write, with Undo. */
export function AddTasks({ project, onClose }: { project: Project; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const wanted = search.trim().toLowerCase();
  const found = state.tasks
    .filter((task) => task.projectId !== project.id && (wanted === "" || `${task.key} ${task.title}`.toLowerCase().includes(wanted)))
    .sort((a, b) => Number(closed(a)) - Number(closed(b)) || b.updatedAt - a.updatedAt);
  const n = picked.size;
  const toggle = (id: string): void => {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
  };
  const add = async (): Promise<void> => {
    if (n === 0 || busy) return;
    const chosen = state.tasks.filter((task) => picked.has(task.id));
    setBusy(true);
    const answer = await store.batchTasks({ ids: chosen.map((task) => task.id), change: { projectId: project.id } });
    setBusy(false);
    if (answer === null) return;
    const moved = new Set(answer.results.filter((one) => one.result === "changed").map((one) => one.id));
    const back = new Map<string | null, Task[]>();
    for (const task of chosen.filter((one) => moved.has(one.id))) back.set(task.projectId, [...(back.get(task.projectId) ?? []), task]);
    const undo = (): void => void Promise.all([...back].map(([projectId, tasks]) => store.batchTasks({ ids: tasks.map((task) => task.id), change: { projectId } })));
    const left = chosen.length - moved.size;
    if (moved.size > 0) toast("ok", `${countWords(moved.size)} added${left > 0 ? `, ${left} could not be` : ""}`, { label: "Undo", onPress: undo });
    else toast("error", `${left === 1 ? "That task" : "Those tasks"} could not be moved here.`);
    onClose();
  };
  return (
    <Modal
      title="Add existing tasks"
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" tone="finish" disabled={busy || n === 0 || n > BATCH_MAX} onClick={() => void add()}>{n === 0 ? "Add tasks" : `Add ${countWords(n)}`}</Button>
        </>
      }
    >
      <Stack gap="s" align="stretch">
        <SearchInput label="Search tasks" autoFocus value={search} onChange={setSearch} />
        <FormGroup>
          {found.length === 0 && <FormRow label={<Text tone="muted">{wanted === "" ? "No other tasks." : "None match."}</Text>} />}
          {found.slice(0, SHOWN).map((task) => {
            const from = state.projects.find((one) => one.id === task.projectId);
            return (
              <FormRow
                key={task.id}
                kind="check"
                marker={false}
                checked={picked.has(task.id)}
                onChange={() => toggle(task.id)}
                label={
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 tabular-nums"><Text role="small" tone="faint">{task.key}</Text></span>
                    <span className="truncate" title={task.title}>{task.title}</span>
                  </span>
                }
                {...(from !== undefined && {
                  aside: (
                    <>
                      <ProjectIcon project={from} size={14} />
                      <Text role="small" tone="muted" truncate>{from.name}</Text>
                    </>
                  ),
                })}
              />
            );
          })}
        </FormGroup>
      </Stack>
    </Modal>
  );
}
