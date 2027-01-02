import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { MenuNothing, type Nothing } from "./MenuNothing.js";
import { MenuSearch } from "./MenuSearch.js";
import { COARSE, Floating, NARROW, useMedia } from "./Floating.js";
import { ChevronLeftGlyph, ChevronRightGlyph, MinusGlyph, TickGlyph } from "./glyphs.js";
import { Icon } from "./Icon.js";
import { listNavKey, nextOptionIndex } from "./keys.js";
import { menuRow } from "./menuRow.js";
import { resolvePath, searchMenu, tidy, typeahead, type MenuItem } from "./menuModel.js";
import { inTriangle, type Point, type Rect } from "./place.js";

export type { MenuItem } from "./menuModel.js";

const NONE: Nothing = { note: "Nothing here yet…" };
const GRACE_MS = 120;
const PLAIN = "tap press text-fg hover:bg-hover focus-visible:bg-hover disabled:text-muted disabled:hover:bg-transparent";
const HURTS = "tap press text-danger hover:bg-danger/10 focus-visible:bg-danger/10 disabled:text-muted";
const ROW = `${menuRow("start")} ${PLAIN}`;
const DANGER = `${menuRow("start")} ${HURTS}`;
const GLYPH = "inline-flex h-5 w-4 shrink-0 items-center justify-center";
const SIZES: Record<"usual" | "large", { row: string; danger: string; glyph: string; lead: string; sign: 14 | 16; mark: 14 | 16 }> = {
  usual: { row: ROW, danger: DANGER, glyph: GLYPH, lead: GLYPH, sign: 14, mark: 14 },
  large: { row: `${menuRow("start", true)} ${PLAIN}`, danger: `${menuRow("start", true)} ${HURTS}`, glyph: "inline-flex h-6 w-4.5 shrink-0 items-center justify-center", lead: "inline-flex h-6 w-4.5 shrink-0 items-center justify-center [&>svg]:size-4.5", sign: 16, mark: 16 },
};

const ROWS = "[data-row]:not([aria-disabled='true']):not(:disabled)";

function Lead({ item, kept, marks, size }: { item: Extract<MenuItem, { kind: "act" | "sub" | "pick" }>; kept: boolean; marks: boolean; size: (typeof SIZES)["usual"] }): ReactNode {
  const GLYPH = marks ? `${size.lead} min-w-5` : size.lead;
  const icon = item.kind === "pick" ? undefined : item.icon;
  return (
    <>
      {kept && icon === undefined && item.mark === undefined && <span aria-hidden="true" className={GLYPH} />}
      {icon !== undefined && (
        <span className={GLYPH}>
          <Icon as={icon} size={size.sign} />
        </span>
      )}
      {item.mark !== undefined && <span className={`${GLYPH} w-auto`}>{item.mark}</span>}
    </>
  );
}

function dangerLast(items: readonly MenuItem[]): MenuItem[] {
  const hurts = (one: MenuItem): boolean => one.kind === "act" && one.danger === true;
  if (!items.some(hurts)) return [...items];
  return [...items.filter((one) => !hurts(one)), { kind: "line" }, ...items.filter(hurts)];
}

