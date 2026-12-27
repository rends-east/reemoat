import type { ReactNode } from "react";

/** A value that leads elsewhere: in the ink of the text beside it, underlined on hover, with no box of its own. */
export function Link({ href, children }: { href: string; children: ReactNode }): ReactNode {
  return (
    <a href={href} className="tap inline-flex min-w-0 max-w-full items-center rounded-sm text-fg hover:underline [@media(pointer:coarse)]:min-h-11">
      <span className="truncate">{children}</span>
    </a>
  );
}
