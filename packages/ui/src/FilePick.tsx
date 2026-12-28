import { useRef, type ReactNode } from "react";
import type { IconType } from "./Button.js";
import { Icon } from "./Icon.js";

/** A picture or a file chosen from the computer: the children are what is pressed, and the chooser is the system's own. */
export function FilePick({ label, accept, disabled = false, onPick, shade, children }: { label: string; accept: string; disabled?: boolean; onPick: (file: File) => void; /** A glyph on the darkened circle: under the pointer and on focus, always under a finger. */ shade?: IconType; children: ReactNode }): ReactNode {
  const chooser = useRef<HTMLInputElement | null>(null);
  return (
    <>
      <button type="button" disabled={disabled} onClick={() => chooser.current?.click()} aria-label={label} title={label} className="tap press group/pick relative flex rounded-full disabled:opacity-60">
        {children}
        {shade !== undefined && (
          <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-full bg-viewer/55 text-on-viewer opacity-0 group-hover/pick:opacity-100 group-focus-visible/pick:opacity-100 [@media(pointer:coarse)]:opacity-100">
            <Icon as={shade} size={16} />
          </span>
        )}
      </button>
      <input
        ref={chooser}
        type="file"
        accept={accept}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file !== undefined) onPick(file);
        }}
      />
    </>
  );
}
