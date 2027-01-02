import { forwardRef, useLayoutEffect, useRef, type MouseEvent, type ReactNode, type TextareaHTMLAttributes } from "react";

const LAYER = "min-w-0 [grid-area:1/1] px-2 py-1";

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
    <div ref={box} className="md-read grid w-full text-sm wrap-anywhere">
      <div aria-hidden="true" className={`${LAYER} invisible whitespace-pre-wrap wrap-anywhere`}>{`${text}\u200b`}</div>
      {children}
    </div>
  );
}

export function ProseRead({ onClick, hint, children }: { onClick?: (event: MouseEvent<HTMLDivElement>) => void; hint?: string | undefined; children?: ReactNode }): ReactNode {
  return (
    <div onClick={onClick} className={`w-full text-base wrap-anywhere ${LAYER} ${onClick === undefined ? "" : "cursor-text"}`}>
      {hint === undefined ? children : <p className="md-read text-sm text-faint">{hint}</p>}
    </div>
  );
}

export const ProseArea = forwardRef<HTMLTextAreaElement, Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className" | "style">>(function ProseArea(props, ref) {
  return <textarea {...props} ref={ref} rows={1} className={`${LAYER} no-focus-ring block h-full min-h-0 w-full resize-none overflow-hidden bg-transparent leading-[inherit] wrap-anywhere caret-focus outline-none placeholder:text-faint contrast-more:focus:outline-2 contrast-more:focus:outline-solid contrast-more:focus:outline-focus`} />;
});
