import { Pencil } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

const MOVE = "relative inline-flex transition-transform duration-150 ease-[ease] motion-reduce:transition-none [@media(hover:hover)]:group-hover/picture:scale-105 group-focus-visible/picture:scale-105 [@media(hover:hover)]:group-aria-expanded/picture:scale-105 group-active/picture:scale-100! motion-reduce:scale-100!";
const SHADE = "inline-flex [--dim:0.86] [[data-theme=dark]_&]:[--dim:0.78] transition-[filter] duration-150 ease-[ease] [@media(hover:hover)]:group-hover/picture:brightness-(--dim) group-focus-visible/picture:brightness-(--dim) [@media(hover:hover)]:group-aria-expanded/picture:brightness-(--dim) group-active/picture:brightness-[calc(var(--dim)-0.08)]!";

const BADGE_FROM = 48;

export function Picture({ children }: { children: ReactNode }): ReactNode {
  const holder = useRef<HTMLSpanElement | null>(null);
  const [badge, setBadge] = useState(false);
  useLayoutEffect(() => {
    const element = holder.current;
    if (element === null) return;
    const measure = (): void => setBadge(element.offsetWidth >= BADGE_FROM);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  return (
    <span ref={holder} data-picture="" className={MOVE}>
      <span className={SHADE}>{children}</span>
      {badge && (
        <span aria-hidden="true" className="absolute right-0 bottom-0 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-surface text-muted">
          <Pencil size={10} aria-hidden={true} />
        </span>
      )}
    </span>
  );
}
