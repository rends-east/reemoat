import { ArrowDown, ArrowUp } from "lucide-react";
import { Fragment, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { Icon } from "./Icon.js";
import { droppedColumns, hasContent, PHONE_AT, phoneColumns, visibleColumns, withGroups, type HideBelow } from "./tableModel.js";

export interface Column<Row> {
  id: string;
  name: string;
  width?: string;
  align?: "right";
  hideBelow?: HideBelow;
  /** A head that is pressed to sort by its column, and says how it stands. */
  sort?: { by: "ascending" | "descending" | null; press: () => void };
  /** The first column is also told which of the others are not drawn at this width, to say their words itself. */
  cell: (row: Row, dropped: readonly string[]) => ReactNode;
}

export interface TableGroup {
  key: string;
  name: string;
  count: number;
}

const OPEN_GROUND = "group-has-[[aria-expanded=true]]/row:bg-raised";
const GROUND = `group-hover/row:bg-raised group-focus-within/row:bg-raised ${OPEN_GROUND}`;

/** The ground a row wears: on hover and focus when it leads somewhere, always when it is the current one. */
const groundOf = (pressable: boolean, current: boolean): string => (current ? `bg-raised ${OPEN_GROUND}` : pressable ? GROUND : OPEN_GROUND);

// In a card the ground runs side to side and follows the corners; the hairline alone stays 8 in (CONTRACT-106).
const LINE_IN = "border-b-transparent bg-[linear-gradient(var(--color-edge),var(--color-edge))] bg-no-repeat bg-origin-border bg-[length:calc(100%-8px)_1px]";
const CARD_CELLS = "[&_tbody_tr:last-child>td]:bg-none [&_tbody_tr:last-child>td:first-child]:rounded-bl-sheet [&_tbody_tr:last-child>td:last-child]:rounded-br-sheet";
const CARD_TOP = "[&_tbody_tr:first-child>td:first-child]:rounded-tl-sheet [&_tbody_tr:first-child>td:last-child]:rounded-tr-sheet";

/** A press on the row that is not on something pressable is a press on its link, with the modifier keys it came with. */
function throughLink(event: ReactMouseEvent<HTMLElement>): void {
  const target = event.target;
  if (!(target instanceof Element) || target.closest("a, button, input, [role=menu], [role=dialog], [role=listbox]") !== null) return;
  if (window.getSelection()?.toString() !== "") return;
  const link = event.currentTarget.querySelector<HTMLElement>("[data-open]");
  if (link === null) return;
  const { ctrlKey, metaKey, shiftKey, altKey, button } = event;
  link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey, metaKey, shiftKey, altKey, button }));
}

