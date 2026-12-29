import { ImageUp, Pencil, Trash2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Button, FIELD, Icon, Menu, menuRow } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { squared } from "../squared";
import { AgentAvatar } from "./Avatar";
import type { Agent } from "../types";

const EMOJI = ["🤖", "🧠", "🦊", "🐙", "🦉", "🐝", "🦄", "🐳", "🔧", "🧪", "🔍", "📝", "🛠️", "🚀", "🧭", "🛡️", "📦", "🎨", "🧹", "⚡", "🌱", "🔥", "💡", "🎯"];

/** The agent as it is drawn: a picture held here over everything, else what `agent` carries. */
export function AvatarFace({ agent, upload, size }: { agent: Agent; upload: string | null; size: number }): ReactNode {
  if (upload === null) return <AgentAvatar agent={agent} size={size} />;
  return (
    <span style={{ width: size, height: size }} className="inline-flex shrink-0 overflow-hidden rounded-full bg-raised">
      <img src={upload} alt="" className="h-full w-full object-cover" />
    </span>
  );
}

/** The picture is the button. What it picks is handed up and kept by the caller: nothing is sent from here. */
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
  const [other, setOther] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (disabled) return <span className="inline-flex">{face}</span>;
  return (
    <div className={`flex flex-col gap-1 ${align === "right" ? "items-end" : "items-start"}`}>
      <Menu
        align={align}
        trigger={(open, toggle) => (
          <button type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={toggle} className="tap press relative inline-flex items-center justify-center rounded-full ring-offset-2 ring-offset-surface hover:ring-2 hover:ring-edge-strong focus-visible:ring-2">
            {face}
            <span aria-hidden="true" className="absolute right-0 bottom-0 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-surface text-muted">
              <Icon as={Pencil} size={10} />
            </span>
          </button>
        )}
        panelClassName="w-80"
      >
        {(close) => (
          <div role="presentation">
            <button
              type="button"
              role="menuitem"
              className={`${menuRow("center")} hover:bg-raised`}
              onClick={() => {
                close();
                file.current?.click();
              }}
            >
              <Icon as={ImageUp} size={15} />
              Upload an image
            </button>
            <div role="group" aria-label="Emoji" className="grid grid-cols-8 gap-0.5 py-1">
              {EMOJI.map((one) => (
                <button
                  key={one}
                  type="button"
                  role="menuitem"
                  aria-label={one}
                  onClick={() => {
                    setError(null);
                    onEmoji(one);
                    close();
                  }}
                  className="tap flex aspect-square items-center justify-center rounded-md text-lg hover:bg-raised"
                >
                  {one}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 px-1 pb-1">
              <input
                {...VERBATIM_FIELD}
                aria-label="Another emoji"
                maxLength={32}
                placeholder="Another emoji"
                value={other}
                onChange={(event) => setOther(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") return;
                  // Keys here are typed, not walked: the list's own handler sits above this input.
                  event.stopPropagation();
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  if (other.trim() === "") return;
                  onEmoji(other.trim());
                  setOther("");
                  close();
                }}
                className={`${FIELD} min-w-0 flex-1`}
              />
              <Button
                size="sm"
                disabled={other.trim() === ""}
                onClick={() => {
                  onEmoji(other.trim());
                  setOther("");
                  close();
                }}
              >
                Use
              </Button>
            </div>
            {has && (
              <button
                type="button"
                role="menuitem"
                className={`${menuRow("center")} text-muted hover:bg-raised hover:text-fg`}
                onClick={() => {
                  setError(null);
                  onRemove();
                  close();
                }}
              >
                <Icon as={Trash2} size={15} />
                Remove
              </button>
            )}
          </div>
        )}
      </Menu>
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
