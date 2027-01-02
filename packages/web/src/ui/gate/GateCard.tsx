import { Text, Words } from "@reemoat/ui";
import { useLayoutEffect, useRef, type ReactNode } from "react";

const UNDERLINE_BELOW = 3;
const CAPITAL_EDGE = 1;

function capitalTop(title: HTMLElement): number | null {
  const range = document.createRange();
  range.selectNodeContents(title);
  const rect = range.getClientRects()[0];
  const context = document.createElement("canvas").getContext("2d");
  if (rect === undefined || context === null) return null;
  const style = getComputedStyle(title);
  context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const ink = context.measureText("H");
  return rect.top + (rect.height * (ink.fontBoundingBoxAscent - ink.actualBoundingBoxAscent)) / (ink.fontBoundingBoxAscent + ink.fontBoundingBoxDescent);
}

function belowInk(section: HTMLElement): number {
  const words = section.querySelector<HTMLElement>("[data-gate-words] > *");
  if (words === null) return 0;
  const walker = document.createTreeWalker(words, NodeFilter.SHOW_TEXT);
  let last: Element | null = null;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) last = node.parentElement;
  const stand = document.createElement("span");
  stand.textContent = "g";
  if (last === null) words.append(stand);
  const mark = document.createElement("span");
  mark.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
  (last ?? stand).append(mark);
  const baseline = mark.getBoundingClientRect().bottom;
  const below = section.getBoundingClientRect().bottom - baseline - UNDERLINE_BELOW;
  mark.remove();
  stand.remove();
  return below;
}

function fit(card: HTMLElement): void {
  const section = card.querySelector<HTMLElement>("[data-gate-section]");
  const title = card.querySelector<HTMLElement>("h1");
  const space = card.querySelector<HTMLElement>("[data-gate-space]");
  const page = card.parentElement;
  if (section === null || title === null || space === null || page === null) return;
  const room = section.querySelector<HTMLElement>("[data-gate-room]:not([hidden] *)");
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const capitals = capitalTop(title);
  const above = capitals === null ? 0 : capitals - section.getBoundingClientRect().top - CAPITAL_EDGE;
  const below = belowInk(section);
  const top = 1.5 * rem + Math.max(0, below - above);
  const bottom = 1.5 * rem + Math.max(0, above - below);
  card.style.paddingTop = `${top}px`;
  card.style.paddingBottom = `${bottom}px`;
  const rest = section.offsetHeight - space.offsetHeight - (room?.offsetHeight ?? 0);
  const free = (page.clientHeight - top - bottom - rest + 1.25 * rem) / (room === null ? 1 : 2);
  card.style.setProperty("--gate-gap", `${Math.min(4.5 * rem, Math.max(2 * rem, free))}px`);
}

export function GateCard({
  title,
  lead,
  note,
  children,
  footer,
}: {
  title: string;
  lead?: string;
  note?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}): ReactNode {
  const card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const at = card.current;
    if (at === null || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => fit(at));
    for (const one of [at.parentElement, at.querySelector("[data-gate-section]")]) if (one !== null) watch.observe(one);
    fit(at);
    return () => watch.disconnect();
  }, []);
  return (
    <div ref={card} className="flex min-h-full flex-col items-center justify-center px-6">
      <div data-gate-section="" className="w-full max-w-99">
        <Text role="display" as="h1">
          {title}
        </Text>
        {lead !== undefined && (
          <div className="pt-1">
            <Text tone="muted" as="p">
              {lead}
            </Text>
          </div>
        )}
        {note}
        <div data-gate-space="" className="h-[calc(var(--gate-gap,4.5rem)-1.25rem)]" />
        {children}
        {footer !== undefined && (
          <div data-gate-words="" className="min-h-[calc(0.75rem+var(--text-2xs--line-height))] pt-3">
            <Words>{footer}</Words>
          </div>
        )}
      </div>
    </div>
  );
}

export function Aside({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "danger" }): ReactNode {
  return (
    <div className="pt-2">
      <Text tone={tone} as="p">
        {children}
      </Text>
    </div>
  );
}

export function Gap({ error = null, note = null, bare = false, children }: { error?: string | null; note?: string | null; bare?: boolean; children?: ReactNode }): ReactNode {
  return (
    <div {...(!bare && { "data-gate-room": "" })} className={`flex flex-col pt-1.5 ${bare ? "min-h-8" : "min-h-[var(--gate-gap,4.5rem)]"}`}>
      <div role="alert">
        {error !== null && (
          <Text role="small" tone="danger" as="p">
            {error}
          </Text>
        )}
      </div>
      {error === null && note !== null && (
        <Text role="small" tone="muted" as="p">
          {note}
        </Text>
      )}
      {children !== undefined && <div className="mt-auto">{children}</div>}
    </div>
  );
}

export const HIT = "relative inline-block [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:inset-x-0 [@media(pointer:coarse)]:after:-inset-y-3 [@media(pointer:coarse)]:after:content-['']";

export const WORD = "tap relative inline-block text-2xs [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:inset-x-0 [@media(pointer:coarse)]:after:-inset-y-3 [@media(pointer:coarse)]:after:content-[''] text-muted underline decoration-edge-strong decoration-1 underline-offset-2 hover:text-fg disabled:text-faint";

export const HOME_PATH = "/";

export const HOME_LABEL = "Open Reemoat";

export function openReemoat(): void {
  window.location.replace("/");
}

export function ToHome(): ReactNode {
  return (
    <button type="button" onClick={openReemoat} className={WORD}>
      {HOME_LABEL}
    </button>
  );
}
