import { addDays } from "@reemoat/protocol";
import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "../../ui/bits";
import type { LayoutProps } from "../board/Board";
import { usePhone } from "../hooks";
import { DueDate, StatusMark, taskKey } from "../parts";
import { href } from "../route";
import { closed, dayWords, localDay } from "../ties";
import type { Task } from "../types";
import { barOf, DAY_WIDTH, daysBetween, filled, monthWords, spanOf, split, type Span } from "./dates";
import { useSettled } from "./groups";
import { openFromLink } from "./open";

const Bar = memo(function Bar({ task, first, days, label }: { task: Task; first: string; days: number; label: number }): ReactNode {
  const { from, to } = barOf(task);
  const left = daysBetween(first, from);
  const start = Math.max(0, left);
  const end = Math.min(days - 1, daysBetween(first, to));
  const said = from === to ? dayWords(from) : `${dayWords(from)} to ${dayWords(to)}`;
  return (
    <div className="group/row flex h-9 border-b border-edge bg-surface hover:bg-raised [content-visibility:auto] [contain-intrinsic-size:auto_2.25rem]">
      <a href={href.task(task.id)} onClick={(event) => openFromLink(event, task.id)} data-row={task.id} title={`${taskKey(task)} ${task.title}, ${said}`} className="sticky left-0 z-10 flex shrink-0 items-center gap-2 border-r border-edge bg-surface px-2 text-sm group-hover/row:bg-raised" style={{ width: label }}>
        <StatusMark status={task.status} />
        <span className="hidden w-14 shrink-0 truncate text-2xs text-faint tabular-nums sm:block">{taskKey(task)}</span>
        <span className="min-w-0 flex-1 truncate">{task.title}</span>
        <span className="sr-only">{said}</span>
      </a>
      <div className="relative shrink-0" style={{ width: days * DAY_WIDTH }}>
        {end >= start && (
          <span aria-hidden="true" className={`absolute top-2 h-5 rounded-md ${closed(task) ? "bg-edge-strong" : "bg-series-1"}`} style={{ left: start * DAY_WIDTH + 1, width: (end - start + 1) * DAY_WIDTH - 2 }} />
        )}
      </div>
    </div>
  );
});

function Head({ span, label, today }: { span: Span; label: number; today: string }): ReactNode {
  const days = useMemo(() => Array.from({ length: span.days }, (_, index) => addDays(span.first, index)), [span.first, span.days]);
  const months = useMemo(() => {
    const out: { first: string; count: number }[] = [];
    for (const one of days) {
      const last = out.at(-1);
      if (last !== undefined && last.first.slice(0, 7) === one.slice(0, 7)) last.count += 1;
      else out.push({ first: one, count: 1 });
    }
    return out;
  }, [days]);
  return (
    <div className="sticky top-0 z-20 flex border-b border-edge bg-raised">
      <div className="sticky left-0 z-10 shrink-0 border-r border-edge bg-raised px-2 text-2xs font-semibold text-muted" style={{ width: label }}>
        <span className="flex h-11 items-end pb-1">Task</span>
      </div>
      <div className="flex flex-col">
        <div className="flex h-5">
          {months.map((one) => (
            <div key={one.first} className="overflow-clip" style={{ width: one.count * DAY_WIDTH }}>
              <span className="sticky inline-block pl-1 text-2xs leading-5 font-semibold whitespace-nowrap text-muted" style={{ left: label }}>{monthWords(one.first, span.first)}</span>
            </div>
          ))}
        </div>
        <div className="flex h-6">
          {days.map((one) => (
            <div key={one} className={`flex shrink-0 items-start justify-center text-2xs tabular-nums ${one === today ? "rounded-full bg-today font-bold text-fg" : "text-faint"}`} style={{ width: DAY_WIDTH }}>
              {Number(one.slice(8))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Gantt({ groups }: LayoutProps): ReactNode {
  const phone = usePhone();
  const settled = useSettled();
  const scroller = useRef<HTMLDivElement | null>(null);
  const [limit, setLimit] = useState(80);
  const [loose, setLoose] = useState(50);
  const tasks = groups[0]?.tasks;
  const { dated, undated } = useMemo(() => split(tasks ?? []), [tasks]);
  const today = localDay(Date.now());
  const [width, setWidth] = useState(0);
  const label = phone ? 140 : 260;
  const span = useMemo(() => filled(spanOf(dated, today), Math.ceil((width - label) / DAY_WIDTH)), [dated, today, width, label]);
  useLayoutEffect(() => {
    const node = scroller.current;
    if (node === null) return;
    const read = (): void => setWidth(node.clientWidth);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  // Opened at today, a few days of the past still in sight.
  useLayoutEffect(() => {
    if (scroller.current !== null) scroller.current.scrollLeft = Math.max(0, (daysBetween(span.first, today) - 3) * DAY_WIDTH);
  }, [span.first, today]);
  return (
    <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-x-contain">
      <div ref={scroller} className="max-h-[70dvh] min-w-0 overscroll-x-contain overflow-auto border-b border-edge" role="region" aria-label="Dates" tabIndex={0}>
        <div className="relative w-max">
          <Head span={span} label={label} today={today} />
          <div aria-hidden="true" className="absolute top-11 bottom-0 w-0.5 bg-mark" style={{ left: label + (daysBetween(span.first, today) + 0.5) * DAY_WIDTH }} />
          {dated.slice(0, settled ? limit : 20).map((task) => (
            <Bar key={task.id} task={task} first={span.first} days={span.days} label={label} />
          ))}
        </div>
        {dated.length === 0 && <p className="p-4 text-sm text-muted">No task here has a date.</p>}
        {settled && dated.length > limit && (
          <Button size="sm" tone="ghost" className="sticky left-0" onClick={() => setLimit(limit + 100)}>
            Show more ({dated.length - limit})
          </Button>
        )}
      </div>
      {undated.length > 0 && (
        <section aria-label="Without dates">
          <h2 className="flex h-9 items-center gap-2 border-b border-edge bg-raised px-2 text-xs font-semibold">
            Without dates <span className="font-normal text-muted tabular-nums">{undated.length}</span>
          </h2>
          {undated.slice(0, settled ? loose : 10).map((task) => (
            <a key={task.id} href={href.task(task.id)} onClick={(event) => openFromLink(event, task.id)} data-row={task.id} className="flex min-h-11 items-center gap-2 border-b border-edge bg-surface px-2 text-sm hover:bg-raised sm:min-h-9">
              <StatusMark status={task.status} />
              <span className="hidden w-20 shrink-0 text-2xs text-faint sm:block">{taskKey(task)}</span>
              <span className="min-w-0 flex-1 truncate">{task.title}</span>
              <DueDate task={task} now={Date.now()} />
            </a>
          ))}
          {settled && undated.length > loose && (
            <Button size="sm" tone="ghost" onClick={() => setLoose(loose + 100)}>
              Show more ({undated.length - loose})
            </Button>
          )}
        </section>
      )}
    </div>
  );
}
