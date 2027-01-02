export const ROWS_MOST = 1000;

export function delimiterOf(name: string, text: string): string {
  if (/\.tsv$/i.test(name)) return "\t";
  const first = text.slice(0, text.indexOf("\n") >>> 0);
  return first.split(";").length > first.split(",").length ? ";" : ",";
}

export function delimitedRows(text: string, delimiter: string): { rows: string[][]; more: number } {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let more = 0;
  const end = (): void => {
    row.push(cell);
    cell = "";
    if (row.length > 1 || row[0] !== "") {
      if (rows.length <= ROWS_MOST) rows.push(row);
      else more += 1;
    }
    row = [];
  };
  for (let at = 0; at < text.length; at += 1) {
    const one = text[at]!;
    if (quoted) {
      if (one !== '"') cell += one;
      else if (text[at + 1] === '"') cell += text[(at += 1)]!;
      else quoted = false;
    } else if (one === "\r" && text[at + 1] === "\n") continue;
    else if (one === '"' && cell === "") quoted = true;
    else if (one === delimiter) {
      row.push(cell);
      cell = "";
    } else if (one === "\n") end();
    else cell += one;
  }
  if (cell !== "" || row.length > 0) end();
  return { rows, more };
}
