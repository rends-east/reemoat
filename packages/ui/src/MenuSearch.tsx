import { Search } from "lucide-react";
import type { InputHTMLAttributes, ReactNode, Ref } from "react";
import { Icon } from "./Icon.js";

export function MenuSearch({ ref, ...input }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }): ReactNode {
  return (
    <div className="sticky -top-1 z-10 -mx-1 -mt-1 mb-1 flex h-7 shrink-0 items-center gap-2 border-b border-edge bg-surface [@media(pointer:coarse)]:h-11 px-3">
      <span aria-hidden="true" className="pointer-events-none inline-flex w-4 shrink-0 justify-center text-faint">
        <Icon as={Search} size={14} />
      </span>
      <input type="text" autoComplete="off" spellCheck={false} {...input} ref={ref} className="no-focus-ring h-full w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden" />
    </div>
  );
}
