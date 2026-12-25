import { Plus, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, FIELD, Icon, IconButton, menuRow } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { CHECKBOX } from "../../ui/kit/Field";
import { useApp } from "../context";
import { LabelChip, LabelDot, StatusMark, taskKey } from "../parts";
import { href } from "../route";
import { blocking, closed, hiddenWords, labelsOf, under } from "../ties";
import { LABEL_COLORS, type Task } from "../types";

const PICKED = 8;

/** Finds one task by key or title among those the page holds. */
export function TaskPicker({ label, without, onPick }: { label: string; without: ReadonlySet<string>; onPick: (task: Task) => void }): ReactNode {
  const { state } = useApp();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  if (!open) {
    return (
      <Button size="sm" tone="ghost" onClick={() => setOpen(true)} className="self-start">
        <Icon as={Plus} size={13} />
        {label}
      </Button>
    );
  }
  const needle = query.trim().toLowerCase();
  const found = state.tasks
    .filter((one) => !without.has(one.id) && `${one.key} ${one.title}`.toLowerCase().includes(needle))
    .sort((a, b) => Number(closed(a.status)) - Number(closed(b.status)) || b.updatedAt - a.updatedAt)
    .slice(0, PICKED);
  const shut = (): void => {
    setOpen(false);
    setQuery("");
  };
  const pick = (task: Task): void => {
    shut();
    onPick(task);
  };
  return (
    <div
      className="rounded-md border border-edge-strong p-1"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          shut();
        }
      }}
    >
      <div className="flex items-center gap-1">
        <input
          {...VERBATIM_FIELD}
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && found[0] !== undefined) pick(found[0]);
          }}
          aria-label={label}
          placeholder="Key or title"
          className={`${FIELD} min-w-0 flex-1`}
        />
        <IconButton icon={X} label="Close" size="sm" onClick={shut} />
      </div>
      <ul className="mt-1">
        {found.map((task) => (
          <li key={task.id}>
            <button type="button" onClick={() => pick(task)} className={`${menuRow("center")} hover:bg-raised`}>
              <StatusMark status={task.status} />
              <span className="shrink-0 text-2xs text-faint">{taskKey(task)}</span>
              <span className="min-w-0 flex-1 truncate">{task.title}</span>
            </button>
          </li>
        ))}
        {found.length === 0 && <li className="px-2 py-1 text-xs text-muted">No such task.</li>}
      </ul>
    </div>
  );
}

function TaskRow({ task, onRemove, removeLabel }: { task: Task; onRemove?: () => void; removeLabel: string }): ReactNode {
  return (
    <li className="flex items-center gap-1">
      <a href={href.task(task.id)} className="tap flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 text-xs hover:bg-raised">
        <StatusMark status={task.status} size={13} />
        <span className="shrink-0 text-faint">{taskKey(task)}</span>
        <span className={`min-w-0 truncate ${closed(task.status) ? "text-muted line-through" : ""}`}>{task.title}</span>
      </a>
      {onRemove !== undefined && <IconButton icon={X} label={removeLabel} size="sm" onClick={onRemove} />}
    </li>
  );
}

