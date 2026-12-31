import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { Button, Icon, Spinner } from "../bits";

export { Notice } from "@reemoat/ui";

export function Pending({ children }: { children: ReactNode }): ReactNode {
  return (
    <p role="status" className="flex items-center gap-2 py-3 text-sm text-muted">
      <Spinner />
      {children}
    </p>
  );
}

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
