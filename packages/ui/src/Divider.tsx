import type { ReactNode } from "react";

export function Divider({ vertical = false }: { vertical?: boolean }): ReactNode {
  return vertical ? <div role="separator" aria-orientation="vertical" className="w-px shrink-0 self-stretch bg-edge" /> : <div role="separator" className="h-px shrink-0 bg-edge" />;
}
