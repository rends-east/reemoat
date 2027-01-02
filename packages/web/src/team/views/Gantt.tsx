import { addDays } from "@reemoat/protocol";
import { DayStrip, retire, toast } from "@reemoat/ui";
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent, type ReactNode } from "react";
import { Button } from "../../ui/bits";
import type { LayoutProps } from "../board/Board";
import { useApp } from "../context";
import { usePhone } from "../hooks";
import { StatusMark, taskKey } from "../parts";
import { href } from "../route";
import { closed, dayWords, localDay } from "../ties";
import type { Task } from "../types";
import { datePatch } from "../task/dates";
import { barOf, DAY_WIDTH, daysBetween, filled, monthWords, openingDay, reaching, restDay, spanOf, split } from "./dates";
import { useSettled } from "./groups";
import { openFromLink } from "./open";

function throughLink(event: ReactMouseEvent<HTMLDivElement>): void {
  if ((event.target as Element).closest("a") !== null) return;
  const { ctrlKey, metaKey, shiftKey, altKey, button } = event;
  event.currentTarget.querySelector("a")?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey, metaKey, shiftKey, altKey, button }));
}

function longest(keys: readonly string[]): string {
  const by = new Map<string, string>();
  for (const key of keys) {
    const prefix = key.slice(0, key.lastIndexOf("-"));
    if (key.length > (by.get(prefix)?.length ?? 0)) by.set(prefix, key);
  }
  return [...by.values()].join("\n");
}

interface Grid {
  first: string;
  days: number;
  label: number;
  seen: number;
  onDate: ((task: Task, day: string) => void) | undefined;
}

const Edge = ({ label, children }: { label: number; children?: ReactNode }): ReactNode => (
  <div className="sticky left-0 z-10 flex shrink-0 border-r border-edge bg-page" style={{ width: label }}>{children}</div>
);

const announce = (node: HTMLElement | null): void => void node?.dispatchEvent(new window.PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));

const Row = memo(function Row({ task, keys, first, days, label, seen, onDate }: Grid & { task: Task; keys: string }): ReactNode {
  const dated = task.startOn !== null || task.dueOn !== null;
  const { from, to } = dated ? barOf(task) : { from: first, to: first };
  const start = Math.max(0, daysBetween(first, from));
  const end = Math.min(days - 1, daysBetween(first, to));
  const said = !dated ? "" : from === to ? dayWords(from) : `${dayWords(from)} to ${dayWords(to)}`;
  const name = `${taskKey(task)} ${task.title}${said === "" ? "" : `, ${said}`}`;
  const [pointed, setPointed] = useState<number | null>(null);
  const down = useRef({ x: 0, y: 0 });
  const indexAt = (event: ReactMouseEvent<HTMLDivElement>): number => Math.floor((event.clientX - event.currentTarget.getBoundingClientRect().left) / DAY_WIDTH);
  const taken = (index: number): boolean => dated && index >= start && index <= end;
  const point = (event: PointerEvent<HTMLDivElement>): void => {
    if (onDate === undefined || event.pointerType !== "mouse") return;
    const index = indexAt(event);
    setPointed(index < 0 || index >= days || taken(index) ? null : index);
  };
  const press = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (Math.hypot(event.clientX - down.current.x, event.clientY - down.current.y) > 4) return event.stopPropagation();
    if (onDate === undefined || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const index = indexAt(event);
    if (index < 0 || index >= days || taken(index)) return;
    event.stopPropagation();
    setPointed(null);
    onDate(task, addDays(first, index));
  };
  const due = pointed === null ? "" : `Due ${dayWords(addDays(first, pointed))}`;
  return (
    <div onClick={throughLink} className="group/row relative flex h-11 cursor-pointer [content-visibility:auto] [contain-intrinsic-size:auto_2.75rem]">
      <Edge label={label}>
        <a href={href.task(task.id)} onClick={(event) => openFromLink(event, task.id)} data-row={task.id} title={name} className="ml-3 flex min-w-0 flex-1 items-center gap-2 rounded-l-md px-2 text-sm group-hover/row:bg-hover focus-visible:-outline-offset-2! sm:ml-5">
          <StatusMark status={task.status} />
          <span className="hidden shrink-0 text-xs text-faint tabular-nums sm:grid">
            {keys.split("\n").map((wide) => (
              <span key={wide} aria-hidden="true" className="invisible col-start-1 row-start-1">{wide}</span>
            ))}
            <span className="col-start-1 row-start-1">{taskKey(task)}</span>
          </span>
          <span className="min-w-0 flex-1 truncate">{task.title}</span>
          {said !== "" && <span className="sr-only">{said}</span>}
        </a>
      </Edge>
      <div className="relative shrink-0" style={{ width: days * DAY_WIDTH }} onPointerDown={(event) => (down.current = { x: event.clientX, y: event.clientY })} onPointerMove={point} onPointerLeave={() => setPointed(null)} onClick={press}>
        <span aria-hidden="true" className="sticky block h-full rounded-r-md group-hover/row:bg-hover" style={{ left: label, width: Math.max(0, seen - label - 8) }} />
        {dated && end >= start && (
          <span data-bar="" title={name} className={`absolute top-1/2 h-7 -translate-y-1/2 rounded-capsule ${closed(task) ? "bg-edge" : "bg-today"}`} style={{ left: start * DAY_WIDTH + 3, width: (end - start + 1) * DAY_WIDTH - 6 }} />
        )}
        {pointed !== null && <button key={pointed} ref={announce} type="button" tabIndex={-1} aria-label={due} title={due} className="absolute top-1/2 h-7 -translate-y-1/2 rounded-capsule bg-chosen" style={{ left: pointed * DAY_WIDTH, width: DAY_WIDTH }} />}
      </div>
    </div>
  );
});

