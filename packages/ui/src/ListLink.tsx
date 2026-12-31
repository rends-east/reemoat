import type { ReactNode } from "react";

export function ListLink({ href, children }: { href: string; children: ReactNode }): ReactNode {
  return (
    <a
      href={href}
      className="tap relative block first:rounded-t-sheet last:rounded-b-sheet hover:bg-raised after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-4 after:h-px after:bg-edge last:after:hidden"
    >
      <span className="flex min-h-14 flex-wrap items-center gap-x-2 px-4 py-4">{children}</span>
    </a>
  );
}
