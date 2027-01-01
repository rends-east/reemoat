const PIECES = 10;
export const REST = "The rest is in reemoat.";

export const plainMentions = (text: string): string =>
  text.replace(/\[([^\]]*)\]\(mention:\/\/[^)]*\)/g, "$1").replace(/<!(channel|here|everyone)[^>]*>/g, "$1").replace(/@(?=(all|channel|here|everyone)\b)/gi, "@\u200b");

const UNLINKED = /```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|(?<!`)(?<ticks>`+)(?!`)[^\n]*?(?<!`)\k<ticks>(?!`)|!?\[[^[\]\n]{0,500}\]\([^)\s]{0,2000}\)|<[^>\s]{1,500}>|\bhttps?:\/\/\S+|\bwww\.\S+/;

export function linkTasks(text: string, prefix: string, url: string | null, tasks: ReadonlyMap<number, string>): string {
  if (url === null) return text;
  return text.replace(new RegExp(`${UNLINKED.source}|(?<![\\w/\\[-])${prefix}-(?<number>\\d{1,9})(?![\\w\\]-])`, "g"), (key, _ticks, number: string | undefined) => {
    const id = number === undefined ? undefined : tasks.get(Number(number));
    return id === undefined ? key : `[${key}](${url}${id})`;
  });
}

export function split(text: string, limit: number | null, unit: "chars" | "bytes"): string[] {
  const size = (value: string): number => (unit === "bytes" ? Buffer.byteLength(value) : value.length);
  if (limit === null || size(text) <= limit) return [text];
  const room = Math.max(16, limit - 16);
  const lines: string[] = [];
  for (const line of text.split("\n")) {
    if (size(line) <= room / 2) lines.push(line);
    else {
      let part = "";
      for (const char of line) {
        if (size(part + char) > room / 2) {
          lines.push(part);
          part = "";
        }
        part += char;
      }
      lines.push(part);
    }
  }
  const pieces: string[] = [];
  let current: string[] = [];
  let fence: string | null = null;
  let header: string[] = [];
  let before: string | null = null;
  let carried = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] as string;
    const row = fence === null && line.trimStart().startsWith("|");
    if (!row) header = [];
    else if (header.length === 0 && /^[\s|:-]+$/.test(lines[i + 1] ?? "") && (lines[i + 1] ?? "").includes("-")) header = [line, lines[i + 1] as string];
    if (size([...current, line].join("\n")) > room && current.length > carried) {
      const blank = fence === null ? current.lastIndexOf("") : -1;
      if (blank > carried && size(current.slice(0, blank).join("\n")) >= room / 2) {
        const rest = current.slice(blank + 1);
        pieces.push(current.slice(0, blank).join("\n"));
        current = rest;
      } else {
        pieces.push([...current, ...(fence === null ? [] : [before as string])].join("\n"));
        current = fence !== null ? [fence] : row && !header.includes(line) ? [...header] : [];
      }
      carried = fence !== null || (row && header.length > 0) ? current.length : 0;
    }
    current.push(line);
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark !== undefined) {
      if (fence === null) {
        fence = line;
        before = mark;
      } else if (mark.startsWith(before as string)) fence = null;
    }
  }
  if (current.join("").trim() !== "") pieces.push(current.join("\n"));
  const found = pieces.filter((piece) => piece.trim() !== "");
  return found.length <= PIECES ? found : [...found.slice(0, PIECES), REST];
}
