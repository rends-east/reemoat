import type { ReactNode } from "react";
import { Stack } from "./Stack.js";
import { Text } from "./Text.js";

export function Properties({ label, children }: { label?: string; children: ReactNode }): ReactNode {
  return (
    <div role="group" aria-label={label} className="min-w-0">
      <Stack gap="none">{children}</Stack>
    </div>
  );
}

/** A muted name 96 wide, then the value, which wraps inside its column; 36 a row (32 where `dense`, as in a side panel), 44 under a finger. */
export function Prop({ name, title, card = false, dense = false, children }: { name: string; title?: string; card?: boolean; dense?: boolean; children: ReactNode }): ReactNode {
  if (card) {
    return (
      <div title={title} data-prop={name} className="relative flex min-h-11 items-center justify-between gap-x-4 px-4 py-3 text-sm leading-5 after:absolute after:right-0 after:bottom-0 after:left-4 after:h-px after:bg-edge">
        <span className="shrink-0 text-fg">{name}</span>
        <div className="flex min-w-0 flex-1 flex-col items-end text-right text-muted wrap-anywhere [&>*]:max-w-[calc(100%+1rem)] [&_button>svg]:hidden [&_button.pr-4]:pr-2">{children}</div>
      </div>
    );
  }
  const line = dense ? "min-h-8" : "min-h-9";
  return (
    <div title={title} data-prop={name} className={`grid grid-cols-[6rem_minmax(0,1fr)] gap-2 ${dense ? "items-center" : "items-baseline"}`}>
      <div className={`flex ${line} items-center [@media(pointer:coarse)]:min-h-11`}>
        <Text role="small" tone="muted">{name}</Text>
      </div>
      <div className={`flex ${line} min-w-0 flex-col items-start justify-center text-sm wrap-anywhere [&>*]:max-w-full [@media(pointer:coarse)]:min-h-11 ${dense ? "[@media(pointer:fine)]:[&_button]:min-h-8" : ""}`}>{children}</div>
    </div>
  );
}

/** A value in a side panel: its mark in one slot of 16, centred, 8 to the words, so that every row's words begin at one x. */
export function Valued({ mark, title, muted = false, children }: { mark?: ReactNode; title?: string; muted?: boolean; children: ReactNode }): ReactNode {
  return (
    <span title={title} className={`flex min-w-0 items-center gap-2 self-center ${muted ? "text-muted" : ""}`}>
      <span className="flex size-4 shrink-0 items-center justify-center">{mark}</span>
      <span className="flex min-w-0 items-center gap-1">{children}</span>
    </span>
  );
}
