import type { ReactNode } from "react";
import { Text } from "./Text.js";

const SIGN = /^[⌘⇧⌥⌫↵←→↑↓]$/;

export function Kbd({ children }: { children: ReactNode }): ReactNode {
  const size = typeof children === "string" && SIGN.test(children) ? "text-sm" : "text-2xs";
  return <kbd className={`inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-edge bg-raised px-1 font-sans leading-none text-muted ${size}`}>{children}</kbd>;
}

const shown = (index: number, only: number | undefined): string => (only !== undefined && index !== only ? "hidden sm:flex" : "flex");

export function KeyHeads({ names, own, only }: { names: readonly string[]; own: number; only?: number }): ReactNode {
  return (
    <div aria-hidden="true" data-head-row="" className={`sticky z-10 gap-6 bg-(--dlg-ground,var(--color-page)) py-1 sm:justify-end ${only === undefined ? "top-0 flex" : "-top-4 hidden sm:flex"}`}>
      {names.map((name, index) => (
        <span key={name} className="w-28 shrink-0">
          <Text role="small" tone={index === own ? "fg" : "muted"}>{name}</Text>
        </span>
      ))}
    </div>
  );
}

export function KeyCells({ cells, only }: { cells: readonly { label: string; keys: ReactNode }[]; only?: number }): ReactNode {
  return (
    <div className="flex gap-6 sm:justify-end">
      {cells.map(({ label, keys }, index) => (
        <div key={label} role="group" aria-label={label} className={`w-28 shrink-0 items-center ${shown(index, only)}`}>
          {keys}
        </div>
      ))}
    </div>
  );
}
