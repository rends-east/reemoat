import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { isTypingInto } from "./keys.js";
import { openedByKey } from "./modality.js";
import { DARK_EDGE, LAYER, useDismissible } from "./layers.js";
import { place, swallowsPress, type Placed, type Rect } from "./place.js";
import { Holding, useFloat } from "./windows.js";

export const NARROW = "(max-width: 639.98px)";
export const COARSE = "(pointer: coarse)";

const FOCUSABLE = "button:not(:disabled), input:not(:disabled), a[href], textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", notify);
      return () => list.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

interface Registry {
  add(inside: (target: Node) => boolean): () => void;
}

const LayerContext = createContext<Registry | null>(null);

type Anchor = RefObject<Element | null>;

export interface FloatingProps {
  anchor?: Anchor | undefined;
  at?: { x: number; y: number } | Rect | undefined;
  mode?: "below" | "beside";
  align?: "left" | "right";
  width?: string | undefined;
  role: "dialog" | "menu" | "listbox";
  label: string;
  labelledBy?: string | undefined;
  onClose: () => void;
  onEscape?: () => void;
  sheet?: boolean;
  pad?: "rows" | "content";
  tab?: "cycle" | "close";
  fit?: boolean;
  multi?: boolean;
  exact?: boolean;
  sizing?: string | undefined;
  cap?: number | undefined;
  initialFocus?: (panel: HTMLElement) => HTMLElement | null;
  panelRef?: { current: HTMLDivElement | null };
  onKeyDown?: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  onPointerEnter?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  children: ReactNode;
}

interface Spot {
  left: number;
  top: number;
  maxHeight: number;
  scrolls: boolean;
  minWidth: number;
}

function clippedAway(element: Element): boolean {
  const box = element.getBoundingClientRect();
  if (box.bottom < 0 || box.top > window.innerHeight || box.right < 0 || box.left > window.innerWidth) return true;
  for (let node = element.parentElement; node !== null && node !== document.body; node = node.parentElement) {
    const { overflowX, overflowY } = window.getComputedStyle(node);
    if (overflowX === "visible" && overflowY === "visible") continue;
    const outer = node.getBoundingClientRect();
    if (box.bottom < outer.top || box.top > outer.bottom || box.right < outer.left || box.left > outer.right) return true;
  }
  return false;
}

