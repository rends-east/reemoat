import type { ReactNode } from "react";

export interface Step {
  name: string;
  /** How much of what was empty at the start is filled now, 0 to 1. */
  filled: number;
}

const GAP = 4;
const FADE = "[mask-image:linear-gradient(to_right,#000_calc(var(--share)-24px),transparent_var(--share))]";

/**
 * A narrow strip across its column, of as many parts as there are sections to fill, with one gradient over the whole of it. A part passed is full, the one in progress shows what is filled from its left (a quarter at the least), the rest is track.
 * With `onGo` the passed parts press; without it the strip is a progress bar.
 */
export function Steps({ steps, at, onGo }: { steps: readonly Step[]; at: number; onGo?: (step: number) => void }): ReactNode {
  const count = steps.length;
  const done = at >= count;
  const words = done ? `All ${count} steps done` : `Step ${at + 1} of ${count}: ${steps[at]?.name ?? ""}`;
  const parts = steps.map((step, index) => {
    const share = index < at ? 1 : index === at ? Math.min(1, Math.max(0.25, step.filled)) : 0;
    const lit = (
      <span
        aria-hidden="true"
        style={{
          ["--share" as string]: `${share * 100}%`,
          ["--n" as string]: count,
          ["--i" as string]: index,
          backgroundSize: `calc(${count} * 100% + ${(count - 1) * GAP}px) 100%`,
          backgroundPosition: count > 1 ? `calc(${index} / ${count - 1} * 100%) 0` : "0 0",
        }}
        className={`absolute inset-0 rounded-capsule bg-[linear-gradient(to_right,var(--color-steps-start),var(--color-steps-end))] transition-[--share] duration-[240ms] ease-out motion-reduce:transition-none contrast-more:bg-fg contrast-more:[background-image:none] forced-colors:bg-[CanvasText] forced-colors:[background-image:none] ${share < 1 ? FADE : ""}`}
      />
    );
    const track = "relative block h-1 min-w-0 flex-1 overflow-hidden rounded-capsule bg-steps-track contrast-more:bg-edge-strong forced-colors:bg-[GrayText]";
    if (onGo !== undefined && index < at) {
      return (
        <button
          key={step.name}
          type="button"
          title={step.name}
          aria-label={`Step ${index + 1}: ${step.name}`}
          onClick={() => onGo(index)}
          className={`${track} overflow-visible outline-offset-4 focus-visible:outline-2 focus-visible:outline-focus after:absolute after:-inset-y-5 after:inset-x-0 after:content-[''] [@media(pointer:fine)]:after:-inset-y-2`}
        >
          <span className="absolute inset-0 overflow-hidden rounded-capsule">{lit}</span>
        </button>
      );
    }
    return (
      <span key={step.name} className={track} {...(index === at && { "aria-current": "step" as const })}>
        {lit}
      </span>
    );
  });
  const common = "flex w-full items-center gap-1";
  return onGo !== undefined ? (
    <span role="group" aria-label={words} className={common}>
      {parts}
    </span>
  ) : (
    <span role="progressbar" aria-label={words} aria-valuemin={1} aria-valuemax={count} aria-valuenow={Math.min(at + 1, count)} aria-valuetext={words} className={common}>
      {parts}
    </span>
  );
}
