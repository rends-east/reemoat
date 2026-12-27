import type { ReactNode } from "react";
import { Stack } from "./Stack.js";
import { Text } from "./Text.js";

/** One sentence, and where the person may, the one act that fills it. */
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }): ReactNode {
  return (
    <div className="py-6">
      <Stack gap="xs" align="start">
        <Text tone="muted" as="p">{children}</Text>
        {action}
      </Stack>
    </div>
  );
}
