import { ArrowDown, ArrowUp } from "lucide-react";
import { Fragment, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { useAlike } from "./ColumnsAlike.js";
import { useColumnNeeds } from "./columnNeeds.js";
import { Icon } from "./Icon.js";
import { COARSE_ACTIONS_PX, droppedColumns, fitColumns, hasContent, PHONE_AT, phoneColumns, visibleColumns, withGroups, type HideBelow } from "./tableModel.js";

export interface Column<Row> {
  id: string;
  name: string;
  width?: string;
  sign?: boolean;
  hideBelow?: HideBelow;
  sort?: { by: "ascending" | "descending" | null; press: () => void };
  cell: (row: Row, dropped: readonly string[]) => ReactNode;
}

export interface TableGroup {
  key: string;
  name: string;
  count: number;
}

const OPEN_GROUND = "group-has-[[aria-expanded=true]]/row:bg-chosen";
const GROUND = `group-hover/row:bg-hover group-focus-within/row:bg-hover ${OPEN_GROUND}`;

const groundOf = (pressable: boolean, current: boolean): string => (current ? `bg-chosen ${OPEN_GROUND}` : pressable ? GROUND : OPEN_GROUND);
const OPEN_LINE = "has-[[aria-expanded=true]]:bg-chosen";
const lineGround = (pressable: boolean, current: boolean): string => (current ? `bg-chosen ${OPEN_LINE}` : pressable ? `hover:bg-hover focus-within:bg-hover ${OPEN_LINE}` : OPEN_LINE);

export const ROW_GIVES = "group-hover/row:[mask-image:linear-gradient(to_left,transparent_1.375rem,#000_2rem)] group-focus-within/row:[mask-image:linear-gradient(to_left,transparent_1.375rem,#000_2rem)] [td:has(>button[aria-expanded=true])>&]:[mask-image:linear-gradient(to_left,transparent_1.375rem,#000_2rem)]";
const GIVE = `block ${ROW_GIVES}`;
const HIDE = "block group-hover/row:opacity-0 group-focus-within/row:opacity-0 [td:has(>button[aria-expanded=true])>&]:opacity-0";
const NARROW_REM = 5;
const PICK_ENDS = "[&_[data-look=value]]:-mr-4 [&_[data-look=value]]:max-w-[calc(100%+1.5rem)]";
const LINE_IN = "border-b-transparent bg-[linear-gradient(var(--color-edge),var(--color-edge))] bg-no-repeat bg-origin-border bg-[length:calc(100%-8px)_1px]";
const CARD_CELLS = "[&_tbody_tr:last-child>td]:border-b-0 [&_tbody_tr:last-child>td]:bg-none [&_tbody_td:first-child]:rounded-l-md [&_tbody_td:last-child]:rounded-r-md";

function throughLink(event: ReactMouseEvent<HTMLElement>): void {
  const target = event.target;
  if (!(target instanceof Element) || target.closest("a, button, input, [role=menu], [role=dialog], [role=listbox]") !== null) return;
  if (window.getSelection()?.toString() !== "") return;
  const link = event.currentTarget.querySelector<HTMLElement>("[data-open]");
  if (link === null) return;
  const { ctrlKey, metaKey, shiftKey, altKey, button } = event;
  link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey, metaKey, shiftKey, altKey, button }));
}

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
  href?: (row: Row) => string | null;
  groups?: readonly TableGroup[];
  groupOf?: (row: Row) => string;
  menu?: (row: Row) => ReactNode | null;
  onRowMenu?: (row: Row, event: ReactMouseEvent) => void;
  headless?: boolean;
  lead?: (row: Row) => ReactNode;
  current?: (row: Row) => boolean;
  empty?: ReactNode;
  bare?: boolean | "inset";
}): ReactNode {
  const box = useRef<HTMLDivElement | null>(null);
  const [held, setHeld] = useState<number | null>(null);
  const [outset, setOutset] = useState<number | null>(null);
  const [root, setRoot] = useState(16);
  useLayoutEffect(() => {
    const node = box.current;
    if (node === null) return;
    const read = (): void => {
      const size = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setHeld(Math.floor(node.getBoundingClientRect().width));
      setRoot(size);
    };
    read();
    const watcher = new ResizeObserver(read);
    watcher.observe(node);
    return () => watcher.disconnect();
  }, [rows.length === 0 && empty !== undefined]);
  const table = useRef<HTMLTableElement | null>(null);
  useLayoutEffect(() => {
    if (table.current === null) return;
    const style = getComputedStyle(table.current);
    const next = -(parseFloat(style.marginLeft) + parseFloat(style.marginRight));
    if (next !== outset) setOutset(next);
  });
  const room = held === null ? null : held + (outset ?? root);
  const shown = room === null ? [] : visibleColumns(columns, room, menu !== undefined);
  const needs = useAlike(useColumnNeeds(table, shown.map((column) => column.id)));
  const card = bare === false;
  const first = columns[0];
  if (first === undefined) return null;
  if (rows.length === 0 && empty !== undefined) return <div aria-label={label}>{empty}</div>;
  const frame = bare === "inset" ? "px-4" : "";
  if (room === null) return <div ref={box} className={frame} />;
  const phone = room < PHONE_AT;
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
      <ul aria-label={label} data-list={entries[0]?.kind === "group" ? undefined : ""} className="-mx-2">
        {entries.map((entry) => {
          if (entry.kind === "group") {
            const body = groupHead(entry.key);
            return body === null ? null : (
              <li key={`g:${entry.key}`} className="px-2 pt-4 pb-1">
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
                card ? "rounded-md [&>button]:right-2" : ""
              } after:right-2 after:left-2 ${menu === undefined ? "px-2" : "pr-12 pl-2"} ${lineGround(pressableRow(row), current?.(row) === true)}`}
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

  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const tail = menu !== undefined && coarse ? 1 : 0;
  const span = shown.length + tail;
  const edge = (at: number): string => (bare === "inset" ? "" : `${at === 0 ? `${LINE_IN} bg-[position:right_bottom]` : ""} ${at === span - 1 && at > 0 ? `${LINE_IN} bg-[position:left_bottom]` : ""}`);
  const menuAt = menu === undefined || coarse ? -1 : shown.length > 1 && shown.at(-1)?.sign === true ? shown.length - 2 : shown.length - 1;
  const { widths, gap } = fitColumns(
    shown.map((column) => ({ need: needs[column.id] ?? 0, heading: needs[`~${column.id}`] ?? 0 })),
    room - root - (tail * COARSE_ACTIONS_PX * root) / 16,
    root,
  );
  const last = shown.length - 1;
  const wide = (at: number): number => (widths[at] ?? 0) + (at === last ? root : gap);
  const width = (at: number): { width: string } => ({ width: `${Math.floor(wide(at) * 100) / 100}px` });
  const padded = (at: number): string => (at === last ? "" : "pr-(--pad)");
  const TAIL = "w-14";
  const within = (at: number, body: ReactNode): ReactNode =>
    at !== menuAt ? (
      body
    ) : (
      <span className={wide(at) < NARROW_REM * root ? HIDE : GIVE}>
        <span className="block truncate">{body}</span>
      </span>
    );
  return (
    <div ref={box} className={frame}>
    <table aria-label={label} ref={table} style={{ "--pad": `${gap - root / 2}px` } as CSSProperties} className={`-mx-2 w-[calc(100%+1rem)] table-fixed border-separate border-spacing-0 ${PICK_ENDS} ${card ? CARD_CELLS : ""}`}>
      {headless && (
        <colgroup>
          {shown.map((column, at) => (
            <col key={column.id} style={width(at)} />
          ))}
          {tail === 1 && <col className={TAIL} />}
        </colgroup>
      )}
      <thead data-heads="" className={headless ? "sr-only" : undefined}>
        <tr>
          {shown.map((column, at) => (
            <th
              key={column.id}
              scope="col"
              style={width(at)}
              aria-sort={column.sort?.by ?? undefined}
              className={`h-9 border-b border-edge px-2 text-left text-2xs font-medium text-muted ${padded(at)} ${edge(at)}`}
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
            <th scope="col" className={`h-9 border-b border-edge ${TAIL} ${bare === "inset" ? "" : `${LINE_IN} bg-[position:left_bottom]`}`}>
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
                <th scope="colgroup" colSpan={span} className="px-2 pt-4 pb-1 text-left font-normal">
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
                  className={`h-11 border-b border-edge px-2 py-3 text-left text-sm tabular-nums ${ground} ${at === menuAt ? "" : "truncate"} ${at === 0 ? "" : "text-muted"} ${at === menuAt ? "relative [&>button]:-right-0.5 [&>button]:bg-inherit" : ""} ${padded(at)} ${edge(at)}`}
                >
                  {within(at, at === 0 && lead !== undefined ? (
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="shrink-0">{lead(row)}</span>
                      <span className="min-w-0 flex-1 truncate">{firstCell(row)}</span>
                    </span>
                  ) : at === 0 ? (
                    firstCell(row)
                  ) : (
                    column.cell(row, gone)
                  ))}
                  {at === menuAt && (menu?.(row) ?? null)}
                </td>
              ))}
              {tail === 1 && (
                <td className={`relative h-11 border-b border-edge p-0 ${ground} ${bare === "inset" ? "" : `${LINE_IN} bg-[position:left_bottom]`} ${card ? "[&>button]:right-2" : ""}`}>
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
