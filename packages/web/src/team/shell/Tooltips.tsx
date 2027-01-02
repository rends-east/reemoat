import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useFloat } from "@reemoat/ui";
import { LAYER } from "../../ui/overlay";
import { actionOf, hintRows, type ActionId, type HintRow } from "../shortcuts";
import { repeats, TIP_GAP, tipSpot } from "./tip";

const REST_MS = 900;
const SOON_MS = 300;
const RAIL_MS = 500;
const NEXT_MS = 100;
const WARM_MS = 500;
const QUIET = "font-normal text-muted";
const DRIFT_PX = 4;
const ROW = "[data-row], [data-open], .group\\/row, [role=listitem], [role=row], [role=option], [role^=menuitem], tr";

interface Tip {
  text: string;
  rows: HintRow[];
  anchor: HTMLElement;
  side: "right" | "below" | "above";
  sign: string | null;
}

function hintOf(element: HTMLElement, title: string): Pick<Tip, "text" | "rows"> {
  const action = actionOf(element.getAttribute("data-shortcut"));
  if (action === undefined) return { text: title, rows: [] };
  const hidden = [...element.querySelectorAll<HTMLElement>(".sr-only")].map((one) => one.textContent ?? "");
  const shown = hidden.reduce((all, one) => all.replace(one.trim(), ""), element.innerText).replace(/\s+/g, " ").trim().toLowerCase();
  const own = title || (element.getAttribute("aria-label") ?? (element.getAttribute("aria-haspopup") === "listbox" ? action.words : ""));
  return { text: shown.includes(own.toLowerCase()) ? "" : own, rows: hintRows(action.id as ActionId) };
}

const cut = (element: HTMLElement): boolean => [element, ...element.querySelectorAll<HTMLElement>(".truncate")].some((one) => one.scrollWidth > one.clientWidth);

const act = (element: HTMLElement, row: Element): boolean =>
  element !== row && element.matches("button, a:not([data-open])") && [...element.querySelectorAll(".sr-only")].reduce((all, one) => all.replace(one.textContent ?? "", ""), element.textContent ?? "").trim() === "";

