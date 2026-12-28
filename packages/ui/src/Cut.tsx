import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** The height a folded text stays under; it ends on the last whole line above it. */
const LIMIT = 240;

/** The bottom of the last line wholly above the limit, or null where everything is. */
function lastLine(box: HTMLElement): number | null {
  if (box.scrollHeight <= LIMIT) return null;
  const top = box.getBoundingClientRect().top;
  const lines: { from: number; to: number }[] = [];
  const texts = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
    if ((node.textContent ?? "").trim() === "") continue;
    range.selectNodeContents(node);
    for (const one of range.getClientRects()) lines.push({ from: one.top - top, to: one.bottom - top });
  }
  const whole = (at: number): boolean => at <= LIMIT && !lines.some((one) => one.from < at - 2 && one.to > at + 2);
  const ends = lines.map((one) => Math.ceil(one.to)).filter(whole);
  return ends.length === 0 ? LIMIT : Math.max(...ends);
}

/** A long text folded: cut under its last whole line, which melts. */
export function Cut({ on, children }: { on: boolean; children: ReactNode }): ReactNode {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<number | null>(null);
  useLayoutEffect(() => {
    const here = box.current;
    if (!on || here === null) return;
    const measure = (): void => setAt(lastLine(here));
    measure();
    const seen = new ResizeObserver(measure);
    for (const child of here.children) seen.observe(child);
    return () => seen.disconnect();
  }, [on, children]);
  return (
    <div ref={box} className={on ? `overflow-hidden ${at === null ? "" : "melt-foot"}` : undefined} style={on ? { maxHeight: at ?? LIMIT } : undefined}>
      {children}
    </div>
  );
}