const IN_DEV = (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV === true;

function complainOfMixedIcons(items: readonly MenuItem[]): void {
  if (!IN_DEV) return;
  let group: MenuItem[] = [];
  const check = (): void => {
    const rows = group.filter((one) => one.kind === "act" || one.kind === "sub");
    const iconed = rows.filter((one) => (one.kind === "act" || one.kind === "sub") && (one.icon !== undefined || one.mark !== undefined)).length;
    if (iconed > 0 && iconed < rows.length) console.error(`A menu group has icons in ${iconed} of ${rows.length} rows: ${rows.map((one) => (one.kind === "act" || one.kind === "sub" ? one.label : "")).join(", ")}`);
    group = [];
  };
  for (const one of items) {
    if (one.kind === "line" || one.kind === "heading") check();
    else group.push(one);
  }
  check();
}

function focusable(row: HTMLElement): HTMLElement {
  if (!row.matches("[data-custom]")) return row;
  return row.querySelector<HTMLElement>("[data-cursor='true']") ?? row.querySelector<HTMLElement>("button[tabindex='0']:not(:disabled)") ?? row.querySelector<HTMLElement>("button:not(:disabled), input") ?? row;
}

function focusRow(row: HTMLElement | undefined): void {
  if (row !== undefined) focusable(row).focus({ preventScroll: false });
}

interface LevelProps {
  items: readonly MenuItem[];
  nothing?: Nothing | undefined;
  search?: boolean;
  close: () => void;
  done: () => void;
  slide: boolean;
  onSlide: (sub: Extract<MenuItem, { kind: "sub" }>) => void;
  onBack?: () => void;
  head?: ReactNode;
  large?: boolean;
}

function Level({ items, nothing = NONE, search = false, close, done, slide, onSlide, onBack, head, large = false }: LevelProps): ReactNode {
  const size = SIZES[large && !slide ? "large" : "usual"];
  const wrap = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const frame = useRef<number | undefined>(undefined);
  const held = useRef<number | null>(null);
  const typed = useRef({ text: "", at: 0 });
  const last = useRef<Point>({ x: 0, y: 0 });
  const exit = useRef<Point>({ x: 0, y: 0 });
  const fly = useRef<HTMLDivElement | null>(null);
  const anchors = useRef(new Map<number, { current: Element | null }>());

  const still = useCallback((): void => {
    window.clearTimeout(timer.current);
    if (frame.current !== undefined) window.cancelAnimationFrame(frame.current);
    held.current = null;
  }, []);
  useEffect(() => still, [still]);

  const ordered = useMemo(() => dangerLast(items), [items]);
  const found = useMemo(() => searchMenu(ordered, query), [ordered, query]);
  const shown = useMemo(() => {
    const tidied = tidy(found.shown);
    complainOfMixedIcons(tidied);
    return tidied;
  }, [found]);
  const kept = shown.some((one) => (one.kind === "act" || one.kind === "sub" ? one.icon !== undefined : false) || ((one.kind === "act" || one.kind === "sub" || one.kind === "pick") && one.mark !== undefined));
  const take = found.take;
  const marks = ordered.some((one) => (one.kind === "act" || one.kind === "sub" || one.kind === "pick") && one.mark !== undefined);
  const [inField, setInField] = useState(false);
  const taken = (index: number): string => (inField && index === take ? "bg-hover" : "");

  const anchorOf = (index: number): { current: Element | null } => {
    let held = anchors.current.get(index);
    if (held === undefined) {
      held = { current: null };
      anchors.current.set(index, held);
    }
    return held;
  };

  const rows = (): HTMLElement[] => (wrap.current === null ? [] : Array.from(wrap.current.querySelectorAll<HTMLElement>(ROWS)));
  const focusNext = useRef(false);

  const openSub = (index: number): void => {
    still();
    const item = shown[index];
    if (item?.kind !== "sub") return;
    if (slide) {
      onSlide(item);
      return;
    }
    if (open === index) {
      focusRow(fly.current?.querySelector<HTMLElement>(ROWS) ?? undefined);
      return;
    }
    focusNext.current = true;
    setOpen(index);
  };
  const settle = (index: number): void => {
    still();
    frame.current = window.requestAnimationFrame(() => {
      if (shown[index]?.kind === "sub") {
        focusNext.current = false;
        setOpen(index);
      } else setOpen(null);
    });
  };
  const towards = (to: Point, from: Point): boolean => {
    const edge = fly.current?.getBoundingClientRect();
    const own = wrap.current?.getBoundingClientRect();
    if (edge === undefined || own === undefined) return false;
    const right = edge.left >= own.left;
    const side = right ? 1 : -1;
    const across = (to.x - exit.current.x) * side;
    const step = (to.x - from.x) * side;
    if (across <= 0 || across < Math.abs(to.y - exit.current.y) || step < 0 || (step === 0 && Math.abs(to.y - from.y) > 1)) return false;
    const x = right ? edge.left : edge.right;
    return inTriangle(to, exit.current, { x, y: edge.top }, { x, y: edge.bottom });
  };
  const wait = (index: number): void => {
    still();
    held.current = index;
    timer.current = window.setTimeout(() => settle(index), GRACE_MS);
  };
  const hover = (index: number, event: ReactPointerEvent): void => {
    if (slide || event.pointerType !== "mouse") return;
    if (open === index) still();
    else if (open !== null && towards({ x: event.clientX, y: event.clientY }, last.current)) wait(index);
    else settle(index);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (!(event.target instanceof Node) || wrap.current?.contains(event.target) !== true) return;
    const field = event.target instanceof HTMLInputElement;
    const list = rows();
    const current = list.findIndex((row) => row === document.activeElement || row.contains(document.activeElement));
    const nav = listNavKey({
      key: event.key,
      shiftKey: event.shiftKey,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
      isComposing: event.nativeEvent.isComposing,
      keyCode: event.keyCode,
    });
    if (field && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (query !== "") setQuery("");
      else onBack === undefined ? close() : onBack();
      return;
    }
    if (field && event.key === "Enter") {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      list.find((row) => Number(row.dataset["index"]) === take)?.click();
      return;
    }
    if (nav !== null && !(field && (nav === "first" || nav === "last"))) {
      const at = nextOptionIndex(nav, current, list.length);
      if (at === null) return;
      event.preventDefault();
      event.stopPropagation();
      focusRow(list[at]);
      return;
    }
    if (field) return;
    if (event.key === "ArrowRight") {
      const index = Number(list[current]?.dataset["index"]);
      if (shown[index]?.kind === "sub") {
        event.preventDefault();
        event.stopPropagation();
        openSub(index);
      }
      return;
    }
    if (event.key === "ArrowLeft" && onBack !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      onBack();
      return;
    }
    const mid = event.key === " " && typed.current.text !== "" && Date.now() - typed.current.at <= 700;
    if (event.key.length === 1 && (event.key !== " " || mid) && !event.metaKey && !event.ctrlKey && !event.altKey) {
      if (search) {
        wrap.current?.querySelector<HTMLInputElement>("input")?.focus();
        return;
      }
      const now = Date.now();
      const text = now - typed.current.at > 700 ? event.key : typed.current.text + event.key;
      typed.current = { text, at: now };
      const named = list.map((row) => row.dataset["label"] ?? "");
      const also = list.flatMap((row) => (row.dataset["words"] ?? "").split(" ").filter((word) => word !== "").map((word) => ({ word, row })));
      const found = typeahead(named, current, text);
      const other = found === null ? typeahead(also.map((one) => one.word), -1, text) : null;
      const at = found ?? (other === null ? null : list.indexOf(also[other]!.row));
      if (at !== null) {
        event.preventDefault();
        event.stopPropagation();
        focusRow(list[at]);
      }
    }
  };

  const openItem = open === null ? undefined : shown[open];
  return (
    <div
      ref={wrap}
      data-level=""
      tabIndex={-1}
      className="outline-none"
      onKeyDown={onKeyDown}
      onPointerMove={(event) => {
        if (!(event.target instanceof Node) || wrap.current?.contains(event.target) !== true) return;
        const to = { x: event.clientX, y: event.clientY };
        const from = last.current;
        last.current = to;
        const index = held.current;
        if (index === null || (to.x === from.x && to.y === from.y)) return;
        if (towards(to, from)) wait(index);
        else settle(index);
      }}
    >
      {head}
      {items.length === 0 && <MenuNothing note={nothing.note} act={nothing.act && { ...nothing.act, onPress: () => (close(), nothing.act!.onPress()) }} />}
      {search && items.length > 0 && (
        <MenuSearch
          role="searchbox"
          aria-label="Search"
          placeholder="Search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onFocus={() => setInField(true)}
          onBlur={() => setInField(false)}
        />
      )}
      {items.length > 0 && shown.length === 0 && <p className="px-2 py-2 text-sm text-faint">No match</p>}
      {shown.map((item, index) => {
        const name = `${item.kind}:${item.kind === "line" ? "" : item.label}`;
        const twin = shown.slice(0, index).filter((one) => `${one.kind}:${one.kind === "line" ? "" : one.label}` === name).length;
        const key = `${name}#${twin}`;
        if (item.kind === "line") return <div key={key} role="separator" aria-label={item.label} className="py-1"><div className="h-px bg-edge" /></div>;
        if (item.kind === "heading")
          return (
            <p key={key} role="presentation" data-lead={index === 0 && head === undefined ? "" : undefined} className="px-2 pt-4 pb-1 text-2xs font-semibold text-faint">
              {item.label}
            </p>
          );
        if (item.kind === "custom")
          return (
            <div key={key} data-custom data-row="custom" role="group" aria-label={item.label} className={item.pad === "none" ? undefined : item.pad === true ? "p-4" : "px-1 py-1"} onPointerEnter={(event) => hover(index, event)}>
              {item.render(close, done)}
            </div>
          );
        const props = {
          type: "button" as const,
          "data-row": "",
          "data-index": index,
          "data-label": item.label,
          onPointerEnter: (event: ReactPointerEvent) => hover(index, event),
        };
        if (item.kind === "act")
          return (
            <button
              key={key}
              {...props}
              role="menuitem"
              disabled={item.disabled === true}
              className={`${item.danger === true ? size.danger : size.row} ${taken(index)}`}
              data-take={taken(index) === "" ? undefined : ""}
              onClick={() => {
                item.onPick();
                if (item.keep === "one") done();
                else close();
              }}
            >
              <Lead item={item} kept={kept} marks={marks} size={size} />
              <span className="min-w-0 flex-1" data-note={item.hint === undefined ? undefined : ""}>
                <span className="block truncate">{item.label}</span>
                {item.hint !== undefined && <span className="block text-2xs text-faint">{item.hint}</span>}
              </span>
              {item.value !== undefined && <span className="max-w-40 shrink-0 truncate text-muted">{item.value}</span>}
            </button>
          );
        if (item.kind === "pick")
          return (
            <button
              key={key}
              {...props}
              role="menuitemcheckbox"
              aria-checked={item.mixed === true ? "mixed" : item.checked}
              disabled={item.disabled === true}
              className={`${size.row} ${taken(index)}`}
              data-take={taken(index) === "" ? undefined : ""}
              onClick={() => {
                item.onPick();
                if (item.keep === "one") done();
                else if (item.keep !== true) close();
              }}
            >
              <Lead item={item} kept={kept} marks={marks} size={size} />
              <span className="min-w-0 flex-1" data-note={item.hint === undefined ? undefined : ""}>
                <span className="block truncate">{item.label}</span>
                {item.hint !== undefined && <span className="block text-2xs text-faint">{item.hint}</span>}
              </span>
              {item.value !== undefined && <span className="shrink-0 text-faint tabular-nums">{item.value}</span>}
              <span className={size.glyph}>{item.mixed === true ? <Icon as={MinusGlyph} size={size.mark} /> : item.checked && <Icon as={TickGlyph} size={size.mark} />}</span>
            </button>
          );
        return (
          <button
            key={key}
            {...props}
            ref={(node: HTMLButtonElement | null) => {
              anchorOf(index).current = node;
            }}
            role="menuitem"
            aria-haspopup="menu"
            data-words={item.words?.join(" ")}
            aria-expanded={open === index}
            className={`${size.row} ${taken(index)}`}
            data-take={taken(index) === "" ? undefined : ""}
            onClick={() => openSub(index)}
            onPointerLeave={() => {
              exit.current = last.current;
            }}
          >
            <Lead item={item} kept={kept} marks={marks} size={size} />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.value !== undefined && <span className="max-w-40 shrink-0 truncate text-muted">{item.value}</span>}
            <span className={size.glyph}>
              <span className="text-faint"><Icon as={ChevronRightGlyph} size={size.mark} /></span>
            </span>
          </button>
        );
      })}
      {openItem?.kind === "sub" && !slide && (
        <Floating
          key={open}
          anchor={anchorOf(open ?? 0)}
          mode="beside"
          role="menu"
          label={openItem.label}
          tab="close"
          panelRef={fly}
          onClose={() => setOpen(null)}
          onPointerEnter={still}
          initialFocus={(panel) => (focusNext.current ? (panel.querySelector<HTMLElement>("input") ?? panel.querySelector<HTMLElement>(ROWS)) : null)}
        >
          <Level items={openItem.items} search={openItem.search === true} close={close} done={done} slide={false} onSlide={onSlide} onBack={() => setOpen(null)} large={large} />
        </Floating>
      )}
    </div>
  );
}

