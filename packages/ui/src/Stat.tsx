import type { ReactNode } from "react";
import { Stack } from "./Stack.js";
import { Text } from "./Text.js";

/** A number and what it counts. */
export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }): ReactNode {
  return (
    <div className="min-w-0 self-start">
    <Stack gap="2xs">
      <Text role="small" tone="muted"><span className="whitespace-nowrap">{label}</span></Text>
      <Text role="display"><span className="tabular-nums">{value}</span></Text>
      {note !== undefined && <Text role="caption" tone="faint">{note}</Text>}
    </Stack>
    </div>
  );
}
