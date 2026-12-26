import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { Check, ChevronLeft, ChevronRight, Minus } from "lucide-react";
import { listNavKey, nextOptionIndex } from "../../keys";
import { Icon, menuRow } from "../bits";
import { COARSE, Floating, NARROW, useMedia } from "./Floating";
import { resolvePath, searchMenu, tidy, typeahead, type MenuItem } from "./menuModel";
import { inTriangle, type Point } from "./place";

export type { MenuItem } from "./menuModel";

const HOVER_MS = 120;
const ROW = `${menuRow("start")} tap press text-fg hover:bg-raised focus-visible:bg-raised disabled:text-muted disabled:hover:bg-transparent`;
const DANGER = `${menuRow("start")} tap press text-danger hover:bg-danger/10 focus-visible:bg-danger/10 disabled:text-muted`;
const GLYPH = "inline-flex h-[var(--text-sm--line-height)] w-4 shrink-0 items-center justify-center";

const ROWS = "[data-row]:not([aria-disabled='true']):not(:disabled)";

/** What a row leads with: its glyph, then its mark. */
function Lead({ item }: { item: Extract<MenuItem, { kind: "act" | "sub" | "pick" }> }): ReactNode {
  const icon = item.kind === "pick" ? undefined : item.icon;
  return (
    <>
      {icon !== undefined && (
        <span className={GLYPH}>
          <Icon as={icon} size={16} />
        </span>
      )}
      {item.mark !== undefined && <span className={`${GLYPH} w-auto`}>{item.mark}</span>}
    </>
  );
}

function focusRow(row: HTMLElement | undefined): void {
  if (row === undefined) return;
  const inner = row.matches("[data-custom]") ? row.querySelector<HTMLElement>("button:not(:disabled), input") : null;
  (inner ?? row).focus({ preventScroll: false });
}

interface LevelProps {
  items: readonly MenuItem[];
  search?: boolean;
  close: () => void;
  slide: boolean;
  onSlide: (sub: Extract<MenuItem, { kind: "sub" }>) => void;
  onBack?: () => void;
  head?: ReactNode;
}

