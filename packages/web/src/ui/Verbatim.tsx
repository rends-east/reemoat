import { ChevronDown } from "lucide-react";
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { drawnRuns } from "@reemoat/protocol";
import { Icon } from "./bits";

export function Drawn({ text }: { text: string }): ReactNode {
  const runs = drawnRuns(text);
  if (runs.length === 1 && runs[0]!.hidden === false) return text;
  return runs.map((run, at) =>
    run.hidden ? (
      <span key={at} className="mx-0.5 rounded-sm bg-del px-1 text-del-ink">
        {run.text}
      </span>
    ) : (
      <Fragment key={at}>{run.text}</Fragment>
    ),
  );
}

export function drawnText(text: string): string {
  const runs = drawnRuns(text);
  return runs.some((run) => run.hidden) ? runs.map((run) => (run.hidden ? ` ${run.text} ` : run.text)).join("") : text;
}

export function Verbatim({ text, bound, className }: { text: string; bound: string; className: string }): ReactNode {
  const box = useRef<HTMLPreElement | null>(null);
  const [cut, setCut] = useState(false);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const node = box.current;
    if (node === null || open) return;
    const measure = (): void => setCut(node.scrollHeight > node.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [text, open]);
  const lines = text.split("\n").length;
  return (
    <>
      <pre ref={box} className={`${open ? "" : bound} overflow-auto font-mono leading-snug ${className}`}>
        <Drawn text={text} />
      </pre>
      {cut && !open && (
        <button
          onClick={() => setOpen(true)}
          className="tap flex min-h-11 items-center gap-1 rounded-sm px-2.5 py-3 text-2xs text-muted hover:text-fg"
        >
          <Icon as={ChevronDown} size={11} />
          {lines > 1 ? `Show all ${lines} lines` : "Show all"}
        </button>
      )}
    </>
  );
}
