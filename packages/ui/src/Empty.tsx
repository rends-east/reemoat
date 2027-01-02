import { useLayoutEffect, useRef, type MouseEvent, type ReactNode, type Ref } from "react";
import { Button, type IconType } from "./Button.js";
import { Icon } from "./Icon.js";
import { Inline } from "./Inline.js";
import { Stack } from "./Stack.js";
import { Text } from "./Text.js";

export const EMPTY_WIDTH = "sm:w-126.5";
export const STAGE_WIDTH = "sm:w-155";

export interface EmptyAct {
  label: string;
  icon: IconType;
  onPress: (event: MouseEvent<HTMLElement>) => void;
  fill?: boolean;
  shortcut?: string;
  ref?: Ref<HTMLButtonElement>;
  expanded?: boolean;
  haspopup?: "menu" | "dialog";
}

function chromeBottom(page: HTMLElement, root: Element): number {
  let bottom = root.getBoundingClientRect().top;
  for (let node: HTMLElement | null = page; node !== null && node !== root; node = node.parentElement) {
    const across = (node.parentElement ?? node).getBoundingClientRect();
    for (let before = node.previousElementSibling; before !== null; before = before.previousElementSibling) {
      const box = before.getBoundingClientRect();
      const floats = ["absolute", "fixed"].includes(getComputedStyle(before).position);
      if (!floats && box.height > 0 && box.left < across.right - 1 && box.right > across.left + 1) bottom = Math.max(bottom, box.bottom);
    }
  }
  return bottom - root.getBoundingClientRect().top;
}

const FREE = 16;

let ruler: CanvasRenderingContext2D | null = null;

function ink(parts: readonly Element[]): { top: number; bottom: number } {
  let top = Infinity;
  let bottom = -Infinity;
  const take = (from: number, to: number): void => {
    top = Math.min(top, from);
    bottom = Math.max(bottom, to);
  };
  ruler ??= document.createElement("canvas").getContext("2d");
  const range = document.createRange();
  for (const part of parts) {
    if (part.hasAttribute("data-empty-scene")) {
      const frame = part.getBoundingClientRect();
      take(frame.top, frame.bottom);
      continue;
    }
    const words = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
    for (let text = words.nextNode(); text !== null; text = words.nextNode()) {
      const holder = text.parentElement;
      if (ruler === null || holder === null || text.textContent?.trim() === "" || holder.closest(".sr-only") !== null) continue;
      const look = getComputedStyle(holder);
      ruler.font = `${look.fontStyle} ${look.fontWeight} ${look.fontSize} ${look.fontFamily}`;
      const measured = ruler.measureText("H");
      range.selectNodeContents(text);
      for (const line of range.getClientRects()) {
        const baseline = line.top + measured.fontBoundingBoxAscent;
        take(baseline - measured.actualBoundingBoxAscent, baseline);
      }
    }
    for (const one of [part, ...part.querySelectorAll("*")]) {
      const box = one.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) continue;
      if (one.matches("img, input") || getComputedStyle(one).backgroundColor !== "rgba(0, 0, 0, 0)") take(box.top, box.bottom);
    }
  }
  return { top, bottom };
}

function centre(node: HTMLElement): void {
  const root = node.offsetParent;
  if (root === null || getComputedStyle(node).position !== "absolute") return;
  const strip = chromeBottom(node, root);
  node.style.setProperty("--empty-top", `${strip}px`);
  const heading = node.querySelector(":scope > [role=status]");
  if (heading === null || node.dataset["emptyPage"] === "apart" || !window.matchMedia("(width >= 48rem)").matches) {
    node.style.removeProperty("--empty-lead");
    return;
  }
  const held = [...node.querySelectorAll(":scope > [role=status], :scope > [data-empty-scene], :scope > [data-empty-act]")];
  const short = [...node.querySelectorAll(":scope > [data-empty-more], :scope > [data-empty-foot]")];
  const head = root.querySelector("header");
  const line = head === null ? 0 : head.getBoundingClientRect().bottom - root.getBoundingClientRect().top;
  const room = root.getBoundingClientRect().height - line;
  const top = ink([heading]).top;
  const whole = ink([...held, ...short]).bottom - top;
  const height = whole <= room - 2 * FREE ? whole : ink(held).bottom - top;
  const over = top - heading.getBoundingClientRect().top;
  const lead = line + (room - height) / 2 - over - strip;
  node.style.setProperty("--empty-lead", `${Math.max(lead, FREE - over, 0)}px`);
}

