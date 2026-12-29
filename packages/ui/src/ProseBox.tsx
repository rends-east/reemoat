import { forwardRef, useLayoutEffect, useRef, type MouseEvent, type ReactNode, type TextareaHTMLAttributes } from "react";

const LAYER = "min-w-0 [grid-area:1/1] px-2 py-1";

/** Words being edited: as tall as the words as typed, never less than `from` (the drawn words) and never shrinking while it stands. */
export function ProseBox({ text, from, children }: { text: string; from: number; children: ReactNode }): ReactNode {
  const box = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const node = box.current;
    if (node === null) return undefined;
    let most = from;
    const hold = (): void => {
      most = Math.max(most, node.getBoundingClientRect().height);
      node.style.minHeight = `${most}px`;
    };
    hold();
    const watch = new ResizeObserver(hold);
    watch.observe(node);
    return () => watch.disconnect();
  }, [from]);
  return (
    <div ref={box} className="grid w-full text-base wrap-anywhere">
      <div aria-hidden="true" className={`${LAYER} invisible whitespace-pre-wrap wrap-anywhere`}>{`${text}\u200b`}</div>
      {children}
    </div>
  );
}

/** The drawn words, as tall as they are. */
export function ProseRead({ onClick, children }: { onClick?: (event: MouseEvent<HTMLDivElement>) => void; children: ReactNode }): ReactNode {
  return (
    <div onClick={onClick} className={`w-full text-base wrap-anywhere ${LAYER} ${onClick === undefined ? "" : "rounded-md hover:bg-raised"}`}>
      {children}
    </div>
  );
}

export const ProseArea = forwardRef<HTMLTextAreaElement, Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className" | "style">>(function ProseArea(props, ref) {
  return <textarea {...props} ref={ref} rows={1} className={`${LAYER} block h-full min-h-0 w-full resize-none overflow-hidden rounded-md bg-raised leading-[inherit] wrap-anywhere outline-none`} />;
});
