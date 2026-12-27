import type { ReactNode } from "react";
import { Stack } from "./Stack.js";

/** A boxed group: 16 inside, 24 when `large`, what it holds 16 apart. Under `Page` it stands 32 from the block before it and after it, which is twice what is inside. */
export function Card({ large = false, children }: { large?: boolean; children: ReactNode }): ReactNode {
  return (
    <div data-card className={`min-w-0 rounded-sheet bg-surface [--field:var(--color-fill)] contrast-more:border contrast-more:border-edge-strong ${large ? "p-6" : "p-4"}`}>
      <Stack gap="s">{children}</Stack>
    </div>
  );
}
