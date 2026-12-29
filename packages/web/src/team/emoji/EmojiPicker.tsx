import { SearchInput, Stack, Text } from "@reemoat/ui";
import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, Icon } from "../../ui/bits";
import { isEmoji } from "../reactions/words";
import { EMOJI_GROUPS, findEmoji, type Emoji } from "./names";

const CELL = "tap press flex aspect-square min-w-0 items-center justify-center rounded-md text-lg [@media(hover:hover)]:hover:bg-raised focus-visible:bg-raised";

/** The next cell in the direction of an arrow, by where the cells are drawn, so headings between groups do not break the walk. */
function neighbour(cells: HTMLElement[], from: HTMLElement, key: string): HTMLElement | undefined {
  const at = cells.indexOf(from);
  if (key === "ArrowLeft") return cells[at - 1];
  if (key === "ArrowRight") return cells[at + 1];
  const here = from.getBoundingClientRect();
  const down = key === "ArrowDown";
  const rows = cells.filter((cell) => (down ? cell.getBoundingClientRect().top > here.top + 1 : cell.getBoundingClientRect().top < here.top - 1));
  const top = down ? rows[0]?.getBoundingClientRect().top : rows.at(-1)?.getBoundingClientRect().top;
  const line = rows.filter((cell) => cell.getBoundingClientRect().top === top);
  return line.sort((a, b) => Math.abs(a.getBoundingClientRect().left - here.left) - Math.abs(b.getBoundingClientRect().left - here.left))[0];
}

/** The one emoji picker: a search, what was typed offered as it is, the groups, and Remove. Escape is its layer's. */
export function EmojiPicker({ onPick, onRemove, quick, above }: { onPick: (emoji: string) => void; onRemove?: (() => void) | undefined; /** Stand first, over the groups. */ quick?: readonly string[] | undefined; /** Rows over the search. */ above?: ReactNode }): ReactNode {
  const [query, setQuery] = useState("");
  const search = useRef<HTMLDivElement | null>(null);
  const grid = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (window.matchMedia("(pointer: coarse)").matches) return;
    // A frame later: the layer that holds this is still being placed.
    const frame = requestAnimationFrame(() => search.current?.querySelector("input")?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  const typed = query.trim();
  const own = isEmoji(typed) ? typed : null;
  const found = typed === "" || own !== null ? null : findEmoji(typed);
  const cells = (): HTMLElement[] => [...(grid.current?.querySelectorAll<HTMLElement>("[data-emoji]") ?? [])];
  const walk = (event: KeyboardEvent): void => {
    if (!event.key.startsWith("Arrow") || !(event.target instanceof HTMLElement) || event.target.dataset["emoji"] === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const next = neighbour(cells(), event.target, event.key);
    if (next !== undefined) next.focus();
    else if (event.key === "ArrowUp") search.current?.querySelector("input")?.focus();
  };
  const cell = (emoji: string, words: string, key: string): ReactNode => (
    <button key={key} type="button" data-emoji={emoji} aria-label={words === "" ? emoji : `${emoji} ${words}`} onClick={() => onPick(emoji)} className={CELL}>
      {emoji}
    </button>
  );
  const group = (title: string, items: readonly Emoji[]): ReactNode => (
    <div key={title} role="group" aria-label={title} className="flex flex-col gap-1">
      <Text role="caption" tone="faint">{title}</Text>
      <div className="grid grid-cols-8">{items.map((one) => cell(one.emoji, one.words, one.emoji))}</div>
    </div>
  );
  return (
    <Stack gap="xs" align="stretch">
      {above}
      <div
        ref={search}
        onKeyDown={(event) => {
          if (event.key === "Escape") return;
          // Keys here are typed, not walked by the layer above.
          event.stopPropagation();
          if (event.key === "ArrowDown") {
            event.preventDefault();
            cells()[0]?.focus();
          } else if (event.key === "Enter") {
            event.preventDefault();
            const first = own ?? (found ?? [])[0]?.emoji;
            if (first !== undefined) onPick(first);
          }
        }}
      >
        <SearchInput label="Search emoji" value={query} onChange={setQuery} />
      </div>
      <div ref={grid} onKeyDown={walk} className="relative max-h-64 overflow-y-auto overscroll-contain">
        {own !== null ? (
          <div className="grid grid-cols-8">{cell(own, "", "own")}</div>
        ) : found !== null ? (
          found.length === 0 ? <Text role="small" tone="muted" as="p">Nothing found.</Text> : <div className="grid grid-cols-8">{found.map((one) => cell(one.emoji, one.words, one.emoji))}</div>
        ) : (
          <Stack gap="s" align="stretch">
            {quick !== undefined && <div role="group" aria-label="Quick" className="grid grid-cols-8">{quick.map((one) => cell(one, "", `quick-${one}`))}</div>}
            {EMOJI_GROUPS.map((one) => group(one.title, one.items))}
          </Stack>
        )}
      </div>
      {onRemove !== undefined && (
        <Button size="sm" tone="ghost" onClick={onRemove}>
          <Icon as={Trash2} size={14} />
          Remove
        </Button>
      )}
    </Stack>
  );
}