export function ActionMenu({
  anchor,
  at,
  label,
  items,
  nothing,
  search = false,
  width,
  large = false,
  onClose,
}: {
  anchor?: RefObject<Element | null>;
  at?: { x: number; y: number } | Rect;
  label: string;
  items: MenuItem[];
  nothing?: Nothing | undefined;
  search?: boolean;
  width?: string;
  large?: boolean;
  onClose: () => void;
}): ReactNode {
  const slide = useMedia(NARROW) || useMedia(COARSE);
  const [path, setPath] = useState<string[]>([]);
  const trail = useMemo(() => resolvePath(items, path), [items, path]);
  const body = useRef<HTMLDivElement | null>(null);
  const depth = trail.length;
  const here = trail.at(-1);
  const back = (): void => setPath(trail.slice(0, -1).map((sub) => sub.label));

  const was = useRef(0);
  useEffect(() => {
    const changed = was.current !== depth;
    was.current = depth;
    if (!changed || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    body.current?.animate([{ transform: "translateX(16px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 140, easing: "ease-out" });
  }, [depth]);

  return (
    <Floating
      anchor={anchor}
      at={at}
      role="menu"
      label={label}
      tab="close"
      width={width}
      onClose={onClose}
      onEscape={() => (depth > 0 ? back() : onClose())}
      initialFocus={(panel) => {
        const first = panel.querySelector<HTMLElement>(at === undefined ? ROWS : "[data-level]");
        return panel.querySelector<HTMLElement>("input") ?? (first === null ? panel : focusable(first));
      }}
    >
      <div ref={body} key={here?.label ?? ""}>
        <Level
          items={here?.items ?? items}
          search={here === undefined ? search : here.search === true}
          nothing={here === undefined ? nothing : undefined}
          close={onClose}
          done={() => {
            if (!slide) return;
            if (depth > 0) setPath([]);
            else onClose();
          }}
          slide={slide}
          large={large}
          onSlide={(sub) => setPath([...trail.map((one) => one.label), sub.label])}
          {...(depth > 0 ? { onBack: back } : {})}
          head={
            depth > 0 && here !== undefined ? (
              <>
                <button type="button" role="menuitem" data-row data-label="Back" className={ROW} onClick={back}>
                  <span className={GLYPH}>
                    <Icon as={ChevronLeftGlyph} size={14} />
                  </span>
                  <span className="flex-1">Back</span>
                </button>
                <p role="presentation" className="px-2 pt-1 pb-1 text-2xs font-semibold text-faint">
                  {here.label}
                </p>
              </>
            ) : undefined
          }
        />
      </div>
    </Floating>
  );
}
