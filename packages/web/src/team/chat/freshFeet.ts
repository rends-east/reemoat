import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { ChatMessage } from "./model";

const SHOWN_MS = 2_500;
const TAPPED_MS = 4_000;
const JUST_SENT_MS = 3_000;
const OWN_ACT = "a, button, input, textarea, img, video, summary, [role=button]";

let sentAt = 0;

export const noteSent = (): void => void (sentAt = Date.now());

interface Feet {
  known: Set<string>;
  newest: number;
  fresh: Map<string, { until: number | null; words: string | null }>;
  tapped: Map<string, number>;
  waiting: Set<string>;
  timer: number;
}

const startNow = (): number | null => (document.hidden ? null : Date.now() + SHOWN_MS);

function flag(element: HTMLElement, name: "fresh" | "tapped" | "sending", on: boolean): void {
  if (on === (element.dataset[name] !== undefined)) return;
  if (on) element.dataset[name] = "";
  else delete element.dataset[name];
}

function paint(box: HTMLElement | null, feet: Feet): void {
  window.clearTimeout(feet.timer);
  if (box === null) return;
  const now = Date.now();
  let next = Infinity;
  const live = (until: number | null | undefined): boolean => {
    if (until === null || until === undefined || until <= now) return false;
    next = Math.min(next, until);
    return true;
  };
  for (const element of box.querySelectorAll<HTMLElement>("[data-message]")) {
    const id = element.dataset.message ?? "";
    flag(element, "fresh", live(feet.fresh.get(id)?.until));
    flag(element, "tapped", live(feet.tapped.get(id)));
    flag(element, "sending", feet.waiting.has(id));
  }
  if (next !== Infinity) feet.timer = window.setTimeout(() => paint(box, feet), next - now + 10);
}

export function useFreshFeet(box: RefObject<HTMLElement | null>, messages: readonly ChatMessage[] | undefined): void {
  const held = useRef<Feet | null>(null);

  useLayoutEffect(() => {
    if (messages === undefined) return;
    const first = held.current === null;
    const feet = (held.current ??= { known: new Set(), newest: 0, fresh: new Map(), tapped: new Map(), waiting: new Set(), timer: 0 });
    const justSent = Date.now() - sentAt < JUST_SENT_MS ? messages.findLast((one) => one.by === "person")?.id : undefined;
    const present = new Set(messages.map((one) => one.id));
    feet.waiting = new Set(messages.filter((one) => one.sending === true).map((one) => one.id));
    for (const one of messages) {
      if (feet.known.has(one.id)) {
        const mine = feet.fresh.get(one.id);
        if (mine !== undefined && mine.until === null && one.sending !== true) mine.until = startNow();
        continue;
      }
      feet.known.add(one.id);
      if (first ? one.id !== justSent : one.at < feet.newest) continue;
      const words = one.by === "person" ? one.text : null;
      const before = words === null ? undefined : [...feet.fresh].find(([id, each]) => !present.has(id) && each.words === words);
      if (before !== undefined) feet.fresh.delete(before[0]);
      feet.fresh.set(one.id, before?.[1] ?? { until: one.sending === true ? null : startNow(), words });
    }
    feet.newest = Math.max(feet.newest, ...messages.map((one) => one.at));
  }, [messages]);

  useLayoutEffect(() => {
    if (held.current !== null) paint(box.current, held.current);
  });

  useEffect(() => {
    const element = box.current;
    if (element === null) return undefined;
    const tap = (event: PointerEvent): void => {
      const feet = held.current;
      const target = event.target as HTMLElement;
      const id = target.closest<HTMLElement>("[data-message]")?.dataset.message;
      if (event.pointerType !== "touch" || feet === null || id === undefined || target.closest(OWN_ACT) !== null) return;
      feet.tapped.set(id, Date.now() + TAPPED_MS);
      paint(element, feet);
    };
    const back = (): void => {
      const feet = held.current;
      if (document.hidden || feet === null) return;
      for (const [id, each] of feet.fresh) if (each.until === null && !feet.waiting.has(id)) each.until = startNow();
      paint(element, feet);
    };
    element.addEventListener("pointerup", tap);
    document.addEventListener("visibilitychange", back);
    return () => {
      element.removeEventListener("pointerup", tap);
      document.removeEventListener("visibilitychange", back);
      window.clearTimeout(held.current?.timer);
    };
  }, [box]);
}
