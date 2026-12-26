import type { ReactNode } from "react";

// No screen draws the source notice: the §13 offer is in LICENSE, README and the OCI label (Q3.440); consent sits in `Register`'s form (Q3.598, Q3.599).

/** The box every pre-auth screen and `SignIn` sit in; `min-h-full` because these render outside the shell. */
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

/** A full load: the page at the root is another bundle, and Back must never return to a spent link. */
export function openReemoat(): void {
  window.location.replace("/");
}

/** The one way off a gate screen. */
export function ToHome(): ReactNode {
  return (
    <button type="button" onClick={openReemoat} className="tap text-xs text-muted hover:text-fg">
      {HOME_LABEL}
    </button>
  );
}