export function Empty({
  children,
  action,
  page = false,
  inset = false,
  act,
  more,
  below,
  foot,
  scene,
  apart = false,
}: {
  children: ReactNode;
  action?: ReactNode;
  page?: boolean;
  inset?: boolean;
  act?: EmptyAct | undefined;
  more?: { label: string; onPress: () => void } | undefined;
  below?: ReactNode;
  foot?: ReactNode;
  scene?: ReactNode;
  apart?: boolean;
}): ReactNode {
  const staged = scene !== undefined && scene !== false;
  const own = useRef<HTMLDivElement>(null);
  const width = staged ? STAGE_WIDTH : EMPTY_WIDTH;
  useLayoutEffect(() => {
    const node = own.current;
    if (node === null) return;
    const place = (): void => centre(node);
    place();
    const sizes = new ResizeObserver(place);
    for (const one of [node.offsetParent, ...node.children]) if (one !== null && !one.hasAttribute("data-empty-lead")) sizes.observe(one);
    window.addEventListener("resize", place);
    return () => {
      sizes.disconnect();
      window.removeEventListener("resize", place);
    };
  });
  if (!page) {
    return (
      <div data-empty="" className={`py-6 ${inset ? "px-4" : ""}`}>
        <Stack gap="xs" align="start">
          <Text tone="muted" as="p">{children}</Text>
          {action}
        </Stack>
      </div>
    );
  }
  return (
    <div ref={own} data-empty-page={apart ? "apart" : ""} className={`flex w-full flex-1 flex-col items-center justify-center-safe text-center ${inset ? "min-h-0 overflow-y-auto px-bar-4" : ""} ${staged ? "py-3" : "py-6"}`}>
      <div aria-hidden="true" data-empty-lead="" className="shrink-0" />
      <div role="status" className={`max-w-full shrink-0 ${width}`}>
        <h2 className="text-[1.0625rem] leading-6 font-semibold text-fg">{children}</h2>
      </div>
      <div aria-hidden="true" className={`shrink-0 ${staged ? "h-3" : "h-4"}`} />
      {staged && (
        <div data-empty-scene="" className={`w-full max-w-full shrink-0 ${width}`}>
          {scene}
        </div>
      )}
      {staged && <div aria-hidden="true" className="h-3 shrink-0" />}
      {act !== undefined && (
        <div data-empty-act="" className={`flex w-full max-w-full shrink-0 justify-center ${width}`}>
          <Button
            wide
            kind={act.fill === true ? "secondary" : "primary"}
            filled={act.fill === true}
            {...(act.shortcut !== undefined && { shortcut: act.shortcut })}
            onClick={act.onPress}
            {...(act.ref !== undefined && { ref: act.ref })}
            {...(act.expanded !== undefined && { expanded: act.expanded })}
            {...(act.haspopup !== undefined && { haspopup: act.haspopup })}
          >
            <Inline gap="xs" wrap={false}>
              <Icon as={act.icon} size={16} />
              <span>{act.label}</span>
            </Inline>
          </Button>
        </div>
      )}
      {more !== undefined && (
        <div data-empty-more="" className="shrink-0 pt-2">
          <Button size="sm" kind="quiet" onClick={more.onPress}>{more.label}</Button>
        </div>
      )}
      {below !== undefined && below !== false && <div className={`flex w-full max-w-full shrink-0 flex-col items-center empty:hidden ${width} ${staged ? `before:block before:shrink-0 before:content-[''] ${apart ? "pb-3 before:h-8 sm:before:h-10" : "before:h-3"}` : "pt-8"}`}>{below}</div>}
      {foot !== undefined && foot !== false && <div data-empty-foot="" className={`w-full max-w-full shrink-0 pt-8 text-left empty:hidden ${width}`}>{foot}</div>}
    </div>
  );
}