/** A real table, 44px rows with a hairline, the whole row pressable through the link in its first cell; two lines on a phone. */
export function Table<Row>({
  label,
  columns,
  rows,
  rowKey,
  onOpen,
  href,
  groups,
  groupOf,
  menu,
  onRowMenu,
  current,
  lead,
  headless = false,
  empty,
  bare = false,
}: {
  label: string;
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  onOpen?: (row: Row) => void;
  /** Null draws the first cell as plain text and leaves the row not pressable. */
  href?: (row: Row) => string | null;
  groups?: readonly TableGroup[];
  /** Which group a row is in; a group's head stands wherever this changes along `rows`. */
  groupOf?: (row: Row) => string;
  /** The "…" of a row, or null for a row with none; asked for every row as it is drawn, so it must be cheap. */
  menu?: (row: Row) => ReactNode | null;
  /** A right click on a row, or a long press where the platform says it that way. */
  onRowMenu?: (row: Row, event: ReactMouseEvent) => void;
  /** The head is there for a screen reader only; the columns are laid out as with one. */
  headless?: boolean;
  /** The face or glyph of a row: left of the first cell, and on a phone left of both lines. */
  lead?: (row: Row) => ReactNode;
  /** The row that is open elsewhere on the page: `aria-current` and the raised ground. */
  current?: (row: Row) => boolean;
  empty?: ReactNode;
  /** In a properties column, a card or a task's activity the table lies flat; elsewhere it is a card of its own. */
  bare?: boolean | "inset";
}): ReactNode {
  const box = useRef<HTMLDivElement | null>(null);
  const [room, setRoom] = useState<number | null>(null);
  // The table's own width, which a side panel takes from the window's: its columns are dropped by this one.
  useLayoutEffect(() => {
    const node = box.current;
    if (node === null) return;
    const read = (): void => setRoom(Math.round(node.getBoundingClientRect().width) + 16);
    read();
    const watcher = new ResizeObserver(read);
    watcher.observe(node);
    return () => watcher.disconnect();
  }, [rows.length === 0 && empty !== undefined]);
  const card = bare === false;
  const first = columns[0];
  if (first === undefined) return null;
  if (rows.length === 0 && empty !== undefined) return <div aria-label={label}>{empty}</div>;
  const frame = bare === "inset" ? "px-4" : bare ? "" : "overflow-clip rounded-sheet bg-surface contrast-more:border contrast-more:border-edge-strong [overflow-clip-margin:4px] [&_tr:last-child>td]:border-b-0 [&_li:last-child]:border-b-0";
  if (room === null) return <div ref={box} className={frame} />;
  const phone = room < PHONE_AT;
  const shown = visibleColumns(columns, room, menu !== undefined);
  const gone = droppedColumns(columns, shown, phone);

  const entries = withGroups(rows, groupOf);
  const head = (key: string): TableGroup | undefined => groups?.find((one) => one.key === key);
  const leads = (row: Row): string | null | undefined => (href === undefined ? (onOpen === undefined ? null : undefined) : href(row));
  const pressableRow = (row: Row): boolean => leads(row) !== null;

  const firstCell = (row: Row): ReactNode => {
    const body = first.cell(row, gone);
    if (!pressableRow(row)) return body;
    const open = (event: ReactMouseEvent<HTMLElement>): void => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      if (onOpen === undefined) return;
      event.preventDefault();
      onOpen(row);
    };
    const to = leads(row);
    return href !== undefined && typeof to === "string" ? (
      <a data-open href={to} onClick={open} className="block min-w-0 rounded-sm text-fg">
        <span className="block truncate">{body}</span>
      </a>
    ) : (
      <button type="button" data-open onClick={open} className="block w-full min-w-0 rounded-sm text-left text-fg">
        <span className="block truncate">{body}</span>
      </button>
    );
  };

  const groupHead = (key: string): ReactNode => {
    const one = head(key);
    return one === undefined ? null : (
      <>
        <span className="text-2xs font-medium text-muted">{one.name}</span>
        <span className="ml-2 text-2xs text-muted tabular-nums">{one.count}</span>
      </>
    );
  };

  if (phone) {
    const rest = phoneColumns(columns);
    return (
      <div ref={box} className={frame}>
      <ul aria-label={label} className={bare === true || bare === "inset" ? "-mx-2" : ""}>
        {entries.map((entry) => {
          if (entry.kind === "group") {
            const body = groupHead(entry.key);
            return body === null ? null : (
              <li key={`g:${entry.key}`} className={`pt-4 pb-1 ${card ? "px-4" : "px-2"}`}>
                {body}
              </li>
            );
          }
          const row = entry.row;
          const cells = rest.map((column) => [column.id, column.cell(row, gone)] as const).filter(([, node]) => hasContent(node));
          return (
            <li
              key={rowKey(row)}
              onClick={pressableRow(row) ? throughLink : undefined}
              aria-current={current?.(row) === true ? "true" : undefined}
              className={`group/row relative flex min-h-11 items-center gap-2 py-3 leading-5 after:absolute after:bottom-0 after:h-px after:bg-edge last:after:hidden ${
                card ? "px-4 after:right-2 after:left-4 first:rounded-t-sheet last:rounded-b-sheet [&>button]:right-3" : "px-2 after:right-0 after:left-2"
              } ${menu === undefined ? "" : card ? "pr-16" : "pr-12"} ${groundOf(pressableRow(row), current?.(row) === true)}`}
              onContextMenu={onRowMenu === undefined ? undefined : (event) => onRowMenu(row, event)}
            >
              {lead !== undefined && <span className="shrink-0">{lead(row)}</span>}
              <span className="flex min-w-0 flex-1 flex-col justify-center">
                <span className="min-w-0 text-sm">{firstCell(row)}</span>
                {cells.length > 0 && (
                  <span className="flex min-w-0 flex-wrap text-xs text-muted">
                    {cells.map(([id, node], at) => (
                      <Fragment key={id}>
                        {at > 0 && <span aria-hidden className="px-1">·</span>}
                        <span className="min-w-0 truncate">{node}</span>
                      </Fragment>
                    ))}
                  </span>
                )}
              </span>
              {menu?.(row) ?? null}
            </li>
          );
        })}
      </ul>
      </div>
    );
  }

  const tail = menu === undefined ? 0 : 1;
  const span = shown.length + tail;
  // The card's own 8 at the sides goes into the end cells: the first text at 16, and the last column 8 wider for it.
  const edge = (at: number): string => (!card ? "" : `${at === 0 ? `pl-4 ${LINE_IN} bg-[position:right_bottom]` : ""} ${at === span - 1 ? `pr-4` : ""} ${at === span - 1 && at > 0 ? `${LINE_IN} bg-[position:left_bottom]` : ""}`);
  const width = (column: Column<Row>, at: number): { width: string } | undefined =>
    column.width === undefined ? undefined : { width: card && at > 0 && at === span - 1 ? `calc(${column.width} + 8px)` : column.width };
  const TAIL = card ? "w-12 [@media(pointer:coarse)]:w-16" : "w-10 [@media(pointer:coarse)]:w-14";
  return (
    <div ref={box} className={frame}>
    <table aria-label={label} className={`table-fixed border-separate border-spacing-0 ${bare === true || bare === "inset" ? "-mx-2 w-[calc(100%+1rem)]" : "w-full"} ${card ? `${CARD_CELLS} ${headless ? CARD_TOP : ""}` : ""}`}>
      {headless && (
        <colgroup>
          {shown.map((column, at) => (
            <col key={column.id} style={width(column, at)} />
          ))}
          {tail === 1 && <col className={TAIL} />}
        </colgroup>
      )}
      <thead className={headless ? "sr-only" : undefined}>
        <tr>
          {shown.map((column, at) => (
            <th
              key={column.id}
              scope="col"
              style={width(column, at)}
              aria-sort={column.sort?.by ?? undefined}
              className={`h-9 border-b border-edge px-2 text-2xs font-medium text-muted ${card ? (at === 0 ? "pl-4" : at === span - 1 ? "pr-4" : "") : ""} ${column.align === "right" ? "text-right" : "text-left"}`}
            >
              {column.sort === undefined ? (
                column.name
              ) : (
                <button type="button" onClick={column.sort.press} className={`tap press inline-flex min-h-8 items-center gap-1 rounded-md hover:text-fg [@media(pointer:coarse)]:min-h-11 ${column.sort.by === null ? "" : "text-fg"}`}>
                  {column.name}
                  {column.sort.by !== null && <Icon as={column.sort.by === "ascending" ? ArrowUp : ArrowDown} size={14} />}
                </button>
              )}
            </th>
          ))}
          {tail === 1 && (
            <th scope="col" className={`h-9 border-b border-edge ${TAIL}`}>
              <span className="sr-only">Actions</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {entries.map((entry) => {
          if (entry.kind === "group") {
            const body = groupHead(entry.key);
            return body === null ? null : (
              <tr key={`g:${entry.key}`}>
                <th scope="colgroup" colSpan={span} className={`pt-4 pb-1 text-left font-normal ${card ? "px-4" : "px-2"}`}>
                  {body}
                </th>
              </tr>
            );
          }
          const row = entry.row;
          const ground = groundOf(pressableRow(row), current?.(row) === true);
          return (
            <tr key={rowKey(row)} onClick={pressableRow(row) ? throughLink : undefined} onContextMenu={onRowMenu === undefined ? undefined : (event) => onRowMenu(row, event)} aria-current={current?.(row) === true ? "true" : undefined} className="group/row">
              {shown.map((column, at) => (
                <td
                  key={column.id}
                  className={`h-11 border-b border-edge px-2 py-3 text-sm ${ground} ${
                    column.align === "right" ? "text-right tabular-nums" : "text-left"
                  } ${at === 0 ? "truncate" : "truncate text-muted"} ${edge(at)}`}
                >
                  {at === 0 && lead !== undefined ? (
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="shrink-0">{lead(row)}</span>
                      <span className="min-w-0 flex-1 truncate">{firstCell(row)}</span>
                    </span>
                  ) : at === 0 ? (
                    firstCell(row)
                  ) : (
                    column.cell(row, gone)
                  )}
                </td>
              ))}
              {menu !== undefined && (
                <td className={`relative h-11 border-b border-edge p-0 ${ground} ${card ? `${LINE_IN} bg-[position:left_bottom] [&>button]:right-3` : ""}`}>
                  {menu?.(row) ?? null}
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
    </div>
  );
}