export function Floating(props: FloatingProps): ReactNode {
  const { anchor, at, mode = "below", align = "left", width, role, label, sheet = true, tab = "cycle", fit = false, multi = false, exact = false, cap: tallest = Infinity, pad = "rows", children } = props;
  const narrow = useMedia(NARROW) && sheet && mode === "below";
  const parent = useContext(LayerContext);
  const panelEl = useRef<HTMLDivElement | null>(null);
  const innerEl = useRef<HTMLDivElement | null>(null);
  const kids = useRef(new Set<(target: Node) => boolean>());
  const [spot, setSpot] = useState<Spot | null>(null);
  const [quiet, setQuiet] = useState(() => (role === "menu" || role === "listbox") && !openedByKey());
  const latest = useRef(props);
  latest.current = props;
  const placed = narrow || spot !== null;
  const sheetRef = useRef(narrow);
  sheetRef.current = narrow;

  useDismissible("menu", () => (latest.current.onEscape ?? latest.current.onClose)(), true);
  const float = useFloat(() => latest.current.onClose());

  const inside = useCallback((target: Node): boolean => {
    if (panelEl.current?.contains(target) === true) return true;
    for (const kid of kids.current) if (kid(target)) return true;
    return false;
  }, []);

  const registry = useRef<Registry>({
    add: (test) => {
      kids.current.add(test);
      return () => void kids.current.delete(test);
    },
  });

  useEffect(() => parent?.add(inside), [parent, inside]);

  const born = useRef(performance.now());
  const roomy = useRef(false);
  const opened = useRef<{ width: number; height: number; side: Placed["side"]; still: string } | null>(null);

  const measure = useCallback((): void => {
    const panel = panelEl.current;
    if (panel === null || narrow) return;
    const element = anchor?.current ?? null;
    const settled = performance.now() - born.current > 250;
    if (anchor !== undefined && (element === null || !element.isConnected || (settled && clippedAway(element)))) {
      latest.current.onClose();
      return;
    }
    const view = { width: window.innerWidth, height: window.innerHeight };
    const border = panel.offsetHeight - panel.clientHeight;
    const natural = panel.scrollHeight + border;
    const size = { width: panel.offsetWidth, height: Math.min(natural, tallest) };
    const origin = element === null ? (at ?? { x: view.width / 2, y: view.height / 3 }) : element.getBoundingClientRect();
    const still = JSON.stringify([origin, view]);
    const was = opened.current;
    const kept = was !== null && was.still === still && size.height <= was.height ? was : null;
    const spotFor = (width: number, height: number): Placed =>
      place({ anchor: origin, size: { width, height: kept === null || kept.side === "up" ? height : kept.height }, view, align, mode, side: kept?.side });
    let where = spotFor(size.width, size.height);
    let cap = Math.min(where.maxHeight, tallest);
    const scrolls = natural > cap;
    if (scrolls && !roomy.current && !panel.classList.contains("overflow-y-auto")) {
      size.width += parseFloat(window.getComputedStyle(document.documentElement).getPropertyValue("--bar")) || 0;
      where = spotFor(size.width, size.height);
    }
    roomy.current ||= scrolls;
    if (scrolls && role !== "dialog") {
      const pad = parseFloat(window.getComputedStyle(panel).paddingBottom);
      const top = panel.getBoundingClientRect().top + panel.clientTop - panel.scrollTop;
      const limit = cap - border - pad;
      let fit = 0;
      for (const row of panel.querySelectorAll<HTMLElement>("[data-row]")) {
        const bottom = row.getBoundingClientRect().bottom - top;
        if (bottom <= limit) fit = Math.max(fit, bottom);
      }
      if (fit > 0) {
        cap = Math.ceil(fit + pad + border);
        where = spotFor(size.width, cap);
      }
    }
    if (kept === null && (!roomy.current || panel.classList.contains("overflow-y-auto"))) {
      opened.current = { width: Math.max(was?.width ?? 0, parseFloat(window.getComputedStyle(panel).width) || 0), height: size.height, side: where.side, still };
    }
    const fitted = fit && element !== null ? Math.round(element.getBoundingClientRect().width) : 0;
    const minWidth = Math.min(Math.max(fitted, opened.current?.width ?? 0), view.width - 16);
    setSpot((was) =>
      was !== null && was.left === where.left && was.top === where.top && was.maxHeight === cap && was.scrolls === roomy.current && was.minWidth === minWidth
        ? was
        : { left: where.left, top: where.top, maxHeight: cap, scrolls: roomy.current, minWidth },
    );
  }, [anchor, at, align, mode, narrow, role, fit, tallest]);

  useLayoutEffect(() => {
    measure();
  }, [measure, spot]);

  useEffect(() => {
    const again = (event: Event): void => {
      if (event.target instanceof Node && panelEl.current?.contains(event.target) === true) return;
      measure();
    };
    window.addEventListener("scroll", again, true);
    window.addEventListener("resize", again);
    const watcher = new ResizeObserver(() => measure());
    if (innerEl.current !== null) watcher.observe(innerEl.current);
    if (mode === "beside" && anchor?.current != null) watcher.observe(anchor.current);
    const timer = anchor === undefined ? undefined : window.setInterval(() => {
      if (anchor.current?.isConnected !== true) latest.current.onClose();
    }, 250);
    return () => {
      window.removeEventListener("scroll", again, true);
      window.removeEventListener("resize", again);
      watcher.disconnect();
      window.clearInterval(timer);
    };
  }, [measure, anchor, mode]);

  useEffect(() => {
    const away = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node) || inside(target) || float.held()) return;
      if (anchor?.current?.contains(target) === true) return;
      const onGround = target instanceof Element && target.classList.contains("bg-scrim");
      if (latest.current.mode === "beside" || !swallowsPress({ pointerType: event.pointerType, sheet: sheetRef.current, onGround })) {
        latest.current.onClose();
        return;
      }
      event.stopImmediatePropagation();
      const swallow = (click: Event): void => {
        click.stopPropagation();
        click.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener("click", swallow, true), 600);
      latest.current.onClose();
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [anchor, inside]);

  useEffect(() => {
    if (!placed) return;
    const panel = panelEl.current;
    if (panel === null) return;
    const prior = document.activeElement;
    const choose = latest.current.initialFocus;
    const target = choose === undefined ? (panel.querySelector<HTMLElement>(FOCUSABLE) ?? panel) : choose(panel);
    target?.focus({ preventScroll: true });
    return () => {
      const back = anchor?.current?.isConnected === true ? anchor.current : prior;
      const held = document.activeElement;
      const gone = held === null || held === document.body || panel.contains(held) || inside(held);
      if (gone && back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
    };
  }, [placed]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    props.onKeyDown?.(event);
    if (event.defaultPrevented) return;
    const panel = panelEl.current;
    if (event.key === "Escape" && isTypingInto(event.target)) {
      event.stopPropagation();
      event.preventDefault();
      (latest.current.onEscape ?? latest.current.onClose)();
      return;
    }
    if (event.key !== "Tab" || panel === null) return;
    const inCustom = event.target instanceof Element && event.target.closest("[data-custom]") !== null;
    if (tab === "close" && !inCustom) {
      event.preventDefault();
      latest.current.onClose();
      return;
    }
    const list = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((one) => one.offsetParent !== null);
    const first = list[0];
    const last = list.at(-1);
    if (first === undefined || last === undefined) {
      event.preventDefault();
      return;
    }
    if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const wide = width !== undefined && !exact && spot?.scrolls === true ? `calc(${width} + var(--bar, 0px))` : width;
  const style: CSSProperties = narrow
    ? {}
    : spot === null
      ? { left: 0, top: 0, visibility: "hidden", ...(width === undefined ? {} : { width }) }
      : { left: spot.left, top: spot.top, maxHeight: spot.maxHeight, ...(spot.minWidth > 0 ? { minWidth: spot.minWidth } : {}), ...(wide === undefined ? {} : { width: wide }) };
  const sizing = props.sizing ?? (width === undefined ? "w-max min-w-48 max-w-[calc(100vw-16px)]" : "max-w-[calc(100vw-16px)]");
  const sides = pad === "rows" ? "overflow-clip p-1" : "overflow-clip p-4";
  const room = pad === "rows" ? "overflow-y-auto p-bar-1" : "overflow-y-auto p-bar-4";
  const level = float.above ? "z-[55]" : LAYER.menu;
  const box = narrow
    ? `fixed inset-x-0 bottom-0 ${level} max-h-[80dvh] overscroll-contain rounded-t-xl bg-surface ${room} pb-safe shadow-lg ${DARK_EDGE}`
    : `fixed ${level} overscroll-contain rounded-lg bg-surface contrast-more:border contrast-more:border-edge-strong shadow-lg ${DARK_EDGE} ${sizing} ${spot?.scrolls === true ? room : sides}`;

  return createPortal(
    <Holding value={float.hold}>
    <LayerContext.Provider value={registry.current}>
      {narrow && <div className={`fixed inset-0 ${float.above ? "z-[54]" : LAYER.menu} bg-scrim`} aria-hidden />}
      <div
        ref={(node) => {
          panelEl.current = node;
          if (props.panelRef !== undefined) props.panelRef.current = node;
        }}
        role={role}
      aria-multiselectable={multi || undefined}
        aria-label={label === "" ? undefined : label}
        aria-labelledby={props.labelledBy}
        tabIndex={-1}
        style={style}
        className={`${box} outline-none`}
        data-quiet={quiet ? "" : undefined}
        onKeyDownCapture={quiet ? () => setQuiet(false) : undefined}
        onKeyDown={onKeyDown}
        onPointerEnter={props.onPointerEnter}
      >
        <div ref={innerEl}>{children}</div>
      </div>
    </LayerContext.Provider>
    </Holding>,
    document.body,
  );
}
