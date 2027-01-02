import type { ReactNode } from "react";

export function ListLink({ href, children }: { href: string; children: ReactNode }): ReactNode {
  return (
    <a
      href={href}
      className="tap relative -mx-2 block rounded-md hover:bg-hover after:pointer-events-none after:absolute after:inset-x-2 after:bottom-0 after:h-px after:bg-edge last:after:hidden"
    >
      <span className="flex min-h-14 flex-wrap items-center gap-x-2 px-2 py-4">{children}</span>
    </a>
  );
}
