import { MenuNothing, MenuSearch, Valued } from "@reemoat/ui";
import { Check, Plus, SquarePen, X } from "lucide-react";
import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { Icon, IconButton } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Popover } from "../../ui/kit/Popover";
import { useApp } from "../context";
import { useChanges } from "../board/changes";
import { LabelDot, StatusMark, taskKey } from "../parts";
import { href } from "../route";
import { closed } from "../ties";
import { LABEL_COLORS, type Task } from "../types";

const SHOWN = 40;
const ROW = "tap press flex min-h-6 w-full items-center gap-2 rounded-sm px-2 py-0.5 text-left text-sm leading-5 hover:bg-hover focus-visible:bg-hover [@media(pointer:coarse)]:min-h-11";

export interface PickRow {
  key: string;
  label: string;
  lead?: ReactNode;
  hint?: string;
  checked?: boolean;
  dim?: boolean;
  onPick: () => void;
}

export function PickPanel({ label, rows, multi = false, make, typed = false, note, nothing = "Nothing here yet…" }: { label: string; rows: readonly PickRow[]; multi?: boolean; make?: (query: string) => PickRow | null; typed?: boolean; note?: string; nothing?: string }): ReactNode {
  const [query, setQuery] = useState("");
  const field = useRef<HTMLInputElement | null>(null);
  const picked = (row: PickRow): void => {
    row.onPick();
    if (!multi || query === "") return;
    setQuery("");
    field.current?.focus();
  };
  const needle = query.trim().toLowerCase();
  const found = rows.filter((row) => needle === "" || `${row.hint ?? ""} ${row.label}`.toLowerCase().includes(needle));
  const shown = found.slice(0, SHOWN);
  const made = make?.(query.trim()) ?? null;
  const all = made === null ? shown : [...shown, made];
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const buttons = [...event.currentTarget.querySelectorAll<HTMLElement>("input, [data-row]")];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      buttons[Math.max(0, Math.min(buttons.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)))]?.focus();
    } else if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      const exact = found.find((row) => row.label.toLowerCase() === needle);
      const hit = typed ? (needle === "" ? undefined : (exact ?? made ?? undefined)) : all[0];
      if (hit !== undefined) picked(hit);
    }
  };
  return (
    <div onKeyDown={onKeyDown} className="flex flex-col">
      <MenuSearch
        ref={field}
        {...VERBATIM_FIELD}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-label={label}
        placeholder="Search"
      />
      <div role="group" aria-label={label}>
        {all.map((row) => (
          <button key={row.key} type="button" data-row="" aria-pressed={multi ? row.checked === true : undefined} onClick={() => picked(row)} className={ROW}>
            {multi && (
              <span className="inline-flex w-4 shrink-0 justify-center">{row.checked === true && <Icon as={Check} size={14} />}</span>
            )}
            {row.lead}
            {row.hint !== undefined && <span className="shrink-0 text-2xs text-faint tabular-nums">{row.hint}</span>}
            <span className={`min-w-0 flex-1 truncate ${row.dim === true ? "text-muted line-through" : ""}`}>{row.label}</span>
          </button>
        ))}
        {all.length === 0 && (rows.length === 0 ? <MenuNothing note={nothing} /> : <p className="px-2.5 py-2 text-sm text-faint">No match</p>)}
        {note !== undefined && <p className="px-2.5 py-1 text-2xs text-faint">{note}</p>}
        {found.length > shown.length && <p className="px-2.5 py-1 text-2xs text-faint">Type to narrow the list</p>}
      </div>
    </div>
  );
}

export function TaskPopover({ anchor, label, without, onPick, onClose, note, make }: { anchor: RefObject<Element | null>; label: string; without: ReadonlySet<string>; onPick: (task: Task) => void; onClose: () => void; note?: string; make?: () => void }): ReactNode {
  const { state } = useApp();
  const rows = state.tasks
    .filter((one) => !without.has(one.id))
    .sort((a, b) => Number(closed(a)) - Number(closed(b)) || b.updatedAt - a.updatedAt)
    .map((one): PickRow => ({
      key: one.id,
      label: one.title,
      hint: taskKey(one),
      lead: <StatusMark status={one.status} size={13} />,
      dim: closed(one),
      onPick: () => {
        onClose();
        onPick(one);
      },
    }));
  return (
    <Popover anchor={anchor} label={label} holds="rows" {...(rows.length > 0 && { width: "22rem" })} onClose={onClose}>
      {rows.length === 0 ? <MenuNothing note={make === undefined || state.tasks.length > 0 ? "No other tasks yet…" : "No tasks yet…"} {...(make !== undefined && state.tasks.length === 0 && { act: { icon: SquarePen, label: "New task", onPress: () => (onClose(), make()) } })} /> : <PickPanel label={label} rows={rows} {...(note === undefined ? {} : { note })} />}
    </Popover>
  );
}

export function LabelsPopover({ anchor, task, onClose }: { anchor: RefObject<Element | null>; task: Task; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const changes = useChanges();
  const set = (ids: string[]): void => void changes.store.patchTask(task.id, { labelIds: ids });
  const now = (): string[] => store.get().tasks.find((one) => one.id === task.id)?.labelIds ?? task.labelIds;
  const mine = state.tasks.find((one) => one.id === task.id)?.labelIds ?? task.labelIds;
  const rows = state.labels.map((label): PickRow => ({
    key: label.id,
    label: label.name,
    lead: <LabelDot color={label.color} />,
    checked: mine.includes(label.id),
    onPick: () => set(now().includes(label.id) ? now().filter((id) => id !== label.id) : [...now(), label.id]),
  }));
  const make = (typed: string): PickRow | null => {
    if (typed === "" || state.labels.some((one) => one.name.toLowerCase() === typed.toLowerCase())) return null;
    return {
      key: "new",
      label: `Create “${typed}”`,
      lead: <Icon as={Plus} size={14} className="text-muted" />,
      onPick: () =>
        void store.createLabel(typed.slice(0, 60), LABEL_COLORS[(state.labels.length + 1) % LABEL_COLORS.length]!).then((made) => {
          if (made !== null && !now().includes(made.id)) set([...now(), made.id]);
        }),
    };
  };
  return (
    <Popover anchor={anchor} label="Labels" holds="rows" width="17rem" onClose={onClose}>
      <PickPanel label="Labels" rows={rows} multi make={make} typed nothing="No labels yet… type to make one" />
    </Popover>
  );
}

export function TaskLine({ task, onRemove, removeLabel, end }: { task: Task; onRemove?: () => void; removeLabel: string; end?: ReactNode }): ReactNode {
  return (
    <div className="group/task relative flex min-h-8 items-center gap-1 [@media(pointer:coarse)]:min-h-11">
      <a href={href.task(task.id)} title={task.title} className="tap flex min-w-0 flex-1 items-center rounded-md py-0.5 text-sm hover:underline">
        <Valued mark={<StatusMark status={task.status} size={13} />}>
          <span className="shrink-0 text-2xs text-faint tabular-nums">{taskKey(task)}</span>
          <span className={`min-w-0 truncate ${closed(task) ? "text-muted" : ""}`}>{task.title}</span>
        </Valued>
      </a>
      {end}
      {onRemove !== undefined && (
        <span className="shrink-0 opacity-0 group-focus-within/task:opacity-100 group-hover/task:opacity-100 [@media(pointer:coarse)]:opacity-100">
          <IconButton icon={X} label={removeLabel} size="sm" onClick={onRemove} />
        </span>
      )}
    </div>
  );
}
