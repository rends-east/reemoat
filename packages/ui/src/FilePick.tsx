import { useRef, type ReactNode } from "react";
import { Picture } from "./Picture.js";

export function FilePick({ label, accept, disabled = false, shape = "round", badge = true, onPick, children }: { label: string; accept: string; disabled?: boolean; shape?: "round" | "soft"; badge?: boolean; onPick: (file: File) => void; children: ReactNode }): ReactNode {
  const chooser = useRef<HTMLInputElement | null>(null);
  return (
    <>
      <button type="button" disabled={disabled} onClick={() => chooser.current?.click()} aria-label={label} title={label} className={`tap group/picture relative flex disabled:pointer-events-none disabled:opacity-60 ${shape === "round" ? "rounded-full" : "rounded-md"}`}>
        <Picture badge={badge}>{children}</Picture>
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
