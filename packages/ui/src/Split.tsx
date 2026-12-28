import type { ReactNode } from "react";

/**
 * The page at the left, scrolling on its own, and its properties: docked at the right as a 288px column, or under the page behind a line.
 * Both are drawn from one `side`, so the page never holds two copies.
 */
export function Split({ side, docked, children }: { side: ReactNode; docked: boolean; children: ReactNode }): ReactNode {
  return (
    <div className="flex min-h-0 flex-1 max-md:flex-col max-md:overflow-y-auto">
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto max-md:flex-none max-md:overflow-visible">
        {children}
        {!docked && (
          <div className="mx-auto w-full max-w-3xl px-bar-4 pb-8 sm:px-bar-8 sm:pb-12 xl:px-bar-10">
            <div className="border-t border-edge pt-4">{side}</div>
          </div>
        )}
      </div>
      {docked && <aside aria-label="Properties" className="w-72 shrink-0 overflow-y-auto border-l border-edge p-bar-4 max-md:w-full max-md:overflow-visible max-md:border-t max-md:border-l-0">{side}</aside>}
    </div>
  );
}