/** What it waits for, and what waits for it. */
export function Links({ task, writes }: { task: Task; writes: boolean }): ReactNode {
  const { store, state } = useApp();
  const waits = task.blockedBy.flatMap((id) => state.tasks.find((one) => one.id === id) ?? []);
  const blocks = blocking(state.tasks, task.id);
  const block = (on: Task, ids: string[]): void => void store.patchTask(on.id, { blockedBy: ids });
  // A parent, a subtask and itself are refused by the server, so they are not offered.
  const kin = under(state.tasks, task.id);
  for (let up: string | null = task.parentId; up !== null && !kin.has(up); up = state.tasks.find((one) => one.id === up)?.parentId ?? null) kin.add(up);
  const original = state.tasks.find((one) => one.id === task.duplicateOf);
  const copies = state.tasks.filter((one) => one.duplicateOf === task.id);
  const taken = state.tasks.filter((one) => one.duplicateOf !== null).map((one) => one.id);
  const empty = waits.length === 0 && blocks.length === 0 && task.hiddenBlockers === 0 && original === undefined && copies.length === 0;
  if (empty && !writes) return null;
  return (
    <section aria-label="Waits for and blocks" className="flex flex-col gap-1">
      <h3 className="text-xs text-muted">Waits for</h3>
      <ul>
        {waits.map((one) => (
          <TaskRow key={one.id} task={one} removeLabel={`Stop waiting for ${one.key}`} onRemove={writes ? () => block(task, task.blockedBy.filter((id) => id !== one.id)) : undefined} />
        ))}
      </ul>
      {task.hiddenBlockers > 0 && <p className="px-1.5 text-xs text-muted">{hiddenWords(task.hiddenBlockers, waits.length)}</p>}
      {writes && <TaskPicker label="Add a task it waits for" without={new Set([...kin, ...task.blockedBy])} onPick={(one) => block(task, [...task.blockedBy, one.id])} />}
      <h3 className="mt-2 text-xs text-muted">Blocks</h3>
      <ul>
        {blocks.map((one) => (
          <TaskRow key={one.id} task={one} removeLabel={`Stop ${one.key} waiting for this`} onRemove={writes ? () => block(one, one.blockedBy.filter((id) => id !== task.id)) : undefined} />
        ))}
      </ul>
      {writes && <TaskPicker label="Add a task that waits for this" without={new Set([...kin, ...blocks.map((one) => one.id)])} onPick={(one) => block(one, [...one.blockedBy, task.id])} />}
      {original !== undefined && (
        <>
          <h3 className="mt-2 text-xs text-muted">Duplicate of</h3>
          <ul>
            <TaskRow task={original} removeLabel="" />
          </ul>
          {writes && <p className="px-1.5 text-xs text-muted">Choosing another status removes the mark.</p>}
        </>
      )}
      {copies.length > 0 && (
        <>
          <h3 className="mt-2 text-xs text-muted">Duplicates of this</h3>
          <ul>
            {copies.map((one) => (
              <TaskRow key={one.id} task={one} removeLabel="" />
            ))}
          </ul>
        </>
      )}
      {writes && copies.length === 0 && (
        <TaskPicker
          label={original === undefined ? "Mark as a duplicate of…" : "Change the original"}
          without={new Set([task.id, ...(task.duplicateOf === null ? [] : [task.duplicateOf]), ...taken])}
          onPick={(one) => void store.patchTask(task.id, { duplicateOf: one.id })}
        />
      )}
    </section>
  );
}

export function Labels({ task, writes }: { task: Task; writes: boolean }): ReactNode {
  const { store, state } = useApp();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const own = labelsOf(task, state.labels);
  const set = (ids: string[]): void => void store.patchTask(task.id, { labelIds: ids });
  const create = async (): Promise<void> => {
    const wanted = name.trim();
    if (wanted === "") return;
    const known = state.labels.find((one) => one.name.toLowerCase() === wanted.toLowerCase());
    // Colours go round, so that new labels do not all look the same.
    const made = known ?? (await store.createLabel(wanted, LABEL_COLORS[(state.labels.length + 1) % LABEL_COLORS.length]!));
    if (made === null) return;
    setName("");
    const now = store.get().tasks.find((one) => one.id === task.id);
    if (now !== undefined && !now.labelIds.includes(made.id)) set([...now.labelIds, made.id]);
  };
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1">
        {own.map((label) => (
          <LabelChip key={label.id} label={label} />
        ))}
        {writes ? (
          <Button size="sm" tone="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Done" : own.length === 0 ? "Add" : "Edit"}
          </Button>
        ) : (
          own.length === 0 && <span className="text-muted">None</span>
        )}
      </div>
      {open && (
        <div className="rounded-md border border-edge-strong p-1">
          <ul className="max-h-48 overflow-y-auto">
            {state.labels.map((label) => (
              <li key={label.id}>
                <label className="tap flex min-h-8 items-center gap-2 rounded-md px-1.5 text-xs hover:bg-raised">
                  <input
                    type="checkbox"
                    className={CHECKBOX}
                    checked={task.labelIds.includes(label.id)}
                    onChange={(event) => set(event.target.checked ? [...task.labelIds, label.id] : task.labelIds.filter((id) => id !== label.id))}
                  />
                  <LabelDot color={label.color} />
                  <bdi className="min-w-0 truncate">{label.name}</bdi>
                </label>
              </li>
            ))}
          </ul>
          <input
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void create();
            }}
            aria-label="New label"
            placeholder="New label, then Enter"
            className={`${FIELD} mt-1 w-full`}
          />
        </div>
      )}
    </div>
  );
}