/** One list of rows, a root, a flyout or the level a slide has reached; the keys and the hover are the same in all three. */
function Level({ items, search = false, close, slide, onSlide, onBack, head }: LevelProps): ReactNode {
  const wrap = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const typed = useRef({ text: "", at: 0 });
  const last = useRef<Point>({ x: 0, y: 0 });
  const exit = useRef<Point>({ x: 0, y: 0 });
  const fly = useRef<HTMLDivElement | null>(null);
  const anchors = useRef(new Map<number, { current: Element | null }>());

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const found = useMemo(() => searchMenu(items, query), [items, query]);
  const shown = useMemo(() => tidy(found.shown), [found]);
  const take = found.take;
  const [inField, setInField] = useState(false);
  const taken = (index: number): string => (inField && index === take ? "bg-raised" : "");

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

  const openSub = (index: number, focus: boolean): void => {
    window.clearTimeout(timer.current);
    const item = shown[index];
    if (item?.kind !== "sub") return;
    if (slide) {
      onSlide(item);
      return;
    }
    if (open === index && focus) {
      focusRow(fly.current?.querySelector<HTMLElement>(ROWS) ?? undefined);
      return;
    }
    focusNext.current = focus;
    setOpen(index);
  };
  const hover = (index: number, event: ReactPointerEvent): void => {
    if (slide || event.pointerType !== "mouse") return;
    window.clearTimeout(timer.current);
    const item = shown[index];
    if (open === index) return;
    const act = (): void => {
      if (item?.kind === "sub") {
        focusNext.current = false;
        setOpen(index);
      } else setOpen(null);
    };
    if (open === null && item?.kind !== "sub") return;
    const edge = fly.current?.getBoundingClientRect();
    const own = wrap.current?.getBoundingClientRect();
    if (open !== null && edge !== undefined && own !== undefined) {
      const x = edge.left >= own.left ? edge.left : edge.right;
      if (inTriangle({ x: event.clientX, y: event.clientY }, exit.current, { x, y: edge.top }, { x, y: edge.bottom })) {
        timer.current = window.setTimeout(act, HOVER_MS * 2);
        return;
      }
    }
    timer.current = window.setTimeout(act, HOVER_MS);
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
        openSub(index, true);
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
      const at = typeahead(list.map((row) => row.dataset["label"] ?? ""), current, text);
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
      onKeyDown={onKeyDown}
      onPointerMove={(event) => {
        last.current = { x: event.clientX, y: event.clientY };
      }}
    >
      {head}
      {search && (
        <input
          type="text"
          role="searchbox"
          aria-label="Search"
          placeholder="Search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onFocus={() => setInField(true)}
          onBlur={() => setInField(false)}
          autoComplete="off"
          spellCheck={false}
          className="mb-1 min-h-9 w-full rounded-md border border-edge-strong bg-surface px-3 text-sm outline-none [@media(pointer:coarse)]:min-h-11"
        />
      )}
      {shown.length === 0 && <p className="px-2.5 py-2 text-sm text-faint">No match</p>}
      {shown.map((item, index) => {
        const name = `${item.kind}:${item.kind === "line" ? "" : item.label}`;
        const twin = shown.slice(0, index).filter((one) => `${one.kind}:${one.kind === "line" ? "" : one.label}` === name).length;
        const key = `${name}#${twin}`;
        if (item.kind === "line") return <div key={key} role="separator" className="my-1 h-px bg-edge" />;
        if (item.kind === "heading")
          return (
            <p key={key} role="presentation" className="px-2.5 pt-2 pb-1 text-2xs font-semibold text-faint">
              {item.label}
            </p>
          );
        if (item.kind === "custom")
          return (
            <div key={key} data-custom data-row="custom" role="group" aria-label={item.label} className="px-1 py-1" onPointerEnter={(event) => hover(index, event)}>
              {item.render(close)}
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
              className={`${item.danger === true ? DANGER : ROW} ${taken(index)}`}
              onClick={() => {
                item.onPick();
                close();
              }}
            >
              <Lead item={item} />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{item.label}</span>
                {item.hint !== undefined && <span className="block text-2xs text-faint">{item.hint}</span>}
              </span>
              {item.value !== undefined && <span className="max-w-[45%] shrink-0 truncate text-muted">{item.value}</span>}
            </button>
          );
        if (item.kind === "pick")
          return (
            <button
              key={key}
              {...props}
              role="menuitemcheckbox"
              aria-checked={item.mixed === true ? "mixed" : item.checked}
              className={`${ROW} ${taken(index)}`}
              onClick={() => {
                item.onPick();
                if (item.keep !== true) close();
              }}
            >
              <Lead item={item} />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              <span className={GLYPH}>{item.mixed === true ? <Icon as={Minus} size={14} /> : item.checked && <Icon as={Check} size={14} />}</span>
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
            aria-expanded={open === index}
            className={`${ROW} ${open === index ? "bg-raised" : taken(index)}`}
            onClick={() => openSub(index, true)}
            onPointerLeave={() => {
              exit.current = last.current;
            }}
          >
            <Lead item={item} />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.value !== undefined && <span className="max-w-[45%] shrink-0 truncate text-muted">{item.value}</span>}
            <span className={GLYPH}>
              <Icon as={ChevronRight} size={14} className="text-faint" />
            </span>
          </button>
        );
      })}
      {openItem?.kind === "sub" && !slide && (
        <Floating
          anchor={anchorOf(open ?? 0)}
          mode="beside"
          role="menu"
          label={openItem.label}
          tab="close"
          panelRef={fly}
          onClose={() => setOpen(null)}
          onPointerEnter={() => window.clearTimeout(timer.current)}
          initialFocus={(panel) => (focusNext.current ? (panel.querySelector<HTMLElement>("input") ?? panel.querySelector<HTMLElement>(ROWS)) : null)}
        >
          <Level items={openItem.items} search={openItem.search === true} close={close} slide={false} onSlide={onSlide} onBack={() => setOpen(null)} />
        </Floating>
      )}
    </div>
  );
}

/** Rows that act, open a submenu, tick, or hold a calendar, at a button or a point; a submenu is a flyout, or slides in under a finger. */
export function ActionMenu({
  anchor,
  at,
  label,
  items,
  search = false,
  onClose,
}: {
  anchor?: RefObject<Element | null>;
  at?: { x: number; y: number };
  label: string;
  items: MenuItem[];
  /** The first list, where it is one long list of picks, is searched. */
  search?: boolean;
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
      onClose={onClose}
      onEscape={() => (depth > 0 ? back() : onClose())}
      initialFocus={(panel) => panel.querySelector<HTMLElement>("input") ?? panel.querySelector<HTMLElement>(ROWS) ?? panel}
    >
      <div ref={body} key={here?.label ?? ""}>
        <Level
          items={here?.items ?? items}
          search={here === undefined ? search : here.search === true}
          close={onClose}
          slide={slide}
          onSlide={(sub) => setPath([...trail.map((one) => one.label), sub.label])}
          {...(depth > 0 ? { onBack: back } : {})}
          head={
            depth > 0 && here !== undefined ? (
              <>
                <button type="button" role="menuitem" data-row data-label="Back" className={ROW} onClick={back}>
                  <span className={GLYPH}>
                    <Icon as={ChevronLeft} size={16} />
                  </span>
                  <span className="flex-1">Back</span>
                </button>
                <p role="presentation" className="px-2.5 pt-1 pb-1 text-2xs font-semibold text-faint">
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
