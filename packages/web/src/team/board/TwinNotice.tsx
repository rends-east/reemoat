import type { ReactNode } from "react";
import { Button } from "../../ui/bits";
import { href } from "../route";
import type { Twin } from "../texts";

/** An open task of the same title stands: it is shown, and another is made only if asked. */
export function TwinNotice({ twin, onAnyway, onOpen }: Twin & { onAnyway: () => void; onOpen?: () => void }): ReactNode {
  return (
    <div role="alert" className="rounded-md border border-edge-strong px-3 py-2 text-sm">
      <p>
        There is an open task of this name
        {twin !== null && (
          <>
            :{" "}
            <a href={href.task(twin.id)} onClick={onOpen} className="underline underline-offset-2 wrap-anywhere">
              {twin.key} {twin.title}
            </a>
          </>
        )}
        .
      </p>
      <Button size="sm" className="mt-2" onClick={onAnyway}>
        Create anyway
      </Button>
    </div>
  );
}
