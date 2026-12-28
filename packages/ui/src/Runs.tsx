import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

/** A dialog's one line about what it shows, whole in its title, with a mark at the right. */
export function Caption({ words, mark }: { words: string; mark?: ReactNode }): ReactNode {
  return (
    <div className="flex min-w-0 shrink-0 items-center gap-2">
      <span className="min-w-0 flex-1 truncate text-sm text-muted" title={words}>{words}</span>
      {mark}
    </div>
  );
}

/** Figures side by side: three across, or four (two by two on a phone). */
export function Figures({ across, children }: { across: 2 | 3 | 4; children: ReactNode }): ReactNode {
  return <div className={`grid shrink-0 gap-4 ${across === 4 ? "grid-cols-2 sm:flex sm:justify-between" : across === 3 ? "grid-cols-3" : "grid-cols-2"}`}>{children}</div>;
}

/** A small heading and what stands under it. */
export function Part({ title, children }: { title?: string; children: ReactNode }): ReactNode {
  return (
    <section className="flex min-w-0 shrink-0 flex-col gap-1">
      {title !== undefined && <h3 title={title} className="truncate text-2xs font-semibold text-faint tabular-nums">{title}</h3>}
      {children}
    </section>
  );
}

/** A search and, under it, what narrows it; `count` says how much is left. */
export function Narrowing({ search, picks, count }: { search: ReactNode; picks: ReactNode; count: string | null }): ReactNode {
  return (
    <div className="flex shrink-0 flex-col gap-2">
      {search}
      {(picks !== null || count !== null) && (
        <div className="flex min-h-8 min-w-0 flex-wrap items-center gap-1">
          {picks}
          {count !== null && <span role="status" className="ml-auto text-2xs text-muted tabular-nums">{count}</span>}
        </div>
      )}
    </div>
  );
}

/** Names and their values in two columns; a null value takes no line. */
export function Facts({ rows }: { rows: readonly (readonly [string, string | null])[] }): ReactNode {
  return (
    <dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-2 gap-y-1 text-xs">
      {rows.map(([name, value]) =>
        value === null ? null : (
          <div key={name} className="contents">
            <dt className="text-muted">{name}</dt>
            <dd className="min-w-0 wrap-anywhere tabular-nums">{value}</dd>
          </div>
        ),
      )}
    </dl>
  );
}

export function Failure({ code, children }: { code: string; children: ReactNode }): ReactNode {
  return (
    <p className="rounded-md bg-del px-4 py-2 text-xs text-fg wrap-anywhere">
      <strong className="text-del-ink">{code}</strong>: {children}
    </p>
  );
}

export function RunLines({ children }: { children: ReactNode }): ReactNode {
  return <ul className="flex min-w-0 flex-col divide-y divide-edge">{children}</ul>;
}

const COLUMNS = "sm:[@media(pointer:fine)]:grid sm:grid-cols-[2.5rem_minmax(0,1fr)_4.5rem_7.5rem_7rem_3rem_3.25rem] sm:items-center sm:gap-x-2";
const COVERED = "group-hover/run:invisible group-has-[:focus-visible]/run:invisible";
const TONE = { muted: "text-muted", live: "text-live-ink", danger: "text-danger" } as const;

/** One run of a list: columns from 640 up under a pointer, else two lines. `act` comes over the row's end on hover and stands there under a finger. */
export function RunLine({
  time,
  words,
  whole,
  agent,
  model,
  how,
  tone,
  tokens,
  cost,
  label,
  onPress,
  act,
}: {
  time: string;
  words: string;
  /** `words` uncut, for the title. */
  whole: string;
  agent: string;
  model: string;
  how: string;
  tone: keyof typeof TONE;
  tokens: string;
  cost: string;
  label: string;
  onPress?: () => void;
  act?: ReactNode;
}): ReactNode {
  const acting = act !== undefined && act !== false;
  const body = (
    <>
      <span className={`hidden min-w-0 ${COLUMNS}`}>
        <span className="text-muted">{time}</span>
        <span title={whole} className="truncate text-fg">{words}</span>
        <span title={agent} className="truncate">{agent}</span>
        <span title={model} className="truncate text-muted">{model === "" ? "—" : model}</span>
        <span title={how} className={`truncate ${TONE[tone]}`}>{how}</span>
        <span className="text-right text-muted">{tokens}</span>
        <span className={`text-right ${acting ? COVERED : ""}`}>{cost}</span>
      </span>
      <span className="flex min-w-0 flex-col sm:[@media(pointer:fine)]:hidden">
        <span className="flex min-w-0 items-center gap-2">
          <span title={whole} className="min-w-0 flex-1 truncate text-sm text-fg">{words}</span>
          <span className="text-fg">{cost}</span>
        </span>
        <span className={`flex min-w-0 items-center gap-1 text-muted ${acting ? "pr-8" : ""}`}>
          <span title={model === "" ? agent : `${agent} · ${model}`} className="min-w-0 truncate">{`${time} · ${agent}`}</span>
          <span className={`shrink-0 ${TONE[tone]}`}>{`· ${how}`}</span>
          {tokens !== "" && tokens !== "—" && <span className="shrink-0">{`· ${tokens}`}</span>}
        </span>
      </span>
    </>
  );
  const box = "block min-h-8 min-w-0 flex-1 rounded-md py-2 text-left text-xs tabular-nums [@media(pointer:coarse)]:min-h-11";
  return (
    <li className="group/run relative flex min-w-0">
      {onPress === undefined ? (
        <div className={box}>{body}</div>
      ) : (
        <button type="button" onClick={onPress} aria-label={label} className={`tap press [@media(hover:hover)]:group-hover/run:bg-raised ${box}`}>
          {body}
        </button>
      )}
      {acting && (
        <span className="absolute right-0 bottom-2 flex opacity-0 group-hover/run:opacity-100 group-has-[:focus-visible]/run:opacity-100 sm:[@media(pointer:fine)]:inset-y-0 sm:[@media(pointer:fine)]:items-center [@media(pointer:coarse)]:opacity-100">
          {act}
        </span>
      )}
    </li>
  );
}

/** Keeps its scroller at the end while `mark` grows, unless the reader has scrolled up. */
export function Following({ on, mark, children }: { on: boolean; mark: number; children: ReactNode }): ReactNode {
  const box = useRef<HTMLDivElement | null>(null);
  const atEnd = useRef(false);
  const seen = useRef(mark);
  const scroller = useRef<HTMLElement | null>(null);
  const ended = (node: HTMLElement): boolean => node.scrollHeight - node.scrollTop - node.clientHeight < 8;
  useEffect(() => {
    let node = box.current?.parentElement ?? null;
    while (node !== null && !/auto|scroll/.test(getComputedStyle(node).overflowY)) node = node.parentElement;
    scroller.current = node;
    if (node === null) return;
    const read = (): void => void (atEnd.current = ended(node));
    node.addEventListener("scroll", read, { passive: true });
    return () => node.removeEventListener("scroll", read);
  }, []);
  useLayoutEffect(() => {
    const node = scroller.current;
    if (node === null) return;
    // What was read before this commit says whether the reader stood at the end.
    if (on && seen.current > 0 && mark > seen.current && atEnd.current) node.scrollTop = node.scrollHeight;
    seen.current = mark;
    atEnd.current = mark > 0 && ended(node);
  });
  return (
    <div ref={box} className="min-w-0 shrink-0">
      {children}
    </div>
  );
}
