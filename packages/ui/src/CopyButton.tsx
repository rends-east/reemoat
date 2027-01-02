import { useEffect, useState, type ReactNode } from "react";
import { COPY_FAILED, copyText } from "./clipboard.js";
import { FootSign } from "./Chatting.js";
import { CopyGlyph, TickGlyph } from "./glyphs.js";
import { IconButton } from "./IconButton.js";
import { toast } from "./toast.js";

export function CopyButton({ value, label, sign = false }: { value: string; label: string; sign?: boolean }): ReactNode {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const Control = sign ? FootSign : IconButton;
  return (
    <Control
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
