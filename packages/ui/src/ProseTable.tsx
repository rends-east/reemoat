import type { CSSProperties, ReactNode } from "react";

/** The table of a written text: the head and the hairlines of `Table`, for cells that arrive as markup rather than as data. */
export function ProseTable({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-left text-xs">{children}</table>
    </div>
  );
}

export function ProseTh({ children, style }: { children: ReactNode; style?: CSSProperties }): ReactNode {
  return <th style={style} className="h-9 border-b border-edge px-2 text-2xs font-medium text-muted">{children}</th>;
}

export function ProseTd({ children, style }: { children: ReactNode; style?: CSSProperties }): ReactNode {
  return <td style={style} className="h-11 border-b border-edge px-2 py-2 align-top">{children}</td>;
}
