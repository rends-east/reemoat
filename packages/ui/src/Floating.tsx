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
import { currentLayers, useDismissible } from "./layers.js";
import { place, swallowsPress } from "./place.js";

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

// A press inside a layer opened from this one is inside this one too.
const LayerContext = createContext<Registry | null>(null);

type Anchor = RefObject<Element | null>;

export interface FloatingProps {
  anchor?: Anchor | undefined;
  at?: { x: number; y: number } | undefined;
  mode?: "below" | "beside";
  align?: "left" | "right";
  width?: string | undefined;
  role: "dialog" | "menu" | "listbox";
  label: string;
  onClose: () => void;
  onEscape?: () => void;
  sheet?: boolean;
  /** What stands in it: rows have 4 round them, content 16. */
  pad?: "rows" | "content";
  tab?: "cycle" | "close";
  /** At least as wide as the anchor. */
  fit?: boolean;
  /** Runs once the panel is placed; null leaves focus where it is. */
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

/** True when the element is wholly outside the window or outside a scroller it sits in. */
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
  const { anchor, at, mode = "below", align = "left", width, role, label, sheet = true, tab = "cycle", fit = false, pad = "rows", children } = props;
  const narrow = useMedia(NARROW) && sheet && mode === "below";
  const parent = useContext(LayerContext);
  const panelEl = useRef<HTMLDivElement | null>(null);
  const innerEl = useRef<HTMLDivElement | null>(null);
  const kids = useRef(new Set<(target: Node) => boolean>());
  const [spot, setSpot] = useState<Spot | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const placed = narrow || spot !== null;
  const sheetRef = useRef(narrow);
  sheetRef.current = narrow;

  const layerId = useDismissible("menu", () => (latest.current.onEscape ?? latest.current.onClose)(), true);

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

  const measure = useCallback((): void => {
    const panel = panelEl.current;
    if (panel === null || narrow) return;
    const element = anchor?.current ?? null;
    // Focusing a row of a list opened near a scroller's edge may scroll that scroller a little; that is not leaving.
    const settled = performance.now() - born.current > 250;
    if (anchor !== undefined && (element === null || !element.isConnected || (settled && clippedAway(element)))) {
      latest.current.onClose();
      return;
    }
    const view = { width: window.innerWidth, height: window.innerHeight };
    const border = panel.offsetHeight - panel.clientHeight;
    const size = { width: panel.offsetWidth, height: panel.scrollHeight + border };
    const origin = element === null ? (at ?? { x: view.width / 2, y: view.height / 3 }) : element.getBoundingClientRect();
    let where = place({ anchor: origin, size, view, align, mode });
    let cap = where.maxHeight;
    const scrolls = size.height > cap;
    if (scrolls && role !== "dialog") {
      // End on a whole row rather than through one.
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
        where = place({ anchor: origin, size: { width: size.width, height: cap }, view, align, mode });
      }
    }
    const minWidth = element === null ? 0 : Math.round(element.getBoundingClientRect().width);
    setSpot((was) =>
      was !== null && was.left === where.left && was.top === where.top && was.maxHeight === cap && was.scrolls === scrolls && was.minWidth === minWidth
        ? was
        : { left: where.left, top: where.top, maxHeight: cap, scrolls, minWidth },
    );
  }, [anchor, at, align, mode, narrow, role]);

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    const again = (event: Event): void => {
      if (event.target instanceof Node && panelEl.current?.contains(event.target) === true) return;
      measure();
    };
    window.addEventListener("scroll", again, true);
    window.addEventListener("resize", again);
    const watcher = new ResizeObserver(measure);
    if (innerEl.current !== null) watcher.observe(innerEl.current);
    // An anchor taken out of the page raises no event of its own.
    const timer = anchor === undefined ? undefined : window.setInterval(() => {
      if (anchor.current?.isConnected !== true) latest.current.onClose();
    }, 250);
    return () => {
      window.removeEventListener("scroll", again, true);
      window.removeEventListener("resize", again);
      watcher.disconnect();
      window.clearInterval(timer);
    };
  }, [measure, anchor]);

  useEffect(() => {
    const away = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node) || inside(target)) return;
      if (anchor?.current?.contains(target) === true) return;
      // One press closes one layer: the top one, which then keeps the press from whatever lies below, the click that follows too.
      if (currentLayers().at(-1)?.id !== layerId.current) return;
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
  }, [anchor, inside, layerId]);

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
    // Once, when first placed: a re-measure must not pull focus back.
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

  const style: CSSProperties = narrow
    ? {}
    : spot === null
      ? { left: 0, top: 0, visibility: "hidden", ...(width === undefined ? {} : { width }) }
      : { left: spot.left, top: spot.top, maxHeight: spot.maxHeight, ...(fit ? { minWidth: spot.minWidth } : {}), ...(width === undefined ? {} : { width }) };
  const sizing = width === undefined ? "w-max min-w-48 max-w-[calc(100vw-16px)]" : "max-w-[calc(100vw-16px)]";
  const box = narrow
    ? `fixed inset-x-0 bottom-0 z-[55] max-h-[80dvh] overflow-y-auto overscroll-contain rounded-t-xl bg-surface [--field:var(--color-fill)] ${pad === "rows" ? "p-1" : "p-4"} pb-safe shadow-lg`
    : `fixed z-[55] overscroll-contain rounded-lg bg-surface [--field:var(--color-fill)] contrast-more:border contrast-more:border-edge-strong ${pad === "rows" ? "p-1" : "p-4"} shadow-lg ${sizing} ${spot?.scrolls === true ? "overflow-y-auto" : ""}`;

  return createPortal(
    <LayerContext.Provider value={registry.current}>
      {narrow && <div className="fixed inset-0 z-[54] bg-scrim" aria-hidden />}
      <div
        ref={(node) => {
          panelEl.current = node;
          if (props.panelRef !== undefined) props.panelRef.current = node;
        }}
        role={role}
        aria-label={label}
        tabIndex={-1}
        style={style}
        className={`${box} outline-none`}
        onKeyDown={onKeyDown}
        onPointerEnter={props.onPointerEnter}
      >
        <div ref={innerEl}>{children}</div>
      </div>
    </LayerContext.Provider>,
    document.body,
  );
}
