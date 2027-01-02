import { ImageUp } from "lucide-react";
import { Picture } from "@reemoat/ui";
import { useRef, useState, type ReactNode } from "react";
import { Icon, menuRow } from "../../ui/bits";
import { Popover } from "../../ui/kit/Popover";
import { EmojiPicker } from "../emoji/EmojiPicker";
import { squared } from "../squared";
import { AgentAvatar } from "./Avatar";
import type { Agent } from "../types";

export function AvatarFace({ agent, upload, size }: { agent: Agent; upload: string | null; size: number }): ReactNode {
  if (upload === null) return <AgentAvatar agent={agent} size={size} />;
  return (
    <span style={{ width: size, height: size }} className="inline-flex shrink-0 overflow-hidden rounded-full bg-raised">
      <img src={upload} alt="" className="h-full w-full object-cover" />
    </span>
  );
}

export function AvatarPicker({
  face,
  label = "Change picture",
  has,
  disabled = false,
  align = "right",
  onEmoji,
  onImage,
  onRemove,
}: {
  face: ReactNode;
  label?: string;
  has: boolean;
  disabled?: boolean;
  align?: "left" | "right";
  onEmoji: (emoji: string) => void;
  onImage: (file: File) => void;
  onRemove: () => void;
}): ReactNode {
  const file = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState<string | null>(null);
  if (disabled) return <span className="inline-flex">{face}</span>;
  return (
    <div className={`flex flex-col gap-1 ${align === "right" ? "items-end" : "items-start"}`}>
      <button ref={button} type="button" aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)} className="tap group/picture relative inline-flex [&_[title]]:pointer-events-none items-center justify-center rounded-full">
        <Picture>{face}</Picture>
      </button>
      {open && (
        <Popover anchor={button} label={label} align={align} width="20rem" onClose={() => setOpen(false)} initialFocus={() => null}>
          <EmojiPicker
            above={
              <button
                type="button"
                className={`${menuRow("center")} hover:bg-hover`}
                onClick={() => {
                  setOpen(false);
                  file.current?.click();
                }}
              >
                <Icon as={ImageUp} size={15} />
                Upload an image
              </button>
            }
            onPick={(emoji) => {
              setError(null);
              setOpen(false);
              onEmoji(emoji);
            }}
            {...(has && {
              onRemove: () => {
                setError(null);
                setOpen(false);
                onRemove();
              },
            })}
          />
        </Popover>
      )}
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="hidden"
        aria-label="Upload an image"
        tabIndex={-1}
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          event.target.value = "";
          if (chosen === undefined) return;
          setError(null);
          void squared(chosen).then(
            (small) => onImage(new File([small], chosen.name, { type: small.type })),
            () => setError("That file is not a picture."),
          );
        }}
      />
      {error !== null && (
        <span role="alert" className="text-xs text-danger">
          {error}
        </span>
      )}
    </div>
  );
}
