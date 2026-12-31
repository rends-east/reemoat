import type { ReactNode } from "react";
import { Stack } from "./Stack.js";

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
