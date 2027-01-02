import { clockText } from "@reemoat/ui";
import type { ReactNode } from "react";
import { Chart, ONE_FILL, type Column, type Series } from "./Chart";
import {
  costHint, costShort, costWords, countWords, coverageWords, estimatedLine, money, NO_PRICE, NOT_REPORTED, partlyPriced, timeWords, TOKEN_KINDS, tokenWords, totalTokens,
  type Bucket, type Numbers,
} from "./model";

export interface Tile {
  name: string;
  value: string;
  note?: string;
  hint?: string;
}

export function Tiles({ tiles }: { tiles: Tile[] }): ReactNode {
  return (
    <dl data-ground="" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {tiles.map((one) => (
        <div key={one.name} title={one.hint} className="min-w-0 rounded-lg bg-plate p-3">
          <dt className="text-2xs text-muted">{one.name}</dt>
          <dd className="text-lg font-semibold wrap-anywhere">{one.value}</dd>
          {one.note !== undefined && <dd className="text-2xs text-faint">{one.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function CostCell({ of }: { of: Pick<Numbers, "costUsd" | "priced" | "runs" | "estimatedUsd"> }): ReactNode {
  return (
    <span title={costHint(of)} className="whitespace-nowrap">
      {costShort(of)}
    </span>
  );
}

export function numberTiles(of: Numbers): Tile[] {
  const line = estimatedLine(of) ?? (partlyPriced(of) ? `${of.priced} of ${of.runs} runs` : of.costUsd === null ? undefined : "as the agent reports it");
  const hint = costHint(of);
  return [
    { name: "Cost", value: costShort(of), ...(line !== undefined && { note: line }), ...(hint !== undefined && { hint }) },
    { name: "Tokens", value: tokenWords(of.tokens), ...(of.tokens !== null && of.reported < of.runs && { note: `from ${of.reported} of ${of.runs} runs` }) },
    { name: "Run time", value: timeWords(of.seconds) },
    { name: "Runs", value: String(of.runs), note: `${of.failed} failed, ${of.cancelled} stopped` },
  ];
}

export type Measure = "cost" | "tokens" | "time" | "runs";

export const MEASURE_NAME: Record<Measure, string> = { cost: "Cost", tokens: "Tokens", time: "Run time", runs: "Runs" };

const TOKEN_SERIES: Series[] = TOKEN_KINDS.map((one, at) => ({ name: one.name, fill: ["fill-series-1", "fill-series-2", "fill-series-3", "fill-series-4"][at]!, swatch: ["bg-series-1", "bg-series-2", "bg-series-3", "bg-series-4"][at]! }));

function columnOf(bucket: Bucket, measure: Measure): Column {
  const of = bucket.numbers;
  const base = { key: bucket.key, label: bucket.label };
  const zero = measure === "tokens" ? [0, 0, 0, 0] : [0];
  if (of === null || (of.runs === 0 && of.reported === 0 && of.priced === 0 && measure !== "runs")) return { ...base, title: `${bucket.title}: no runs started`, values: zero };
  if (measure === "runs") return { ...base, title: `${bucket.title}: ${of.runs} ${of.runs === 1 ? "run" : "runs"}`, values: [of.runs] };
  if (measure === "time") return { ...base, title: `${bucket.title}: ${timeWords(of.seconds)}`, values: [of.seconds] };
  if (measure === "cost") return { ...base, title: `${bucket.title}: ${of.costUsd === null ? NO_PRICE : costWords(of)}`, values: [of.costUsd] };
  if (of.tokens === null) return { ...base, title: `${bucket.title}: tokens not reported`, values: [null, null, null, null] };
  const tokens = of.tokens;
  const split = TOKEN_KINDS.map((one) => `${one.name.toLowerCase()} ${countWords(tokens[one.key])}`).join(", ");
  return { ...base, title: `${bucket.title}: ${countWords(totalTokens(tokens))} tokens (${split}), ${coverageWords(of.reported, of.runs)}`, values: TOKEN_KINDS.map((one) => tokens[one.key]) };
}

function cells(of: Numbers, measure: Measure): ReactNode[] {
  if (measure === "runs") return [String(of.runs)];
  if (measure === "time") return [timeWords(of.seconds)];
  if (measure === "cost") return [<CostCell of={of} />];
  return TOKEN_KINDS.map((one) => (of.tokens === null ? NOT_REPORTED : countWords(of.tokens[one.key])));
}

const axis: Record<Measure, (value: number) => string> = {
  cost: (value) => (value < 0.01 ? `$${value.toPrecision(1)}` : money(value).replace(/\.00$/, "")),
  tokens: (value) => countWords(Math.round(value)),
  time: (value) => (value < 60 ? `${Math.round(value)}s` : value < 3600 ? `${Math.round(value / 60)}m` : `${Math.round(value / 360) / 10}h`),
  runs: (value) => String(Math.round(value * 10) / 10),
};

export function MeasureChart({ name, measure, buckets }: { name: string; measure: Measure; buckets: Bucket[] }): ReactNode {
  return (
    <Chart
      name={name}
      series={measure === "tokens" ? TOKEN_SERIES : [{ name: MEASURE_NAME[measure], ...ONE_FILL }]}
      columns={buckets.map((one) => columnOf(one, measure))}
      format={axis[measure]}
      table={{
        head: ["When", ...(measure === "tokens" ? TOKEN_KINDS.map((one) => one.name) : [MEASURE_NAME[measure]])],
        rows: buckets.flatMap((one) => (one.numbers === null ? [] : [[one.title, ...cells(one.numbers, measure)]])),
      }}
    />
  );
}

export function HoursChart({ hours }: { hours: number[] }): ReactNode {
  const hour = (at: number): string => clockText(at, 0);
  return (
    <Chart
      name="Runs by hour of the day"
      series={[{ name: "Runs", ...ONE_FILL }]}
      columns={hours.map((runs, at) => ({ key: String(at), label: hour(at), title: `${hour(at)}: ${runs} ${runs === 1 ? "run" : "runs"} ended`, values: [runs] }))}
      format={axis.runs}
      table={{ head: ["Hour", "Runs ended"], rows: hours.flatMap((runs, at) => (runs === 0 ? [] : [[hour(at), String(runs)]])) }}
    />
  );
}
