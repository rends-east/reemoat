import { useEffect, useState, type ReactNode } from "react";
import { COPY_FAILED, copyText } from "./clipboard.js";
import { CopyGlyph, TickGlyph } from "./glyphs.js";
import { IconButton } from "./IconButton.js";
import { toast } from "./toast.js";

/** Copy one value from beside it: its glyph turns into a tick, and a toast says so when the platform refuses. */
export function CopyButton({ value, label }: { value: string; label: string }): ReactNode {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1400);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <IconButton
      icon={copied ? TickGlyph : CopyGlyph}
      label={copied ? "Copied" : `Copy ${label}`}
      title={`Copy ${label}`}
      onClick={() => {
        void copyText(value).then((ok) => {
          if (ok) setCopied(true);
          else toast("error", COPY_FAILED);
        });
      }}
    />
  );
}
