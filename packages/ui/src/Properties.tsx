import type { ReactNode } from "react";
import { useRowLock } from "./Lock.js";
import { Stack } from "./Stack.js";
import { Text } from "./Text.js";

export function Properties({ label, children }: { label?: string; children: ReactNode }): ReactNode {
  return (
    <div role="group" aria-label={label} className="min-w-0">
      <Stack gap="none">{children}</Stack>
    </div>
  );
}

export function Prop({ name, title, card = false, dense = false, locked, children }: { name: string; title?: string; card?: boolean; dense?: boolean; locked?: string; children: ReactNode }): ReactNode {
  const lock = useRowLock(locked);
  if (card) {
    return lock.hold(
      <div title={title} {...lock.attrs} data-prop={name} className={`relative -mx-2 flex min-h-11 items-center justify-between gap-x-4 rounded-md px-2 py-3 text-sm leading-5 after:absolute after:inset-x-2 after:bottom-0 after:h-px after:bg-edge ${lock.look}`}>
        <span className="shrink-0 text-fg">{name}</span>
        {lock.note}
        <div className="flex min-w-0 flex-1 flex-col items-end text-right text-muted wrap-anywhere [&>*]:max-w-[calc(100%+1rem)] [&_button>svg]:hidden [&_button.pr-4]:pr-2">{children}</div>
      </div>,
    );
  }
  const line = dense ? "min-h-8" : "min-h-9";
  return lock.hold(
    <div title={title} {...lock.attrs} data-prop={name} className={`grid grid-cols-[5rem_minmax(0,1fr)] gap-2 ${dense ? "items-center" : "items-baseline"} ${lock.look}`}>
      <div className={`flex ${line} items-center [@media(pointer:coarse)]:min-h-11`}>
        <Text role="small" tone="muted" truncate>{name}</Text>
      </div>
      <div className={`flex ${line} min-w-0 flex-col items-start justify-center text-sm wrap-anywhere [&>*]:max-w-full [@media(pointer:coarse)]:min-h-11 ${dense ? "[@media(pointer:fine)]:[&_button]:min-h-8" : ""}`}>{children}</div>
      {lock.note}
    </div>,
  );
}

export function Valued({ mark, title, muted = false, children }: { mark?: ReactNode; title?: string; muted?: boolean; children: ReactNode }): ReactNode {
  return (
    <span title={title} className={`flex min-w-0 items-center gap-2 self-center ${muted ? "text-muted" : ""}`}>
      <span className="flex size-4 shrink-0 items-center justify-center">{mark}</span>
      <span className="flex min-w-0 items-center gap-1">{children}</span>
    </span>
  );
}
