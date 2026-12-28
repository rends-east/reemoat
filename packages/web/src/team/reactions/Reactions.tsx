import { pillClasses } from "@reemoat/ui";
import { SmilePlus } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { FIELD, IconButton, Menu } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { PRESS_MS } from "../../ui/touch";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { actorName } from "../talk";
import type { Reaction } from "../types";
import { EMOJIS, isEmoji, whoWords } from "./words";

/** A quiet row of chips with a menu to add one; who reacted is told on hover and by a long press. */
export function Reactions({ reactions, onReact, only }: { reactions: readonly Reaction[]; onReact: (emoji: string, given: boolean) => void; /** A comment keeps the chips under its text and the adding in its head. */ only?: "chips" | "add" }): ReactNode {
  const { state } = useApp();
  const names = useNames();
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
      {only !== "chips" && <Menu panelClassName="w-52" trigger={(open, show) => <IconButton icon={SmilePlus} label="Add a reaction" size="sm" expanded={open} onClick={show} />}>
        {(close) => <Picker onPick={(emoji) => (close(), toggle(emoji))} />}
      </Menu>}
      {shown !== undefined && (
        <button type="button" role="status" onClick={() => setTold(null)} className="tap w-full text-left text-2xs text-muted">
          {shown.emoji} {who(shown)}
        </button>
      )}
    </div>
  );
}

function Picker({ onPick }: { onPick: (emoji: string) => void }): ReactNode {
  const [other, setOther] = useState("");
  const typed = other.trim();
  return (
    <div className="p-1">
      <div className="grid grid-cols-4 gap-1">
        {EMOJIS.map((emoji) => (
          <button key={emoji} type="button" role="menuitem" aria-label={`React with ${emoji}`} onClick={() => onPick(emoji)} className="tap flex h-10 items-center justify-center rounded-md text-lg hover:bg-raised">
            {emoji}
          </button>
        ))}
      </div>
      <form
        className="mt-1"
        onSubmit={(event) => {
          event.preventDefault();
          if (isEmoji(typed)) onPick(typed);
        }}
      >
        <input {...VERBATIM_FIELD} value={other} onChange={(event) => setOther(event.target.value)} aria-label="Any emoji" placeholder="Any emoji, then Enter" className={`${FIELD} w-full`} />
        {typed !== "" && !isEmoji(typed) && <p className="px-1 pt-1 text-2xs text-danger">One emoji.</p>}
      </form>
    </div>
  );
}
