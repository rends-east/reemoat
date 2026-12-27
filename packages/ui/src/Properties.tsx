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

/** A muted name 96 wide, then the value, which wraps inside its column; 36 a row, 44 under a finger. */
export function Prop({ name, title, card = false, children }: { name: string; title?: string; card?: boolean; children: ReactNode }): ReactNode {
  if (card) {
    return (
      <div title={title} data-prop={name} className="relative flex min-h-11 items-center justify-between gap-x-4 px-4 py-3 text-sm leading-5 after:absolute after:right-0 after:bottom-0 after:left-4 after:h-px after:bg-edge">
        <span className="shrink-0 text-fg">{name}</span>
        <div className="flex min-w-0 flex-1 flex-col items-end text-right text-muted wrap-anywhere [&>*]:max-w-[calc(100%+1rem)] [&_button>svg]:hidden">{children}</div>
      </div>
    );
  }
  return (
    <div title={title} data-prop={name} className="grid grid-cols-[6rem_minmax(0,1fr)] items-baseline gap-2">
      <div className="flex min-h-9 items-center [@media(pointer:coarse)]:min-h-11">
        <Text role="small" tone="muted">{name}</Text>
      </div>
      <div className="flex min-h-9 min-w-0 flex-col items-start justify-center text-sm wrap-anywhere [&>*]:max-w-full [@media(pointer:coarse)]:min-h-11">{children}</div>
    </div>
  );
}
