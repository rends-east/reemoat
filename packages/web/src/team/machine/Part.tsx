import { ChevronDown, ChevronRight } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ApiError, errorText, meansRouteAbsent } from "../../http";
import { Button, Icon, SETTINGS_HEADING, SETTINGS_SECTION } from "../../ui/bits";

/** A part of the machine page: nothing in it is asked for until it is opened. */
export function Part({ title, children }: { title: string; children: ReactNode }): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <section aria-label={title} className={SETTINGS_SECTION}>
      <h2>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`tap flex min-h-9 w-full items-center gap-2 text-left ${SETTINGS_HEADING}`}>
          <span className="min-w-0 flex-1">{title}</span>
          <Icon as={open ? ChevronDown : ChevronRight} size={14} className="shrink-0 text-muted" />
        </button>
      </h2>
      {open && <div className="mt-2">{children}</div>}
    </section>
  );
}

const UPDATE = "Update Reemoat on that machine for this.";

/** A refusal in words; a daemon without the route says to update it. */
export const machineWords = (cause: unknown): string => (meansRouteAbsent(cause) ? UPDATE : errorText(cause));

/** The same for a read, whose failure the page's loader puts into words itself. */
export async function fromMachine<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (cause) {
    if (meansRouteAbsent(cause)) throw new ApiError(404, "route_absent", UPDATE);
    throw cause;
  }
}

export function Failed({ error, retry }: { error: string; retry?: () => void }): ReactNode {
  return (
    <p role="alert" className="text-sm wrap-anywhere text-danger">
      {error} {retry !== undefined && <Button size="sm" onClick={retry}>Retry</Button>}
    </p>
  );
}
