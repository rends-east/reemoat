import { useState, type ReactNode } from "react";
import { Chevron } from "./Chevron.js";

const LINE = "border-tie";
const RING = "shadow-[0_0_0_1.5px_var(--color-sunken)]";
const MOVE = "duration-[260ms] ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none";
const ELBOW = { 1: "-left-3.5 w-3.5", 2: "-left-1.5 w-1.5" };
const INDENT = { 1: "pl-6", 2: "pl-4" };
const NEW_MS = 8000;

export function TieNode({ family, step, card, edges, children }: { family: string; step: 0 | 1 | 2; card: ReactNode; edges?: number | undefined; children?: ReactNode }): ReactNode {
  return (
    <div data-family={family} data-root={step === 0 ? "" : undefined} className={`flex shrink-0 flex-col ${step === 0 ? "isolate" : ""}`}>
      <div className={`relative z-[2] flex flex-col ${edges ? `rounded-lg ${RING}` : ""}`}>
        {step !== 0 && <span aria-hidden="true" className={`pointer-events-none absolute -top-1.5 bottom-1/2 rounded-bl-[10px] border-b-[1.5px] border-l-[1.5px] ${LINE} ${ELBOW[step]}`} />}
        {card}
      </div>
      {edges !== undefined && (
        <div aria-hidden="true" className={`relative overflow-hidden transition-[height] ${MOVE} ${edges === 0 ? "h-0" : edges === 1 ? "h-[6.5px]" : "h-[13px]"}`}>
          <span className={`absolute inset-x-2.5 -top-[12.5px] z-[1] h-[19px] rounded-b-lg bg-surface ${RING}`} />
          <span className="absolute inset-x-[18px] -top-1.5 h-[19px] rounded-b-lg bg-[color-mix(in_srgb,var(--color-surface)_55%,var(--color-sunken))]" />
        </div>
      )}
      {children}
    </div>
  );
}

export function TieKids({ open, children }: { open: boolean; children: ReactNode }): ReactNode {
  return (
    <div inert={!open} className={`grid grid-cols-[minmax(0,1fr)] transition-[grid-template-rows] ${MOVE} ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
      <div className="min-h-0 overflow-y-clip">
        <div className="flex flex-col pb-1">{children}</div>
      </div>
    </div>
  );
}

export function TieKid({ of, step, last, born, children }: { of: string | null; step: 1 | 2; last: boolean; born: number; children: ReactNode }): ReactNode {
  const [arriving] = useState(() => Date.now() - born < NEW_MS);
  return (
    <div data-kid-of={of ?? undefined} className={`grid grid-cols-[minmax(0,1fr)] ${arriving ? `grid-rows-[1fr] transition-[grid-template-rows] starting:grid-rows-[0fr] ${MOVE}` : ""}`}>
      <div className={`relative min-h-0 ${INDENT[step]} ${arriving ? "overflow-y-clip" : ""}`}>
        {!last && <span aria-hidden="true" className={`pointer-events-none absolute inset-y-0 left-2.5 border-l-[1.5px] ${LINE}`} />}
        <div aria-hidden="true" className="h-1.5" />
        {children}
      </div>
    </div>
  );
}

export function TieSlot(): ReactNode {
  return <div data-slot aria-hidden="true" className="h-10 rounded-lg border-2 border-dashed border-live" />;
}

export function TieFold({ folded, closed, total, onPress }: { folded: boolean; closed: number; total: number; onPress?: (() => void) | undefined }): ReactNode {
  return (
    <button
      type="button"
      aria-expanded={!folded}
      aria-label={`Subtasks, ${closed} of ${total} done`}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        onPress?.();
      }}
      className="relative inline-flex h-[1.625rem] shrink-0 items-center gap-1 rounded-md px-2 text-2xs leading-4 whitespace-nowrap text-muted tabular-nums hover:bg-fill-hover [@media(pointer:coarse)]:h-9"
    >
      <span className={`flex justify-center ${folded ? "w-1.5" : "w-2.5"}`}>
        <Chevron open={!folded} />
      </span>
      {closed} of {total}
    </button>
  );
}

export function TieFrom({ words, onPress }: { words: string; onPress?: (() => void) | undefined }): ReactNode {
  return (
    <button
      type="button"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        onPress?.();
      }}
      className="tap relative block w-fit max-w-full truncate text-left text-2xs text-live-ink"
    >
      ↳ {words}
    </button>
  );
}

export function TieLines({ head, title, end, foot }: { head: ReactNode; title: ReactNode; end: ReactNode; foot?: ReactNode }): ReactNode {
  return (
    <div className="flex min-w-0 flex-col">
      {head}
      <div className="relative top-0.5 flex min-w-0 items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{title}</p>
        {foot}
        <div className="flex h-0 shrink-0 items-center [&_button]:h-[22px]! [&_button]:w-auto! [&_button]:min-w-[22px]!">{end}</div>
      </div>
    </div>
  );
}