const LINE = 1.5;

const TAIL = <span aria-hidden="true" className="absolute top-[calc(100%+0.375rem)] left-1/2 h-[calc(0.25rem+1px)] -translate-x-1/2 bg-series-1/55" style={{ width: LINE }} />;

const Ground = memo(function Ground({ first, days, label, now }: { first: string; days: number; label: number; now: number }): ReactNode {
  const all = Array.from({ length: days }, (_, at) => addDays(first, at));
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-y-0" style={{ left: label, width: days * DAY_WIDTH }}>
      {all.map((day, at) => restDay(day) && <span key={day} className="absolute inset-y-0 bg-hover" style={{ left: at * DAY_WIDTH, width: DAY_WIDTH }} />)}
      {all.map((day, at) => day.endsWith("-01") && <span key={day} className="absolute inset-y-0 w-px bg-edge" style={{ left: at * DAY_WIDTH }} />)}
      <span className="absolute inset-y-0 bg-series-1/55" style={{ left: now, width: LINE }} />
    </div>
  );
});

export function Gantt({ groups, writes }: LayoutProps): ReactNode {
  const { store } = useApp();
  const phone = usePhone();
  const settled = useSettled();
  const scroller = useRef<HTMLDivElement | null>(null);
  const datedHere = useRef(new Set<string>());
  const [limit, setLimit] = useState(100);
  const tasks = groups[0]?.tasks;
  const { dated, ordered, keys } = useMemo(() => {
    const parts = split(tasks ?? []);
    const stays = parts.dated.filter((task) => !datedHere.current.has(task.id));
    const kept = new Set(stays);
    const rest = (tasks ?? []).filter((task) => !kept.has(task));
    const ordered = [...stays, ...rest];
    return { dated: parts.dated, ordered, keys: longest(ordered.map(taskKey)) };
  }, [tasks]);
  const setDue = useCallback(
    async (task: Task, day: string): Promise<void> => {
      const patch = datePatch(task, "due", day);
      const back = { ...(patch.startOn !== undefined && { startOn: task.startOn }), dueOn: task.dueOn };
      const key = `dated:${task.id}`;
      if (task.startOn === null && task.dueOn === null) datedHere.current.add(task.id);
      toast("ok", `Due ${dayWords(day)}`, { label: "Undo", onPress: () => void store.patchTask(task.id, back) }, key);
      await store.patchTask(task.id, patch);
      if (store.get().tasks.find((one) => one.id === task.id)?.dueOn !== day) retire(key);
    },
    [store],
  );
  const today = localDay(Date.now());
  const opening = phone ? addDays(today, -1) : openingDay(today);
  const [width, setWidth] = useState(0);
  const [middle, setMiddle] = useState(today);
  const label = phone ? 140 : 250;
  const span = useMemo(() => {
    const base = reaching(spanOf(dated, today), opening);
    return filled(base, Math.ceil((width - label) / DAY_WIDTH) + daysBetween(base.first, opening));
  }, [dated, today, opening, width, label]);
  const look = useCallback(() => {
    const node = scroller.current;
    if (node === null) return;
    const shown = Math.max(1, Math.round((node.clientWidth - label) / DAY_WIDTH));
    setMiddle(addDays(span.first, Math.round(node.scrollLeft / DAY_WIDTH) + Math.floor((shown - 1) / 2)));
  }, [span.first, label]);
  useLayoutEffect(() => {
    const node = scroller.current;
    if (node === null) return;
    const read = (): void => setWidth(node.clientWidth);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (scroller.current !== null) scroller.current.scrollLeft = daysBetween(span.first, opening) * DAY_WIDTH;
  }, [span.first, opening, width > 0]);
  useLayoutEffect(look, [look, width]);
  const now = (daysBetween(span.first, today) + 0.5) * DAY_WIDTH - LINE / 2;
  const month = `${middle.slice(0, 7)}-01`;
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div ref={scroller} onScroll={look} data-pulls="" className="peer relative min-h-0 flex-1 overflow-auto overscroll-x-contain outline-none!" role="region" aria-label="Dates" tabIndex={0} data-days="">
        <div className="relative flex min-h-full w-max flex-col">
          <div className="sticky top-0 z-20 flex border-b border-edge bg-page pt-3.5">
            <div className="sticky left-0 z-10 flex shrink-0 items-end bg-page pb-2.5 pl-5 sm:pl-7" style={{ width: label }}>
              <span className="text-base leading-7 font-semibold whitespace-nowrap text-fg">{monthWords(month, month)}</span>
            </div>
            <div className="pb-2.5">
              <DayStrip first={span.first} count={span.days} today={today} dayWidth={DAY_WIDTH} tail={TAIL} />
            </div>
          </div>
          <div className="relative flex flex-1 flex-col">
            <Ground first={span.first} days={span.days} label={label} now={now} />
            <div className="flex h-2 shrink-0">
              <Edge label={label} />
            </div>
            {ordered.slice(0, settled ? limit : 20).map((task) => (
              <Row key={task.id} task={task} keys={keys} first={span.first} days={span.days} label={label} seen={width} onDate={writes ? setDue : undefined} />
            ))}
            {settled && ordered.length > limit && (
              <div className="flex shrink-0">
                <Edge label={label}>
                  <Button size="sm" tone="ghost" className="ml-3 sm:ml-5" onClick={() => setLimit(limit + 100)}>
                    Show more ({ordered.length - limit})
                  </Button>
                </Edge>
              </div>
            )}
            <div className="flex flex-1">
              <Edge label={label} />
            </div>
          </div>
        </div>
      </div>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0.5 z-30 hidden rounded-sm border-2 border-focus peer-focus-visible:block [:root[data-by=pointer]_&]:hidden!" />
    </div>
  );
}
