export type HideBelow = "sm" | "md" | "lg";

export interface ColumnShape {
  id: string;
  hideBelow?: HideBelow;
}

export const HIDE_AT: Record<HideBelow, number> = { sm: 520, md: 640, lg: 880 };

export const PHONE_AT = 440;

export const MIN_FIRST_PX = 180;

const ACTIONS_PX = 40;

export const COARSE_ACTIONS_PX = 56;

export const GAP_REM = { least: 1.5, comfortable: 3, most: 8 };

export const WIDEST_REM = { first: 24, other: 16 };

export const NARROWEST_REM = { first: 10, other: 4 };

export interface ColumnNeed {
  need: number;
  heading?: number;
  main?: boolean;
}

const isMain = (one: ColumnNeed, at: number): boolean => one.main ?? at === 0;

const total = (list: readonly number[]): number => list.reduce((sum, one) => sum + one, 0);

const wantedWidths = (columns: readonly ColumnNeed[], rem: number): number[] => columns.map((one, at) => Math.min(one.need, (isMain(one, at) ? WIDEST_REM.first : WIDEST_REM.other) * rem));

const narrowest = (columns: readonly ColumnNeed[], rem: number): number[] => {
  const wanted = wantedWidths(columns, rem);
  return columns.map((one, at) => {
    const held = columns.length > 1 && at === columns.length - 1;
    const least = isMain(one, at) ? NARROWEST_REM.first * rem : Math.max(one.heading ?? 0, NARROWEST_REM.other * rem);
    return held ? (wanted[at] ?? 0) : Math.min(wanted[at] ?? 0, least);
  });
};

export const contentSpace = (columns: readonly ColumnNeed[], rem = 16): number => total(wantedWidths(columns, rem)) + GAP_REM.least * rem * Math.max(0, columns.length - 1);

export const leastSpace = (columns: readonly ColumnNeed[], rem = 16): number => total(narrowest(columns, rem)) + GAP_REM.least * rem * Math.max(0, columns.length - 1);

function levelled(widths: readonly number[], floors: readonly number[], space: number): number[] {
  const at = (level: number): number[] => widths.map((width, one) => Math.max(floors[one] ?? 0, Math.min(width, level)));
  let low = 0;
  let high = Math.max(0, ...widths);
  for (let turn = 0; turn < 40; turn += 1) {
    const middle = (low + high) / 2;
    if (total(at(middle)) > space) high = middle;
    else low = middle;
  }
  return at(low);
}

export function fitColumns(columns: readonly ColumnNeed[], space: number, rem = 16): { widths: number[]; gap: number } {
  const between = Math.max(0, columns.length - 1);
  const least = GAP_REM.least * rem;
  let widths = wantedWidths(columns, rem);
  if (total(widths) + least * between > space) {
    widths = levelled(widths, narrowest(columns, rem), space - least * between);
    const over = total(widths) + least * between;
    if (over > space) widths = widths.map((width) => (width * Math.max(0, space - least * between)) / total(widths));
  }
  let gap = least;
  const left = (): number => Math.max(0, space - total(widths) - gap * between);
  const widen = (most: number): void => {
    if (between > 0) gap = Math.min(most * rem, gap + left() / between);
  };
  widen(GAP_REM.comfortable);
  const lacking = columns.map((one, at) => ({ at, lack: one.need - (widths[at] ?? 0) })).filter((one) => one.lack > 0);
  for (const { at, lack } of lacking.sort((a, b) => a.lack - b.lack)) widths[at] = (widths[at] ?? 0) + Math.min(lack, left());
  widen(GAP_REM.most);
  if (widths.length > 0) widths[0] = (widths[0] ?? 0) + left();
  return { widths, gap };
}

export function widthPx(width: string | undefined): number {
  const hit = width === undefined ? null : /^(\d+(?:\.\d+)?)(rem|px)$/.exec(width);
  if (hit === null) return 96;
  return Number(hit[1]) * (hit[2] === "rem" ? 16 : 1);
}

export function visibleColumns<C extends ColumnShape & { width?: string | undefined }>(columns: readonly C[], width: number, actions: boolean): C[] {
  const shown = columns.filter((column) => column.hideBelow === undefined || width >= HIDE_AT[column.hideBelow]);
  const room = (): number => width - (actions ? ACTIONS_PX : 0) - shown.slice(1).reduce((sum, column) => sum + widthPx(column.width), 0);
  while (room() < MIN_FIRST_PX) {
    let drop = -1;
    shown.forEach((column, at) => {
      if (at === 0 || column.hideBelow === undefined) return;
      if (drop < 0 || HIDE_AT[column.hideBelow] >= HIDE_AT[shown[drop]?.hideBelow ?? "sm"]) drop = at;
    });
    if (drop < 0) break;
    shown.splice(drop, 1);
  }
  return shown;
}

export function droppedColumns<C extends ColumnShape>(columns: readonly C[], shown: readonly C[], phone: boolean): string[] {
  const kept = phone ? phoneColumns(columns) : shown;
  return columns.slice(1).filter((column) => !kept.includes(column)).map((column) => column.id);
}

export function phoneColumns<C extends ColumnShape>(columns: readonly C[]): C[] {
  return columns.slice(1).filter((column) => column.hideBelow === undefined);
}

export type Entry<Row> = { kind: "group"; key: string } | { kind: "row"; row: Row };

export function withGroups<Row>(rows: readonly Row[], groupOf: ((row: Row) => string) | undefined): Entry<Row>[] {
  const out: Entry<Row>[] = [];
  let last: string | null = null;
  for (const row of rows) {
    const key = groupOf === undefined ? null : groupOf(row);
    if (key !== null && key !== last) out.push({ kind: "group", key });
    last = key;
    out.push({ kind: "row", row });
  }
  return out;
}

export const hasContent = (node: unknown): boolean => node !== null && node !== undefined && node !== false && node !== "";
