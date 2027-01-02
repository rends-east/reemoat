import { ArrowLeft, ChevronRight, Ellipsis, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { StatusMark } from "../../parts";
import { Act, place, Spot, Tick } from "./pieces";
import { at, round, span, type Box, type Parts } from "./timeline";

export const CARD = { width: 236, height: 91 } as const;
export const COLUMN = { width: 252, inset: 8, head: 46 } as const;

export function BoardColumn({ x, y, height, status, name, count, add }: { x: number; y: number; height?: number; status: "todo" | "in_progress" | "in_review" | "done"; name: string; count: ReactNode; add?: string }): ReactNode {
  return (
    <Spot className="sc-column" box={{ x, y, ...(height !== undefined && { height }) }}>
      <div className="sc-column-head">
        <StatusMark status={status} />
        <span className="sc-column-name">{name}</span>
        <span className="sc-count">{count}</span>
        <span className="sc-column-space" />
        <Act large>
          <Ellipsis size={16} />
        </Act>
        <Act name={add}>
          <Plus size={16} />
        </Act>
      </div>
    </Spot>
  );
}

export function CardText({ id, title, who }: { id: string; title: string; who: ReactNode }): ReactNode {
  return (
    <>
      <span className="sc-key">{id}</span>
      <span className="sc-card-title">{title}</span>
      <span className="sc-who">{who}</span>
    </>
  );
}

export interface PageRow {
  label: string;
  value: ReactNode;
}

export function TaskPage({ name, box, id, title, rows, children }: { name: string; box: Box; id: string; title: string; rows: readonly PageRow[]; children?: ReactNode }): ReactNode {
  return (
    <div className="sc-page" data-n={name} style={place(box)}>
      <span className="sc-page-back">
        <ArrowLeft size={16} />
      </span>
      <span className="sc-page-id">{id}</span>
      <span className="sc-page-name">{title}</span>
      <span className="sc-page-add">Add a description…</span>
      {children}
      <div className="sc-page-side">
        <span className="sc-page-section">Properties</span>
        {rows.map((row) => (
          <div key={row.label} className="sc-page-row">
            <span className="sc-page-label">{row.label}</span>
            <span className="sc-page-value">{row.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export interface Kid {
  key: string;
  title: string;
  who: ReactNode;
}

const KID = 57;
export const kidsHeight = (count: number): number => count * KID + 4;

export function Edges({ x, y }: { x: number; y: number }): ReactNode {
  return (
    <>
      <div className="sc-edge sc-edge-two" data-n="edge.two" style={place({ x: x + 18, y: y - 9, width: CARD.width - 36, height: 19 })} />
      <div className="sc-edge" data-n="edge.one" style={place({ x: x + 10, y: y - 14, width: CARD.width - 20, height: 19 })} />
    </>
  );
}

export function Kids({ x, y, kids, ticked }: { x: number; y: number; kids: readonly Kid[]; ticked: number }): ReactNode {
  return (
    <div className="sc-kids" style={place({ x, y, width: CARD.width, height: kidsHeight(kids.length) })}>
      <div className="sc-kids-run" data-n="kids">
        {kids.map((kid, index) => ({ kid, index })).reverse().map(({ kid, index }) => (
          <div key={kid.key} className="sc-kid" data-n={`kid${index}`}>
            {index < kids.length - 1 && <i className="sc-kid-line" data-n={`kid${index}.line`} />}
            <i className="sc-kid-elbow" />
            <div className="sc-card sc-kid-card">
              <span className="sc-key">{kid.key}</span>
              <span className="sc-card-title">{kid.title}</span>
              <span className="sc-kid-face">{kid.who}</span>
              {index < ticked && <Tick name={`sub${index}`} x={166} y={26} />}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Fold({ total }: { total: number }): ReactNode {
  return (
    <span className="sc-fold" data-n="fold.press">
      <span className="sc-fold-mark" data-n="fold.mark">
        <ChevronRight size={16} />
      </span>
      <Count name="fold" values={Array.from({ length: total + 1 }, (_, done) => done)} wide words={(done) => `${done} of ${total}`} />
    </span>
  );
}

export function Count({ name, values, words = String, wide = false }: { name: string; values: readonly number[]; words?: (value: number) => string; wide?: boolean }): ReactNode {
  return (
    <span className={wide ? "sc-roll sc-roll-wide" : "sc-roll"}>
      {values.map((value) => (
        <span key={value} data-n={`${name}.n${value}`}>
          {words(value)}
        </span>
      ))}
    </span>
  );
}

export function countParts(name: string, time: number, values: readonly number[], first: number, changes: readonly (readonly [number, number])[]): Parts {
  let from = first;
  let now = first;
  let since = -1;
  for (const [when, value] of changes) {
    if (time < when) break;
    from = now;
    now = value;
    since = when;
  }
  const p = since < 0 ? 1 : span(time, since, since + 0.2);
  const parts: Parts = {};
  for (const value of values) {
    const out = value === from && from !== now ? 1 - span(p, 0, 0.5) : 0;
    const shown = value === now ? (from === now ? 1 : span(p, 0.5, 1)) : out;
    parts[`${name}.n${value}`] = { opacity: round(shown), move: at(0, value === now ? 6 * (1 - p) : -6 * p) };
  }
  return parts;
}
