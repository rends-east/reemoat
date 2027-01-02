import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { fitColumns, PHONE_AT, useColumnNeeds } from "@reemoat/ui";

export interface Series {
  name: string;
  fill: string;
  swatch: string;
}

export const ONE_FILL = { fill: "fill-series-1", swatch: "bg-series-1" };

export interface Column {
  key: string;
  label: string;
  title: string;
  values: (number | null)[];
}

const HEIGHT = 180;
const TOP = 8;
const BOTTOM = 20;
const LEFT = 52;

function ceiling(max: number): number {
  if (max <= 0) return 1;
  const step = 10 ** Math.floor(Math.log10(max));
  return ([1, 2, 4, 5, 10].find((one) => one * step >= max) ?? 10) * step;
}

export function Chart({ name, series, columns, format, table }: { name: string; series: Series[]; columns: Column[]; format: (value: number) => string; table: { head: string[]; rows: ReactNode[][] } }): ReactNode {
  const box = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(320);
  const [chosen, setChosen] = useState<number | null>(null);
  useEffect(() => {
    const node = box.current;
    if (node === null) return;
    const watch = new ResizeObserver(() => setWidth(Math.max(160, node.clientWidth)));
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  const known = columns.map((one) => one.values.reduce<number>((sum, value) => sum + (value ?? 0), 0));
  const top = ceiling(Math.max(0, ...known));
  const slot = (width - LEFT) / Math.max(1, columns.length);
  const bar = Math.max(1, Math.min(28, slot - 2));
  const plot = HEIGHT - TOP - BOTTOM;
  const y = (value: number): number => TOP + plot - (value / top) * plot;
  const every = Math.ceil(columns.length / Math.max(1, Math.floor((width - LEFT) / 64)));
  const at = chosen === null || chosen >= columns.length ? null : chosen;

  const onKey = (event: KeyboardEvent): void => {
    const last = columns.length - 1;
    const next = { ArrowLeft: (at ?? last + 1) - 1, ArrowRight: (at ?? -1) + 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setChosen(Math.max(0, Math.min(last, next)));
  };

  return (
    <figure className="m-0 min-w-0">
      {series.length > 1 && (
        <ul aria-label="Legend" className="mb-1 flex flex-wrap gap-x-3 gap-y-1 text-2xs text-muted">
          {series.map((one) => (
            <li key={one.name} className="flex items-center gap-1">
              <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-sm ${one.swatch}`} />
              {one.name}
            </li>
          ))}
        </ul>
      )}
      <div ref={box} tabIndex={0} role="group" aria-label={`${name}. Arrow keys read the bars.`} onKeyDown={onKey} onPointerLeave={() => setChosen(null)} className="rounded-md">
        <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} className="block max-w-full">
          {[0, 0.5, 1].map((part) => (
            <g key={part}>
              <line x1={LEFT} x2={width} y1={y(top * part)} y2={y(top * part)} className="stroke-edge" />
              <text x={LEFT - 6} y={y(top * part) + 4} textAnchor="end" className="fill-faint text-2xs tabular-nums">
                {part === 0 ? "0" : format(top * part)}
              </text>
            </g>
          ))}
          {columns.map((column, index) => {
            const x = LEFT + index * slot + (slot - bar) / 2;
            let base = 0;
            return (
              <g key={column.key} onPointerEnter={() => setChosen(index)} onClick={() => setChosen(index)}>
                <title>{column.title}</title>
                <rect x={LEFT + index * slot} y={TOP} width={slot} height={plot} className={at === index ? "fill-raised/60" : "fill-transparent"} />
                {column.values.map((value, part) => {
                  if (value === null || value <= 0) return null;
                  const from = y(base);
                  base += value;
                  const height = Math.max(1, from - y(base) - (series.length > 1 ? 1 : 0));
                  return <rect key={part} x={x} y={from - height} width={bar} height={height} rx={Math.min(2, bar / 2)} className={series[part]?.fill} />;
                })}
                {column.values.every((value) => value === null) && (
                  <text x={x + bar / 2} y={TOP + plot - 3} textAnchor="middle" className="fill-muted text-2xs">?</text>
                )}
                {index % every === 0 && (
                  <text x={Math.min(width - 20, Math.max(LEFT + 16, x + bar / 2))} y={HEIGHT - 5} textAnchor="middle" className="fill-faint text-2xs">
                    {column.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <p aria-live="polite" className="min-h-[1.5rem] text-2xs text-muted tabular-nums">
        {at === null ? (columns.some((one) => one.values.every((value) => value === null)) ? "? marks what is not known." : "") : columns[at]?.title}
      </p>
      <details className="text-2xs">
        <summary className="tap inline-flex min-h-9 items-center text-muted underline underline-offset-2">Show as table</summary>
        <NumberTable label={name} head={table.head} rows={table.rows} />
      </details>
    </figure>
  );
}

export function NumberTable({ label, head, rows }: { label: string; head: string[]; rows: ReactNode[][] }): ReactNode {
  const box = useRef<HTMLDivElement | null>(null);
  const table = useRef<HTMLTableElement | null>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const node = box.current;
    if (node === null) return;
    const read = (): void => setRoom(node.clientWidth);
    read();
    const watcher = new ResizeObserver(read);
    watcher.observe(node);
    return () => watcher.disconnect();
  }, []);
  const needs = useColumnNeeds(table, head, 0);
  const fit = fitColumns(head.map((one) => ({ need: needs[one] ?? 0, heading: needs[`~${one}`] ?? 0 })), room, parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
  const widths = room < PHONE_AT ? [] : fit.widths.map((width, at) => width + (at === head.length - 1 ? 0 : fit.gap));
  return (
    <div ref={box} className="max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label={`${label}, table`}>
      <table ref={table} {...(widths.length > 0 && { style: { "--pad": `${fit.gap}px` } as CSSProperties })} className={`w-full border-collapse text-2xs tabular-nums ${widths.length > 0 ? "table-fixed" : ""}`}>
        <colgroup>
          {head.map((one, at) => (
            <col key={one} {...(widths[at] !== undefined && { style: { width: `${Math.floor(widths[at] * 100) / 100}px` } })} />
          ))}
        </colgroup>
        <thead>
          <tr className="border-b border-edge text-muted">
            {head.map((one) => (
              <th key={one} scope="col" className="py-1.5 pr-(--pad) text-left align-bottom font-medium last:pr-0">
                {one}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="border-b border-edge/60 last:border-b-0">
              {row.map((cell, column) =>
                column === 0 ? (
                  <th key={column} scope="row" className="py-1.5 pr-(--pad) text-left font-normal wrap-anywhere">
                    {cell}
                  </th>
                ) : (
                  <td key={column} className="py-1.5 pr-(--pad) text-left align-top last:pr-0">
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
