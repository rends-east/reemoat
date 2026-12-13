// A command's raw output as a terminal would leave it on screen, without its colours: the card draws it (Q3.757) and the agent is sent it (Q2.289).

const ESC = "\u001b";
const BEL = "\u0007";

/**
 * Escape sequences are dropped, `\r` returns to the line's start and later text overwrites, `\b` steps back, and an
 * erase-in-line (`ESC[K`) clears; a sequence cut off at the end of the input is dropped with it.
 */
export function screenText(raw: string): string {
  const lines: string[] = [];
  let line: string[] = [];
  let col = 0;
  const put = (char: string): void => {
    while (line.length < col) line.push(" ");
    line[col] = char;
    col += 1;
  };

  let at = 0;
  while (at < raw.length) {
    const char = raw[at]!;
    if (char === ESC) {
      at = skipEscape(raw, at, (final, params) => {
        if (final !== "K") return;
        if (params === "2") line = [];
        else if (params === "1") line = line.map((kept, index) => (index < col ? " " : kept));
        else line.length = Math.min(line.length, col);
      });
      continue;
    }
    at += 1;
    if (char === "\n") {
      lines.push(line.join(""));
      line = [];
      col = 0;
    } else if (char === "\r") {
      col = 0;
    } else if (char === "\b") {
      col = Math.max(0, col - 1);
    } else if (char === "\t" || char >= " ") {
      if (char === "\u007f" || (char >= "\u0080" && char <= "\u009f")) continue;
      put(char);
    }
  }
  lines.push(line.join(""));
  return lines.join("\n");
}

/** Where the sequence opening at `start` ends; CSI's final byte and parameters go to `onCsi`. */
function skipEscape(raw: string, start: number, onCsi: (final: string, params: string) => void): number {
  const kind = raw[start + 1];
  if (kind === undefined) return raw.length;
  if (kind === "[") {
    let at = start + 2;
    while (at < raw.length && raw[at]! >= "0" && raw[at]! <= "?") at += 1;
    const params = raw.slice(start + 2, at);
    while (at < raw.length && raw[at]! >= " " && raw[at]! <= "/") at += 1;
    if (at >= raw.length) return raw.length;
    onCsi(raw[at]!, params);
    return at + 1;
  }
  // OSC, DCS, SOS, PM and APC run to a string terminator; OSC also ends on BEL.
  if (kind === "]" || kind === "P" || kind === "X" || kind === "^" || kind === "_") {
    for (let at = start + 2; at < raw.length; at += 1) {
      if (raw[at] === BEL && kind === "]") return at + 1;
      if (raw[at] === ESC && raw[at + 1] === "\\") return at + 2;
    }
    return raw.length;
  }
  let at = start + 1;
  while (at < raw.length && raw[at]! >= " " && raw[at]! <= "/") at += 1;
  return Math.min(raw.length, at + 1);
}

/** The newest `maxBytes` of `text` in UTF-8, cut on a character boundary. */
export function lastUtf8(text: string, maxBytes: number): string {
  let bytes = 0;
  let at = text.length;
  while (at > 0) {
    const code = text.codePointAt(at - 1)!;
    // A low surrogate: step back over the pair as one character.
    const pair = at >= 2 && code >= 0xdc00 && code <= 0xdfff;
    const point = pair ? text.codePointAt(at - 2)! : code;
    const size = point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
    if (bytes + size > maxBytes) break;
    bytes += size;
    at -= pair ? 2 : 1;
  }
  return text.slice(at);
}

/** The longest output a run hands its agent, from its end. */
export const SENT_OUTPUT_BYTES = 8 * 1024;

/** The fence for `text`: longer than any backtick run inside it. */
function fenceFor(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((run) => run[0].length));
  return "`".repeat(longest + 1);
}

/** What the agent is sent when a run it wrote ends (Q2.289): the command, how it ended, and the newest of what it printed. */
export function outputMessage(command: string, end: { code: number | null; signal: string | null }, screen: string): string {
  const output = lastUtf8(screen.replace(/\n+$/, ""), SENT_OUTPUT_BYTES);
  const how = end.code !== null ? `exit ${String(end.code)}` : end.signal !== null ? `ended by ${end.signal}` : "ended";
  const said = fenceFor(command);
  const printed = fenceFor(output);
  return [
    `I ran this from your message (${how}):`,
    `${said}sh`,
    command,
    said,
    output === "" ? "It printed nothing." : "Output:",
    ...(output === "" ? [] : [printed, output, printed]),
  ].join("\n");
}
