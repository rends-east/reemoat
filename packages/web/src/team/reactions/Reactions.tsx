import { pillClasses } from "@reemoat/ui";
import { SmilePlus } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { IconButton } from "../../ui/bits";
import { Popover } from "../../ui/kit/Popover";
import { EmojiPicker } from "../emoji/EmojiPicker";
import { PRESS_MS } from "../../ui/touch";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { actorName } from "../talk";
import type { Reaction } from "../types";
import { EMOJIS, whoWords } from "./words";

/** A quiet row of chips with a menu to add one; who reacted is told on hover and by a long press. */
export function Reactions({ reactions, onReact, only }: { reactions: readonly Reaction[]; onReact: (emoji: string, given: boolean) => void; /** A comment keeps the chips under its text and the adding in its head. */ only?: "chips" | "add" }): ReactNode {
  const { state } = useApp();
  const names = useNames();
  const [adding, setAdding] = useState(false);
  const add = useRef<HTMLButtonElement | null>(null);
  const [told, setTold] = useState<string | null>(null);
  const press = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const mine = (one: Reaction): boolean => one.by.some((by) => by.type === "person" && by.id === state.me?.id);
  const who = (one: Reaction): string => whoWords(one.by.map((by) => actorName(by, names)));
  const toggle = (emoji: string): void => {
    const one = reactions.find((each) => each.emoji === emoji);
    onReact(emoji, one === undefined || !mine(one));
  };
  const stop = (): void => window.clearTimeout(press.current);
  const shown = reactions.find((one) => one.emoji === told);
  return (
    <div className="flex flex-wrap items-center gap-1">
      {only !== "add" && reactions.map((one) => (
        <button
          key={one.emoji}
          type="button"
          aria-pressed={mine(one)}
          aria-label={`${one.emoji} ${who(one)}`}
          title={who(one)}
          onPointerDown={() => {
            held.current = false;
            press.current = window.setTimeout(() => {
              held.current = true;
              setTold(one.emoji);
            }, PRESS_MS);
          }}
          onPointerUp={stop}
          onPointerLeave={stop}
          onPointerCancel={stop}
          onContextMenu={(event) => event.preventDefault()}
          onClick={() => {
            if (!held.current) toggle(one.emoji);
            held.current = false;
          }}
          className={`${pillClasses(mine(one))} select-none tabular-nums`}
        >
          {one.emoji} {one.by.length}
        </button>
      ))}
      {only !== "chips" && <IconButton ref={add} icon={SmilePlus} label="Add a reaction" size="sm" expanded={adding} haspopup="dialog" onClick={() => setAdding(!adding)} />}
      {adding && (
        <Popover anchor={add} label="Add a reaction" width="20rem" onClose={() => setAdding(false)} initialFocus={() => null}>
          <EmojiPicker quick={EMOJIS} onPick={(emoji) => (setAdding(false), toggle(emoji))} />
        </Popover>
      )}
      {shown !== undefined && (
        <button type="button" role="status" onClick={() => setTold(null)} className="tap w-full text-left text-2xs text-muted">
          {shown.emoji} {who(shown)}
        </button>
      )}
    </div>
  );
}
