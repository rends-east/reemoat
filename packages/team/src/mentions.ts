export interface Mention {
  type: "agent" | "member" | "squad" | "all";
  id: string;
  /** As typed, without the `@`. */
  name: string;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const LIST = /^\s*([-*+]|\d{1,9}[.)])\s/;

/** The text without its fenced and indented code blocks. */
function prose(text: string): string {
  const kept: string[] = [];
  let fence: string | null = null;
  let blank = true;
  let code = false;
  let list = false;
  for (const line of text.split("\n")) {
    const mark = FENCE.exec(line)?.[1];
    if (fence !== null) {
      if (mark !== undefined && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) fence = null;
      continue;
    }
    if (mark !== undefined) {
      fence = mark;
      kept.push("");
      continue;
    }
    const empty = line.trim() === "";
    const indented = /^( {4}| {0,3}\t)/.test(line);
    // An indented line inside a list continues it.
    code = indented && !list && (blank || code);
    if (!empty && !indented) list = LIST.test(line);
    blank = empty;
    kept.push(code ? "" : line);
  }
  return kept.join("\n");
}

/** Blanks inline code spans; a run of backticks closes only on one of its own length. */
function withoutSpans(text: string): string {
  let out = "";
  let at = 0;
  const ticks = /`+/g;
  for (let open = ticks.exec(text); open !== null; open = ticks.exec(text)) {
    let slashes = 0;
    while (text[open.index - 1 - slashes] === "\\") slashes += 1;
    if (slashes % 2 === 1) continue;
    const closing = new RegExp(`(?<!\`)${open[0]}(?!\`)`, "g");
    closing.lastIndex = open.index + open[0].length;
    const close = closing.exec(text);
    if (close === null) continue;
    // A blank line ends the paragraph and the span with it.
    if (/\n[ \t]*\n/.test(text.slice(open.index, close.index))) continue;
    out += `${text.slice(at, open.index)} `;
    at = close.index + close[0].length;
    ticks.lastIndex = at;
  }
  return out + text.slice(at);
}

const TARGET = /\]\(\s{0,10}mention:\/\/(agent|member|squad|all)\/([\w-]{1,100})\s{0,10}\)/y;
const SKILL = /\]\(\s{0,10}mention:\/\/(skill)\/([\w-]{1,100})\s{0,10}\)/y;

/** Markdown inline links to `mention://`, each target once, in the order first named. */
export const mentionsOf = (text: string): Mention[] => linksIn(text, TARGET) as Mention[];

/** The skills a text picks, outside its quotes and code. They call nobody, so `mentionsOf` leaves them out. */
export const mentionedSkills = (text: string): string[] => linksIn(text.replace(/^ {0,3}>.*$/gm, ""), SKILL).map((one) => one.id);

function linksIn(text: string, target: RegExp): { type: string; id: string; name: string }[] {
  const body = withoutSpans(prose(text));
  const found = new Map<string, { type: string; id: string; name: string }>();
  const open: { at: number; image: boolean }[] = [];
  for (let i = 0; i < body.length; i += 1) {
    const char = body[i];
    if (char === "\\") i += 1;
    else if (char === "[") open.push({ at: i + 1, image: body[i - 1] === "!" && body[i - 2] !== "\\" });
    else if (char === "]") {
      const start = open.pop();
      if (start === undefined || start.image) continue;
      target.lastIndex = i;
      const match = target.exec(body);
      if (match === null) continue;
      const type = match[1] as string;
      const id = match[2] as string;
      const name = body.slice(start.at, i).replace(/^\s*@/, "").trim();
      if (name === "" || (type === "all" && id !== "all")) continue;
      if (!found.has(`${type} ${id}`)) found.set(`${type} ${id}`, { type, id, name: name.slice(0, 100) });
    }
  }
  return [...found.values()];
}

export const isNote = (text: string): boolean => /^\s*\/note(\s|$)/i.test(text);
