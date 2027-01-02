import { addDays } from "@reemoat/protocol";
import { DayStrip, retire, toast } from "@reemoat/ui";
import { Calendar, Flag } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent, type ReactNode } from "react";
import { Button, Icon, IconButton } from "../../ui/bits";
import type { LayoutProps } from "../board/Board";
import { useApp } from "../context";
import { usePhone } from "../hooks";
import { StatusMark, taskKey } from "../parts";
import { href, useRoute } from "../route";
import { useShell } from "../shell/PageHeader";
import { closed, dayWords, localDay } from "../ties";
import type { Task } from "../types";
import { datePatch } from "../task/dates";
import { barOf, DAY_WIDTH, byCreation, daysBetween, monthWords, openingDay, restDay, stripOf, type Span } from "./dates";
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
  const said = !dated ? "" : from === to ? dayWords(from) : `${dayWords(from)} to ${dayWords(to)}`;
  const strip = stripOf(task, localDay(task.createdAt));
  const start = strip === null ? 0 : Math.max(0, daysBetween(first, strip.from));
  const end = strip === null ? -1 : Math.min(days - 1, daysBetween(first, strip.to));
  const flag = task.dueOn === null ? null : daysBetween(first, task.dueOn);
  const done = closed(task);
  const name = `${taskKey(task)} ${task.title}${said === "" ? "" : `, ${said}`}`;
  const [pointed, setPointed] = useState<number | null>(null);
  const down = useRef({ x: 0, y: 0 });
  const indexAt = (event: ReactMouseEvent<HTMLDivElement>): number => Math.floor((event.clientX - event.currentTarget.getBoundingClientRect().left) / DAY_WIDTH);
  const point = (event: PointerEvent<HTMLDivElement>): void => {
    if (onDate === undefined || event.pointerType !== "mouse") return;
    const index = indexAt(event);
    setPointed(index < 0 || index >= days || index === flag ? null : index);
  };
  const press = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (Math.hypot(event.clientX - down.current.x, event.clientY - down.current.y) > 4) return event.stopPropagation();
    if (onDate === undefined || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const index = indexAt(event);
    if (index < 0 || index >= days || index === flag) return;
    event.stopPropagation();
    setPointed(null);
    onDate(task, addDays(first, index));
  };
  const due = pointed === null ? "" : `Due ${dayWords(addDays(first, pointed))}`;
  return (
    <div onClick={throughLink} className="group/row relative flex h-11 cursor-pointer [content-visibility:auto] [contain-intrinsic-size:auto_2.75rem]">
      <Edge label={label}>
        <a href={href.task(task.id)} onClick={(event) => openFromLink(event, task.id)} data-row={task.id} title={name} className="ml-3 flex min-w-0 flex-1 items-center gap-2 rounded-l-md px-2 text-sm group-hover/row:bg-hover focus-visible:-outline-offset-2! sm:ml-3">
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
        {end >= start && (
          <span data-bar="" title={onDate === undefined ? name : undefined} className={`absolute top-1/2 h-7 -translate-y-1/2 rounded-capsule ${done ? "bg-edge-strong/25" : "bg-series-1/20"}`} style={{ left: start * DAY_WIDTH + 3, width: (end - start + 1) * DAY_WIDTH - 6 }} />
        )}
        {flag !== null && flag >= 0 && flag < days && (
          <span data-flag="" title={name} className={`absolute top-1/2 flex h-7 -translate-y-1/2 items-center justify-center ${done ? "text-edge-strong" : "text-mark"}`} style={{ left: flag * DAY_WIDTH, width: DAY_WIDTH }}>
            <Icon as={Flag} size={16} className="fill-current" />
          </span>
        )}
        {pointed !== null && <button key={pointed} ref={announce} type="button" tabIndex={-1} aria-label={due} title={due} className="absolute top-1/2 h-7 -translate-y-1/2 rounded-capsule bg-chosen ring-1 ring-series-1/60 ring-inset" style={{ left: pointed * DAY_WIDTH, width: DAY_WIDTH }} />}
      </div>
    </div>
  );
});

const LINE = 1.5;
const GLIDE_MS = 300;

