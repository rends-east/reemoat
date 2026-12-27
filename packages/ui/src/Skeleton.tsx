import type { ReactNode } from "react";
import { Stack } from "./Stack.js";

/** Rows of grey where a list will be; each as high as a row of the list. */
export function Skeleton({ rows = 3 }: { rows?: number }): ReactNode {
  return (
    <div role="status" aria-label="Loading">
      <Stack gap="xs">
        {Array.from({ length: rows }, (_, at) => (
          <div key={at} className="h-11 animate-pulse rounded-md bg-raised" />
        ))}
      </Stack>
    </div>
  );
}
