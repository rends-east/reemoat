import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { Button, Icon, Spinner } from "../bits";

export { Notice } from "@reemoat/ui";

/** Waiting on something that will answer: one line, the state said in words, never a bare spinner. */
export function Pending({ children }: { children: ReactNode }): ReactNode {
  return (
    <p role="status" className="flex items-center gap-2 py-3 text-sm text-muted">
      <Spinner />
      {children}
    </p>
  );
}

/** Ask the machine again. One look for every "Check again", which had five. */
export function RecheckButton({
  onClick,
  busy = false,
  disabled = false,
}: {
  onClick: () => void;
  busy?: boolean;
  disabled?: boolean;
}): ReactNode {
  return (
    <Button size="sm" tone="ghost" onClick={onClick} disabled={busy || disabled}>
      {busy ? <Spinner /> : <Icon as={RefreshCw} size={13} />}
      Check again
    </Button>
  );
}
