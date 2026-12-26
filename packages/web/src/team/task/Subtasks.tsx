import { ADD_LINE } from "./addLine";
import { TwinNotice } from "../board/TwinNotice";
import type { Twin } from "../texts";
import { Plus, Unlink } from "lucide-react";
import { useState, type ReactNode } from "react";
import { FIELD, Icon, IconButton } from "../../ui/bits";
import { WorkingMark } from "../../ui/Mark";
import { personName } from "../board/Assign";
import { useApp } from "../context";
import { AgentAvatar, HEADING, PersonAvatar, ProgressRing, SMALL_HEADING, StatusMark, taskKey } from "../parts";
import { href } from "../route";
import { closed, stages } from "../ties";
import { isActive, type Task } from "../types";

/** A stage reads as a number; a press makes it a field, written on leaving it. */
export function StageField({ task, writes, start = false }: { task: Task; writes: boolean; start?: boolean }): ReactNode {
  const { store } = useApp();
  const [draft, setDraft] = useState<string | null>(start ? "" : null);
  const label = task.stage === null ? "–" : String(task.stage);
  if (!writes) return <span className="text-sm text-muted tabular-nums">{label}</span>;
  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => setDraft(task.stage === null ? "" : String(task.stage))}
        aria-label={`Stage of ${task.key}: ${label}`}
        title="Stage: a later one waits for the earlier ones"
        className="tap press -mx-2 inline-flex min-h-9 min-w-9 items-center rounded-md px-2 text-sm text-muted tabular-nums hover:bg-raised hover:text-fg focus-visible:bg-raised [@media(pointer:coarse)]:min-h-11"
      >
        {label}
      </button>
    );
  }
  const commit = (): void => {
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
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          event.stopPropagation();
          setDraft(null);
        }
      }}
      aria-label={`Stage of ${task.key}`}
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
    <section aria-label="Subtasks" className="mt-6">
      {(children.length > 0 || adding) && (
        <div className="mb-1 flex items-center gap-2">
          <h2 className={HEADING}>Subtasks</h2>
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
          {(stage !== null || children.some((one) => one.stage !== null)) && <h3 className={`${SMALL_HEADING} mt-2 mb-1`}>{stage === null ? "No stage" : `Stage ${stage}`}</h3>}
          <ul>
            {tasks.map((one) => {
              const person = personName(state.members, one.personId);
              return (
                <li key={one.id} className="group/row relative flex items-center gap-1 rounded-md pr-1 hover:bg-raised">
                  <a href={href.task(one.id)} className="tap flex min-h-10 min-w-0 flex-1 items-center gap-2 px-2 [@media(pointer:coarse)]:flex-wrap [@media(pointer:coarse)]:gap-x-2 [@media(pointer:coarse)]:gap-y-0 [@media(pointer:coarse)]:py-1.5">
                    <StatusMark status={one.status} />
                    <span className="shrink-0 text-2xs text-faint tabular-nums">{taskKey(one)}</span>
                    <span className={`min-w-0 flex-1 truncate text-sm [@media(pointer:coarse)]:order-first [@media(pointer:coarse)]:basis-full [@media(pointer:coarse)]:text-base [@media(pointer:coarse)]:whitespace-normal [@media(pointer:coarse)]:line-clamp-2 ${closed(one) ? "text-muted" : ""}`}>{one.title}</span>
                    {isActive(one.run) && <WorkingMark still={one.run?.status !== "running"} />}
                    {person !== null ? <PersonAvatar name={person} size={18} /> : one.agentId !== null && <AgentAvatar agent={state.agents.find((agent) => agent.id === one.agentId)} size={18} />}
                  </a>
                  <StageField task={one} writes={writes} />
                  {writes && (
                    <span className="shrink-0 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 [@media(pointer:coarse)]:opacity-100">
                      <IconButton icon={Unlink} label={`Remove ${one.key} from this task`} size="sm" onClick={() => void store.patchTask(one.id, { parentId: null, stage: null })} />
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {writes &&
        (adding ? (
          <input
            autoFocus
            value={title}
            maxLength={500}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => title.trim() === "" && setAdding(false)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void add();
              if (event.key === "Escape") {
                event.stopPropagation();
                setAdding(false);
              }
            }}
            aria-label="New subtask"
            placeholder="Add a subtask, then Enter"
            className={`${FIELD} mt-1 w-full`}
          />
        ) : (
          <button type="button" onClick={() => setAdding(true)} className={ADD_LINE}>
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
