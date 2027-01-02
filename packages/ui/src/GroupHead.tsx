import type { ReactNode } from "react";

export function GroupGround({ on }: { on: boolean }): ReactNode {
  return <span aria-hidden="true" className={`pointer-events-none absolute inset-0 -z-10 bg-raised transition-opacity duration-150 ${on ? "" : "opacity-0"}`} />;
}

export function GroupLabel({ mark, name, count, dim = false }: { mark?: ReactNode; name: string; count: number; dim?: boolean }): ReactNode {
  return (
    <span className={`flex min-w-0 items-center gap-2 text-xs transition-opacity duration-150 ${dim ? "opacity-50" : ""}`}>
      {mark}
      <span className="truncate font-semibold">{name}</span>
      <span className={`font-normal tabular-nums ${dim ? "" : "text-muted"}`}>{count}</span>
    </span>
  );
}
