const W = "\\p{L}\\p{N}_";

/** One line of what somebody wrote, without the marks of markdown; `snake_case` and `2 * 3` are not marks. */
export function plainLine(text: string): string {
  let out = text
    .replace(/```[^\n]*\n?/g, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+|\d+[.)][ \t]+)/gm, "")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, "$1");
  for (const mark of ["\\*\\*", "__", "\\*", "_"]) {
    out = out.replace(new RegExp(`(?<![${W}*])${mark}(?=[^\\s*_])(.+?)(?<=[^\\s*_])${mark}(?![${W}*])`, "gu"), "$1");
  }
  return out.replace(/^[ \t]*(?:\*\*|__|\*|_)(?=\p{L})/gmu, "").replace(/\s+/g, " ").trim();
}
