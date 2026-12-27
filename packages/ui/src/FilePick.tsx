import { useRef, type ReactNode } from "react";

/** A picture or a file chosen from the computer: the children are what is pressed, and the chooser is the system's own. */
export function FilePick({ label, accept, disabled = false, onPick, children }: { label: string; accept: string; disabled?: boolean; onPick: (file: File) => void; children: ReactNode }): ReactNode {
  const chooser = useRef<HTMLInputElement | null>(null);
  return (
    <>
      <button type="button" disabled={disabled} onClick={() => chooser.current?.click()} aria-label={label} title={label} className="tap press flex rounded-full disabled:opacity-60">
        {children}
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
