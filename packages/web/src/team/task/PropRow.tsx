import type { ReactNode } from "react";

export function PropRow({ name, children, title }: { name: string; children: ReactNode; title?: string }): ReactNode {
  return (
    <div title={title} data-prop={name} className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-2">
      <span className="flex min-h-9 items-center text-xs text-muted [@media(pointer:coarse)]:min-h-11">{name}</span>
      <div className="min-w-0 text-sm">{children}</div>
    </div>
  );
}
