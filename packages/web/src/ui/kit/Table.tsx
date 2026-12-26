import { Fragment, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { COARSE, useMedia } from "./Floating";
import type { MenuItem } from "./menuModel";
import { RowActions } from "./RowActions";
import { droppedColumns, hasContent, PHONE_AT, phoneColumns, visibleColumns, withGroups, type HideBelow } from "./tableModel";

export interface Column<Row> {
  id: string;
  name: string;
  width?: string;
  align?: "right";
  hideBelow?: HideBelow;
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

/** A press on the row that is not on something pressable is a press on its link, with the modifier keys it came with. */
function throughLink(event: ReactMouseEvent<HTMLElement>): void {
  const target = event.target;
  if (!(target instanceof Element) || target.closest("a, button, input, [role=menu], [role=dialog]") !== null) return;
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
  actions,
  current,
  lead,
  headless = false,
  rowName,
  empty,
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
  /** Asked for every row as it is drawn, to know whether it has a "…", so it must be cheap; asked again when the menu opens. An empty list draws none. */
  actions?: (row: Row) => MenuItem[];
  /** The head is there for a screen reader only; the columns are laid out as with one. */
  headless?: boolean;
  /** The face or glyph of a row: left of the first cell, and on a phone left of both lines. */
  lead?: (row: Row) => ReactNode;
  /** The row that is open elsewhere on the page: `aria-current` and the raised ground. */
  current?: (row: Row) => boolean;
  /** Names a row to a screen reader on its "…" button. */
  rowName?: (row: Row) => string;
  empty?: ReactNode;
}): ReactNode {
  const coarse = useMedia(COARSE);
  const box = useRef<HTMLDivElement | null>(null);
  const [room, setRoom] = useState<number | null>(null);
  // The table's own width, which a side panel takes from the window's: its columns are dropped by this one.
  useLayoutEffect(() => {
    const node = box.current;
    if (node === null) return;
    const read = (): void => setRoom(Math.round(node.getBoundingClientRect().width) + 24);
    read();
    const watcher = new ResizeObserver(read);
    watcher.observe(node);
    return () => watcher.disconnect();
  }, [rows.length === 0 && empty !== undefined]);
  const first = columns[0];
  if (first === undefined) return null;
  if (rows.length === 0 && empty !== undefined) return <div aria-label={label}>{empty}</div>;
  if (room === null) return <div ref={box} />;
  const phone = room < PHONE_AT;
  const shown = visibleColumns(columns, room, actions !== undefined);
  const gone = droppedColumns(columns, shown, phone);

  const entries = withGroups(rows, groupOf);
  const head = (key: string): TableGroup | undefined => groups?.find((one) => one.key === key);
  const leads = (row: Row): string | null | undefined => (href === undefined ? (onOpen === undefined ? null : undefined) : href(row));
  const hasActions = (row: Row): boolean => actions !== undefined && actions(row).length > 0;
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
      <a data-open href={to} onClick={open} className="block min-w-0 truncate rounded-sm text-fg">
        {body}
      </a>
    ) : (
      <button type="button" data-open onClick={open} className="block w-full min-w-0 truncate rounded-sm text-left text-fg">
        {body}
      </button>
    );
  };

  const groupHead = (key: string): ReactNode => {
    const one = head(key);
    return one === undefined ? null : (
      <>
        <span className="text-2xs font-semibold text-faint">{one.name}</span>
        <span className="ml-2 text-2xs text-faint tabular-nums">{one.count}</span>
      </>
    );
  };

  if (phone) {
    const rest = phoneColumns(columns);
    return (
      <div ref={box}>
      <ul aria-label={label} className="-mx-3">
        {entries.map((entry) => {
          if (entry.kind === "group") {
            const body = groupHead(entry.key);
            return body === null ? null : (
              <li key={`g:${entry.key}`} className="px-3 pt-4 pb-1">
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
              className={`group/row relative flex min-h-14 items-center gap-3 border-b border-edge px-3 py-1.5 ${
                actions === undefined ? "" : "pr-12"
              } ${groundOf(pressableRow(row), current?.(row) === true)}`}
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
              {hasActions(row) && <RowActions label={rowName === undefined ? "More actions" : `Actions for ${rowName(row)}`} items={() => actions?.(row) ?? []} />}
            </li>
          );
        })}
      </ul>
      </div>
    );
  }

  const tail = actions === undefined ? 0 : 1;
  const span = shown.length + tail;
  return (
    <div ref={box}>
    <table aria-label={label} className="-mx-3 w-[calc(100%+1.5rem)] table-fixed border-separate border-spacing-0">
      {headless && (
        <colgroup>
          {shown.map((column) => (
            <col key={column.id} style={column.width === undefined ? undefined : { width: column.width }} />
          ))}
          {tail === 1 && <col className={coarse ? "w-14" : "w-10"} />}
        </colgroup>
      )}
      <thead className={headless ? "sr-only" : undefined}>
        <tr>
          {shown.map((column) => (
            <th
              key={column.id}
              scope="col"
              style={column.width === undefined ? undefined : { width: column.width }}
              className={`h-9 border-b border-edge px-3 text-2xs font-semibold text-faint ${column.align === "right" ? "text-right" : "text-left"}`}
            >
              {column.name}
            </th>
          ))}
          {tail === 1 && (
            <th scope="col" className={`h-9 border-b border-edge ${coarse ? "w-14" : "w-10"}`}>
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
                <th scope="colgroup" colSpan={span} className="px-3 pt-4 pb-1 text-left font-normal">
                  {body}
                </th>
              </tr>
            );
          }
          const row = entry.row;
          const ground = groundOf(pressableRow(row), current?.(row) === true);
          return (
            <tr key={rowKey(row)} onClick={pressableRow(row) ? throughLink : undefined} aria-current={current?.(row) === true ? "true" : undefined} className="group/row">
              {shown.map((column, at) => (
                <td
                  key={column.id}
                  className={`h-11 border-b border-edge px-3 text-sm ${ground} ${
                    column.align === "right" ? "text-right tabular-nums" : "text-left"
                  } ${at === 0 ? "truncate" : "truncate text-muted"}`}
                >
                  {at === 0 && lead !== undefined ? (
                    <span className="flex min-w-0 items-center gap-3">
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
              {actions !== undefined && (
                <td className={`relative h-11 border-b border-edge p-0 ${ground}`}>
                  {hasActions(row) && <RowActions label={rowName === undefined ? "More actions" : `Actions for ${rowName(row)}`} items={() => actions?.(row) ?? []} />}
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