const TAIL = <span aria-hidden="true" className="absolute top-[calc(100%+0.375rem)] left-1/2 h-[calc(0.25rem+1px)] -translate-x-1/2 bg-series-1/55" style={{ width: LINE }} />;

const Ground = memo(function Ground({ first, count, left, now }: { first: string; count: number; left: number; now: number }): ReactNode {
  const all = Array.from({ length: count }, (_, at) => addDays(first, at));
  return (
    <>
      {all.map((day, at) => restDay(day) && <span key={day} data-day={day} aria-hidden="true" className="pointer-events-none absolute inset-y-0 bg-hover" style={{ left: left + at * DAY_WIDTH, width: DAY_WIDTH }} />)}
      {all.map((day, at) => day.endsWith("-01") && <span key={day} aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px bg-edge" style={{ left: left + at * DAY_WIDTH }} />)}
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 bg-series-1/55" style={{ left: now, width: LINE }} />
    </>
  );
});

const pageOf = (width: number): number => Math.ceil(Math.max(width, DAY_WIDTH) / DAY_WIDTH / 7) * 7;

export function Gantt({ groups, writes, definition }: LayoutProps): ReactNode {
  const { store } = useApp();
  const phone = usePhone();
  const settled = useSettled();
  const scroller = useRef<HTMLDivElement | null>(null);
  const route = useRoute();
  const { motion = null } = useShell();
  const moving = useRef(false);
  moving.current = motion !== null;
  const tabbed = route.page === "mine" || route.page === "projects";
  const [limit, setLimit] = useState(100);
  const tasks = groups[0]?.tasks;
  const unsorted = definition.sort.key === "manual";
  const { ordered, keys } = useMemo(() => {
    const all = tasks ?? [];
    const ordered = unsorted ? byCreation(all) : all;
    return { ordered, keys: longest(ordered.map(taskKey)) };
  }, [tasks, unsorted]);
  const setDue = useCallback(
    async (task: Task, day: string): Promise<void> => {
      const patch = datePatch(task, "due", day);
      const back = { ...(patch.startOn !== undefined && { startOn: task.startOn }), dueOn: task.dueOn };
      const key = `dated:${task.id}`;
      toast("ok", `Due ${dayWords(day)}`, { label: "Undo", onPress: () => void store.patchTask(task.id, back) }, key);
      await store.patchTask(task.id, patch);
      if (store.get().tasks.find((one) => one.id === task.id)?.dueOn !== day) retire(key);
    },
    [store],
  );
  const today = localDay(Date.now());
  const opening = phone ? addDays(today, -1) : openingDay(today);
  const label = phone ? 140 : 250;
  const [width, setWidth] = useState(0);
  const [middle, setMiddle] = useState(today);
  const [spare] = useState(() => pageOf(window.innerWidth));
  const [span, setSpan] = useState<Span>(() => ({ first: addDays(opening, -spare), days: 3 * spare }));
  const [week, setWeek] = useState(() => spare / 7);
  const [away, setAway] = useState(false);
  const held = useRef(0);
  const shown = useRef(span);
  const glide = useRef(0);
  const look = useCallback(() => {
    const node = scroller.current;
    if (node === null || held.current !== 0) return;
    const page = pageOf(node.clientWidth - label);
    const seen = Math.floor(node.scrollLeft / DAY_WIDTH);
    const before = seen < page ? 2 * page : 0;
    const after = span.days - seen - page < page ? 2 * page : 0;
    if (before + after > 0) {
      held.current = before * DAY_WIDTH;
      setSpan({ first: addDays(span.first, -before), days: span.days + before + after });
    }
    setWeek(Math.floor((seen + before) / 7));
    const sight = node.clientWidth - label;
    setMiddle(addDays(span.first, seen + Math.floor((Math.max(1, Math.round(sight / DAY_WIDTH)) - 1) / 2)));
    const at = daysBetween(span.first, today) * DAY_WIDTH - node.scrollLeft;
    setAway((was) => (was ? at + DAY_WIDTH / 2 <= 0 || at + DAY_WIDTH / 2 >= sight : at + DAY_WIDTH <= 0 || at >= sight));
  }, [span, label, today]);
  const stop = useCallback(() => cancelAnimationFrame(glide.current), []);
  useEffect(() => stop, [stop]);
  const home = (): void => {
    const node = scroller.current;
    if (node === null) return;
    stop();
    node.focus({ preventScroll: true });
    const target = (): number => daysBetween(shown.current.first, opening) * DAY_WIDTH;
    const way = target() - node.scrollLeft;
    if (Math.abs(way) > 3 * (node.clientWidth - label) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      node.scrollLeft = target();
      look();
      return;
    }
    const began = performance.now();
    let done = 0;
    const step = (time: number): void => {
      const part = Math.min(1, Math.max(0, (time - began) / GLIDE_MS));
      const next = Math.round(way * (1 - (1 - part) ** 3));
      node.scrollLeft += next - done;
      done = next;
      if (part < 1) glide.current = requestAnimationFrame(step);
      else node.scrollLeft = target();
    };
    glide.current = requestAnimationFrame(step);
  };
  useLayoutEffect(() => {
    const node = scroller.current;
    if (node === null) return;
    node.scrollLeft = spare * DAY_WIDTH;
    const read = (): void => {
      if (!moving.current) setWidth(node.clientWidth);
    };
    setWidth(node.clientWidth);
    const watch = new ResizeObserver(read);
    watch.observe(node);
    return () => watch.disconnect();
  }, [spare]);
  useLayoutEffect(() => {
    shown.current = span;
    if (scroller.current !== null && held.current !== 0) scroller.current.scrollLeft += held.current;
    held.current = 0;
  }, [span]);
  useLayoutEffect(() => {
    if (motion === null && scroller.current !== null) setWidth(scroller.current.clientWidth);
  }, [motion]);
  useLayoutEffect(look, [look, width]);
  const page = pageOf(width - label);
  const from = Math.max(0, week * 7 - page);
  const count = Math.max(0, Math.min(span.days, week * 7 + 7 + 2 * page) - from);
  const drawnFirst = addDays(span.first, from);
  const now = label + (daysBetween(span.first, today) + 0.5) * DAY_WIDTH - LINE / 2;
  const month = `${middle.slice(0, 7)}-01`;
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div ref={scroller} onScroll={look} onWheel={stop} onPointerDown={stop} data-pulls="" className="peer relative [overflow-anchor:none] min-h-0 flex-1 overflow-auto overscroll-x-contain outline-none!" role="region" aria-label="Dates" tabIndex={0} data-days="">
        <div className="relative flex min-h-full w-max flex-col">
          <div className={`sticky top-0 z-20 flex border-b border-edge bg-page ${tabbed ? "pt-3.5" : "pt-[0.9375rem]"}`}>
            <div className="sticky left-0 z-10 flex shrink-0 items-start bg-page pl-5" style={{ width: label }}>
              <span className="flex flex-col gap-1 whitespace-nowrap">
                <span className="text-base leading-4 font-semibold text-fg">{phone ? monthWords(month, month).slice(0, -5) : monthWords(month, month)}</span>
                {phone && <span className="text-2xs leading-7 text-faint">{month.slice(0, 4)}</span>}
              </span>
              <span className={`absolute -top-1.5 right-3 flex h-7 items-center ${away ? "" : "invisible"}`}>
                {phone ? (
                  <IconButton icon={Calendar} label="Today" title="Back to today" size="sm" onClick={home} />
                ) : (
                  <Button size="sm" tone="ghost" title="Back to today" onClick={home}>Today</Button>
                )}
              </span>
            </div>
            <div className="shrink-0 pb-2.5" style={{ width: span.days * DAY_WIDTH, paddingLeft: from * DAY_WIDTH }}>
              <DayStrip first={drawnFirst} count={count} today={today} dayWidth={DAY_WIDTH} tail={TAIL} />
            </div>
          </div>
          <div className="relative flex flex-1 flex-col">
            <Ground first={drawnFirst} count={count} left={label + from * DAY_WIDTH} now={now} />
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
            <div className="flex min-h-(--card-room) flex-1">
              <Edge label={label} />
            </div>
          </div>
        </div>
      </div>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0.5 z-30 hidden rounded-sm border-2 border-focus peer-focus-visible:block [:root[data-by=pointer]_&]:hidden!" />
    </div>
  );
}
