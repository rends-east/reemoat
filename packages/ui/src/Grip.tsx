import { GripVertical } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { Icon } from "./Icon.js";
import type { Pressable } from "./reorder.js";

export function Grip({ label, press, onStep, onPress, hint }: { label?: string; press?: Pressable; onStep?: (by: -1 | 1) => void; onPress?: (button: HTMLButtonElement) => void; hint?: string }): ReactNode {
  const button = useRef<HTMLButtonElement | null>(null);
  if (press === undefined) return <span aria-hidden="true" className="w-6 shrink-0" />;
  return (
    <button
      ref={button}
      type="button"
      aria-label={label}
      title={hint}
      {...press}
      onClick={(event) => onPress?.(event.currentTarget)}
      onKeyDown={(event) => {
        const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
        if (by === 0 || onStep === undefined) return;
        event.preventDefault();
        onStep(by);
        requestAnimationFrame(() => button.current?.focus());
      }}
      className="tap relative z-10 flex h-5 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-finish after:absolute after:inset-x-0 after:-inset-y-1.5 [@media(pointer:coarse)]:after:-inset-y-3"
    >
      <Icon as={GripVertical} size={14} />
    </button>
  );
}

export function carried(before: readonly string[], after: readonly string[]): string | undefined {
  const rest = (list: readonly string[], id: string): string => list.filter((one) => one !== id).join("\n");
  return before.find((id, at) => after[at] !== id && rest(before, id) === rest(after, id));
}
