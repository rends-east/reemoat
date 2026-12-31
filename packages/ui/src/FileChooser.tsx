import { useRef, type ReactNode } from "react";

export function useFileChooser({ accept, folder = false, label, onPick }: { accept?: string; folder?: boolean; label: string; onPick: (files: File[]) => void }): { open: () => void; input: ReactNode } {
  const chooser = useRef<HTMLInputElement | null>(null);
  return {
    open: () => chooser.current?.click(),
    input: (
      <input
        ref={chooser}
        type="file"
        aria-label={label}
        {...(accept !== undefined && { accept })}
        {...(folder && { webkitdirectory: "" })}
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          if (files.length > 0) onPick(files);
        }}
      />
    ),
  };
}
