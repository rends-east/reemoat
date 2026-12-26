import { TwinNotice } from "../board/TwinNotice";
import type { Twin } from "../texts";
import { Plus, Unlink } from "lucide-react";
import { useState, type ReactNode } from "react";
import { FIELD, Icon, IconButton } from "../../ui/bits";
import { WorkingMark } from "../../ui/Mark";
import { personName } from "../board/Assign";
import { useApp } from "../context";
import { AgentAvatar, PersonAvatar, ProgressRing, StatusMark, taskKey } from "../parts";
import { href } from "../route";
import { closed, stages } from "../ties";
import { isActive, type Task } from "../types";

/** A stage is typed and written on leaving the field. */
export function StageField({ task, writes }: { task: Task; writes: boolean }): ReactNode {
  const { store } = useApp();
  const [draft, setDraft] = useState<string | null>(null);
  if (!writes) return <span className="text-2xs text-faint">{task.stage === null ? "" : `Stage ${task.stage}`}</span>;
  const commit = (): void => {
    if (draft === null) return;
    setDraft(null);
    const stage = draft === "" ? null : Number(draft);
    if (stage === task.stage || (stage !== null && !(Number.isInteger(stage) && stage >= 1 && stage <= 1000))) return;
    void store.patchTask(task.id, { stage });
  };
  return (
    <input
      type="number"
      min={1}
      max={1000}
      value={draft ?? task.stage ?? ""}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
      aria-label={`Stage of ${task.key}`}
      title="Stage: a later one waits for the earlier ones"
      placeholder="–"
      className={`${FIELD} w-14 text-center`}
    />
  );
}

export function Subtasks({ task, writes }: { task: Task; writes: boolean }): ReactNode {
  const { store, state } = useApp();
  const [title, setTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const [twin, setTwin] = useState<(Twin & { wanted: string }) | null>(null);
  const children = state.tasks.filter((one) => one.parentId === task.id);
  if (children.length === 0 && !writes) return null;

  const add = async (wanted = title.trim(), allowDuplicate = false): Promise<void> => {
    if (wanted === "") return;
    setTitle("");
    setTwin(null);
    const made = await store.createOrTwin({ title: wanted, parentId: task.id, ...(allowDuplicate && { allowDuplicate }) });
    if (made !== null && !("twin" in made)) return;
    setTitle(wanted);
    if (made !== null) setTwin({ ...made, wanted });
  };

  return (
    <section aria-label="Subtasks" className="mt-4">
      {(children.length > 0 || adding) && (
        <div className="mb-1 flex items-center gap-2">
          <h2 className="text-base font-semibold">Subtasks</h2>
          {task.children.total > 0 && (
            <>
              <ProgressRing done={task.children.closed} total={task.children.total} bare />
              <span className="text-xs text-muted">
                {task.children.closed} of {task.children.total}
              </span>
            </>
          )}
        </div>
      )}
      {stages(children).map(({ stage, tasks }) => (
        <div key={stage ?? "none"}>
          {(stage !== null || children.some((one) => one.stage !== null)) && <h3 className="mt-2 mb-1 text-2xs font-semibold text-muted">{stage === null ? "No stage" : `Stage ${stage}`}</h3>}
          <ul className="divide-y divide-edge rounded-lg border border-edge">
            {tasks.map((one) => {
              const person = personName(state.members, one.personId);
              return (
                <li key={one.id} className="flex items-center gap-1 pr-1">
                  <a href={href.task(one.id)} className="tap flex min-h-10 min-w-0 flex-1 items-center gap-2 px-3 hover:bg-raised">
                    <StatusMark status={one.status} />
                    <span className="shrink-0 text-2xs text-faint tabular-nums">{taskKey(one)}</span>
                    <span className={`min-w-0 flex-1 truncate text-sm ${closed(one) ? "text-muted" : ""}`}>{one.title}</span>
                    {isActive(one.run) && <WorkingMark still={one.run?.status !== "running"} />}
                    {person !== null ? <PersonAvatar name={person} size={18} /> : one.agentId !== null && <AgentAvatar agent={state.agents.find((agent) => agent.id === one.agentId)} size={18} />}
                  </a>
                  <StageField task={one} writes={writes} />
                  {writes && <IconButton icon={Unlink} label={`Remove ${one.key} from this task`} size="sm" onClick={() => void store.patchTask(one.id, { parentId: null, stage: null })} />}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {writes &&
        (adding || children.length > 0 ? (
          <input
            autoFocus={adding}
            value={title}
            maxLength={500}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void add();
              if (event.key === "Escape") setAdding(false);
            }}
            aria-label="New subtask"
            placeholder="Add a subtask, then Enter"
            className={`${FIELD} mt-2 w-full`}
          />
        ) : (
          <button type="button" onClick={() => setAdding(true)} className="tap flex min-h-8 items-center gap-1.5 text-xs text-muted hover:text-fg">
            <Icon as={Plus} size={14} />
            Add subtasks
          </button>
        ))}
      {twin !== null && (
        <div className="mt-2">
          <TwinNotice twin={twin.twin} onAnyway={() => void add(twin.wanted, true)} />
        </div>
      )}
    </section>
  );
}
