const ESCAPED = /^[ \t>]*(`{3,}(?![^\n`]*`)|~{3,})[\s\S]*?(?:^[ \t>]*\1[`~]*[ \t]*$|(?![\s\S]))|\\([!-/:-@[-`{-~])|\\(?=\n)|(?<!`)(`+)(?!`)(?:(?!\n\n)[\s\S])*?(?<!`)\3(?!`)|\[(?:\\.|[^[\]\\\n])*\]\(mention:\/\/[^)\s[]*\)|&#x([0-9a-f]+);|^ {4}(?=<)/gm;

/** A message as it was typed: Markdown's escapes off, code and mentions whole. The server's `asTyped` is its twin. */
export const asTyped = (source: string, kept: (char: string) => string = (char) => char): string =>
  source.replace(ESCAPED, (all, _fence, escaped: string | undefined, _ticks, entity: string | undefined) => {
    if (escaped !== undefined) return kept(escaped);
    if (entity !== undefined) return kept(String.fromCodePoint(Math.min(parseInt(entity, 16), 0x10ffff)));
    return /^(\\| {4})$/.test(all) ? "" : all;
  });

/** Runs `strip` where an escaped character is no mark of Markdown's. */
export function shielded(text: string, strip: (part: string) => string): string {
  const held: string[] = [];
  const out = strip(asTyped(text, (char) => String.fromCharCode(0xe000 + held.push(char) - 1)));
  return out.replace(/[\ue000-\uf8ff]/g, (mark) => held[mark.charCodeAt(0) - 0xe000] ?? mark);
}

const W = "\\p{L}\\p{N}_";

/** One line of what somebody wrote, without the marks of markdown; `snake_case` and `2 * 3` are not marks. */
export const plainLine = (text: string): string => shielded(text, stripped);

function stripped(text: string): string {
  let out = text
    .replace(/```[^\n]*\n?/g, "")
    .replace(/!\[([^[\]]*)\]\((?:(?!\]\()[^)])*\)/g, "$1")
    .replace(/\[([^[\]]+)\]\((?:(?!\]\()[^)])*\)/g, "$1")
    .replace(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+|\d+[.)][ \t]+)/gm, "")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, "$1");
  for (const mark of ["\\*\\*", "__", "\\*", "_"]) {
    out = out.replace(new RegExp(`(?<![${W}*])${mark}(?=[^\\s*_])(.+?)(?<=[^\\s*_])${mark}(?![${W}*])`, "gu"), "$1");
  }
  return out.replace(/^[ \t]*(?:\*\*|__|\*|_)(?=\p{L})/gmu, "").replace(/\s+/g, " ").trim();
}
