/** The marks a message is drawn with, put on or taken off a selection; no React, so the checks can run it. */
export type MarkName = "bold" | "italic" | "strike" | "code" | "link" | "list" | "tasks" | "quote";

export interface Selected {
  text: string;
  start: number;
  end: number;
}

const AROUND = { bold: "**", italic: "*", strike: "~~", code: "`" } as const;
const BEFORE = { list: "- ", tasks: "- [ ] ", quote: "> " } as const;
const ANY_BEFORE = /^(- \[[ xX]\] |- |> )/;

function around({ text, start, end }: Selected, mark: string): Selected {
  // Spaces at the ends stay outside: markdown does not close a mark after one.
  const inner = text.slice(start, end);
  const from = start + (inner.length - inner.trimStart().length);
  const to = Math.max(from, end - (inner.length - inner.trimEnd().length));
  const picked = text.slice(from, to);
  const outside = text.slice(from - mark.length, from) === mark && text.slice(to, to + mark.length) === mark;
  // A single star inside a pair of them is bold's, not italic's.
  const doubled = mark === "*" && text.slice(from - 2, from) === "**" && text.slice(from - 3, from) !== "***";
  if (outside && !doubled) return { text: text.slice(0, from - mark.length) + picked + text.slice(to + mark.length), start: from - mark.length, end: to - mark.length };
  return { text: text.slice(0, from) + mark + picked + mark + text.slice(to), start: from + mark.length, end: to + mark.length };
}

function lines({ text, start, end }: Selected, mark: string): Selected {
  const from = text.lastIndexOf("\n", start - 1) + 1;
  const past = text.indexOf("\n", Math.max(from, end > start && text[end - 1] === "\n" ? end - 1 : end));
  const to = past < 0 ? text.length : past;
  const held = text.slice(from, to).split("\n");
  const has = (line: string): boolean => (ANY_BEFORE.exec(line)?.[1] ?? "").replace(/\[[xX]\]/, "[ ]") === mark;
  const off = held.every(has);
  const next = held.map((line) => (off ? line.replace(ANY_BEFORE, "") : mark + line.replace(ANY_BEFORE, ""))).join("\n");
  return { text: text.slice(0, from) + next + text.slice(to), start: from, end: from + next.length };
}

export function applyMark(held: Selected, mark: MarkName): Selected {
  if (mark === "bold" || mark === "italic" || mark === "strike" || mark === "code") return around(held, AROUND[mark]);
  if (mark === "link") {
    const picked = held.text.slice(held.start, held.end);
    const at = held.start + picked.length + 3;
    return { text: `${held.text.slice(0, held.start)}[${picked}](url)${held.text.slice(held.end)}`, start: at, end: at + 3 };
  }
  return lines(held, BEFORE[mark]);
}

/** Whether words carry marks that would change how they are drawn. */
export const formatted = (text: string): boolean => /(\*\*[^\n]+\*\*|(^|\s)\*[^\s*][^\n]*?\*|~~[^\n]+~~|`[^`\n]+`|```|\[[^\]\n]+\]\([^)\s]+\)|^(- |> |\d+\. |#{1,4} ))/m.test(text) || WRITTEN.test(text);

// What the box's Markdown says that plain words would show raw: an escape, a hard break, an address to be drawn as a link.
const WRITTEN = /\\([\\*_[\]`#>+.~=|<&!-]|$)|(https?:\/\/|mailto:)\S/m;
