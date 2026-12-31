import type { ReactNode } from "react";

export function GateCard({
  title,
  lead,
  children,
  footer,
}: {
  title: string;
  lead?: string;
  children: ReactNode;
  footer?: ReactNode;
}): ReactNode {
  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <h1 className="text-xl font-semibold">{title}</h1>
        {lead !== undefined && <p className="mt-1 text-sm text-muted">{lead}</p>}
        {children}
        {footer !== undefined && <div className="mt-5 border-t border-edge pt-4">{footer}</div>}
      </div>
    </div>
  );
}

export const HOME_PATH = "/";

export const HOME_LABEL = "Open Reemoat";

export function openReemoat(): void {
  window.location.replace("/");
}

export function ToHome(): ReactNode {
  return (
    <button type="button" onClick={openReemoat} className="tap text-xs text-muted hover:text-fg">
      {HOME_LABEL}
    </button>
  );
}
