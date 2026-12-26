export type HideBelow = "sm" | "md" | "lg";

export interface ColumnShape {
  id: string;
  hideBelow?: HideBelow;
}

/** The width of the table itself, not the window's, at which a column that says `hideBelow` appears. */
export const HIDE_AT: Record<HideBelow, number> = { sm: 520, md: 640, lg: 880 };

/** Under this the rows are two lines each. */
export const PHONE_AT = 440;

export const MIN_FIRST_PX = 180;

const ACTIONS_PX = 40;

/** A column's width in pixels, with what a column that names none is taken to need. */
export function widthPx(width: string | undefined): number {
  const hit = width === undefined ? null : /^(\d+(?:\.\d+)?)(rem|px)$/.exec(width);
  if (hit === null) return 96;
  return Number(hit[1]) * (hit[2] === "rem" ? 16 : 1);
}

/**
 * The columns a table of this width draws: those hidden below a width it has reached, and then, while the first column would have
 * less than MIN_FIRST_PX, the droppable column with the highest threshold goes first (the rightmost of equals).
 */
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

/** The ids of the columns after the first that this table does not draw: on a phone, every one that says `hideBelow`. */
export function droppedColumns<C extends ColumnShape>(columns: readonly C[], shown: readonly C[], phone: boolean): string[] {
  const kept = phone ? phoneColumns(columns) : shown;
  return columns.slice(1).filter((column) => !kept.includes(column)).map((column) => column.id);
}

/** What a phone's second line is made of: every column but the first that is not hidden at some width. */
export function phoneColumns<C extends ColumnShape>(columns: readonly C[]): C[] {
  return columns.slice(1).filter((column) => column.hideBelow === undefined);
}

export type Entry<Row> = { kind: "group"; key: string } | { kind: "row"; row: Row };

/** The rows in the order given, with a group's head wherever the group changes. */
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

/** A cell with nothing to say is left out of a phone's line rather than leaving a dot beside nothing. */
export const hasContent = (node: unknown): boolean => node !== null && node !== undefined && node !== false && node !== "";