export function Tooltips(): ReactNode {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const shut = useRef<() => void>(() => {});
  useFloat(() => shut.current());

  useEffect(() => {
    let held: { element: HTMLElement; title: string | null } | null = null;
    let timer = 0;
    let shown = false;
    let pressed: Element | null = null;
    let still: { x: number; y: number } | null = null;
    let wait: (() => void) | null = null;
    let warm: { host: Element | null; at: number } = { host: null, at: 0 };

    const close = (): void => {
      window.clearTimeout(timer);
      if (shown && held !== null) warm = { host: held.element.closest("[data-tips]"), at: Date.now() };
      shown = false;
      wait = null;
      if (held?.title != null && !held.element.hasAttribute("title")) held.element.setAttribute("title", held.title);
      held = null;
      setTip(null);
    };
    shut.current = close;
    const hide = (): void => {
      window.clearTimeout(timer);
      shown = false;
      wait = null;
      setTip(null);
    };
    const press = (event: PointerEvent): void => {
      pressed = event.target instanceof Element ? event.target.closest("[data-locked]") ?? event.target.closest("[title], [data-shortcut]") ?? held?.element ?? null : null;
      hide();
    };
    const opened = (element: Element): boolean => element.closest("[aria-expanded=true]") !== null;
    const arm = (found: HTMLElement): void => {
      const title = found.getAttribute("title");
      held = { element: found, title };
      found.removeAttribute("title");
      const row = found.closest(ROW);
      const listed = row !== null && !act(found, row);
      const locked = found.hasAttribute("data-locked");
      const keyed = !locked && !listed && actionOf(found.getAttribute("data-shortcut")) !== undefined;
      const whole = locked || title !== null && title !== "" && (listed ? cut(found) : !repeats(title, found.innerText, found.scrollWidth > found.clientWidth));
      if (!keyed && !whole) return;
      const host = found.closest("[data-tips]");
      const pace = host?.getAttribute("data-tips");
      const side = pace === "soon" ? "above" : pace === "right" ? "right" : "below";
      const rest = pace === "soon" ? SOON_MS : pace === "right" ? RAIL_MS : REST_MS;
      const next = pace === "soon" ? 0 : pace === "right" ? NEXT_MS : REST_MS;
      const sign = found.getAttribute("data-tip-sign");
      wait = () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          wait = null;
          if (!found.isConnected) return close();
          if (opened(found)) return;
          shown = true;
          setTip({ ...(listed || locked ? { text: title ?? "", rows: [] } : hintOf(found, title ?? "")), anchor: found, side, sign });
        }, host !== null && warm.host === host && Date.now() - warm.at < WARM_MS ? next : rest);
      };
      wait();
    };
    const over = (event: PointerEvent): void => {
      if (event.pointerType !== "mouse" || event.buttons !== 0 || !(event.target instanceof Element)) return;
      const found = event.target.closest<HTMLElement>("[data-locked]") ?? event.target.closest<HTMLElement>("[title], [data-shortcut]");
      if (held !== null && held.element.contains(event.target) && (found === null || !held.element.contains(found) || found === held.element)) return;
      if (pressed !== null && pressed.contains(event.target)) return;
      close();
      still = { x: event.clientX, y: event.clientY };
      if (found !== null) arm(found);
    };
    const moved = (event: PointerEvent): void => {
      if (wait === null || shown || still === null || Math.hypot(event.clientX - still.x, event.clientY - still.y) <= DRIFT_PX) return;
      still = { x: event.clientX, y: event.clientY };
      wait();
    };
    const focused = (event: FocusEvent): void => {
      const found = event.target;
      if (!(found instanceof HTMLElement) || !found.matches("[data-shortcut]:focus-visible") || window.matchMedia("(pointer: coarse)").matches) return;
      close();
      still = null;
      arm(found);
    };
    const out = (event: PointerEvent): void => {
      const to = event.relatedTarget;
      if (pressed !== null && !(to instanceof Node && pressed.contains(to))) pressed = null;
      if (held !== null && !(to instanceof Node && held.element.contains(to))) close();
    };
    document.addEventListener("pointerover", over);
    document.addEventListener("pointerout", out);
    document.addEventListener("pointermove", moved);
    document.addEventListener("focusin", focused);
    document.addEventListener("focusout", close);
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("keydown", hide, true);
    document.addEventListener("scroll", close, true);
    window.addEventListener("blur", close);
    return () => {
      close();
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerout", out);
      document.removeEventListener("pointermove", moved);
      document.removeEventListener("focusin", focused);
      document.removeEventListener("focusout", close);
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("keydown", hide, true);
      document.removeEventListener("scroll", close, true);
      window.removeEventListener("blur", close);
    };
  }, []);

  useLayoutEffect(() => {
    const element = box.current;
    if (tip === null || element === null) return;
    const anchor = tip.anchor.getBoundingClientRect();
    const spot = tipSpot(anchor, { width: element.offsetWidth, height: element.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, tip.side === "right" ? "right" : "below");
    element.style.left = `${spot.left}px`;
    element.style.top = `${tip.side === "above" ? anchor.top - TIP_GAP - element.offsetHeight : spot.top}px`;
  }, [tip]);

  if (tip === null) return null;
  return createPortal(
    <div ref={box} aria-hidden="true" data-tooltip="" className={`transition-opacity duration-140 starting:opacity-0 pointer-events-none fixed top-0 left-0 ${LAYER.toast} max-w-64 rounded-md border border-edge bg-ink px-2 py-1 text-xs font-medium text-fg shadow-lg [:root[data-theme=dark]_&]:bg-raised wrap-anywhere`}>
      {tip.text !== "" && <div>{tip.text}{tip.sign !== null && <span className={QUIET}> {tip.sign}</span>}</div>}
      {tip.rows.map((row) => (
        <div key={row.system ?? ""} className="whitespace-nowrap">
          {row.system === null && <span className={QUIET}>Press </span>}
          {row.steps.map((step, at) => (
            <Fragment key={at}>
              {at > 0 && <span className={QUIET}> then </span>}
              {step}
            </Fragment>
          ))}
          {row.system !== null && <span className={QUIET}> on {row.system}</span>}
        </div>
      ))}
    </div>,
    document.body,
  );
}
