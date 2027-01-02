import { ImageUp } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { ActionMenu } from "./ActionMenu.js";
import { Bin } from "./glyphs.js";
import { Picture } from "./Picture.js";

export function FilePick({ label, accept, disabled = false, shape = "round", onPick, onRemove, children }: { label: string; accept: string; disabled?: boolean; shape?: "round" | "soft"; onPick: (file: File) => void; onRemove?: (() => void) | undefined; children: ReactNode }): ReactNode {
  const chooser = useRef<HTMLInputElement | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const menu = onRemove !== undefined;
  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={disabled}
        onClick={() => (menu ? setOpen(!open) : chooser.current?.click())}
        aria-label={label}
        title={label}
        {...(menu && { "aria-haspopup": "menu" as const, "aria-expanded": open })}
        className={`tap group/picture relative flex [&_[title]]:pointer-events-none disabled:pointer-events-none disabled:opacity-60 ${shape === "round" ? "rounded-full" : "rounded-md"}`}
      >
        <Picture>{children}</Picture>
      </button>
      {open && onRemove !== undefined && (
        <ActionMenu
          anchor={button}
          label={label}
          onClose={() => setOpen(false)}
          items={[
            { kind: "act", label: "Choose another", icon: ImageUp, onPick: () => chooser.current?.click() },
            { kind: "act", label: "Remove picture", icon: Bin, danger: true, onPick: onRemove },
          ]}
        />
      )}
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
