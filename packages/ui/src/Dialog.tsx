import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ControlLine } from "./controlSize.js";
import { IconButton } from "./IconButton.js";
import { CloseGlyph } from "./glyphs.js";
import { LAYER } from "./layers.js";
import { useDialog } from "./useDialog.js";

const WIDTH = { sm: "sm:max-w-[25rem]", md: "sm:max-w-[35rem]", lg: "sm:max-w-[45rem]" } as const;

const Closing = createContext<{ onClose: () => void; title: string } | null>(null);

/** Something that is written and sent: a sheet from the foot on a phone, a box of 400, 560 or 720 over a grey ground elsewhere. */
export function Dialog({
  title,
  onClose,
  width = "md",
  tall = false,
  still = false,
  onSubmit,
  children,
}: {
  title: string;
  onClose: () => void;
  width?: keyof typeof WIDTH;
  /** Fills most of the window's height, for a body that is itself a page. */
  tall?: boolean;
  /** Stands by its top edge, so that what it holds growing moves nothing above. */
  still?: boolean;
  /** A dialog with a form: Enter in a field sends it, and the foot's main act is the form's submit. */
  onSubmit?: () => void;
  children: ReactNode;
}): ReactNode {
  const panel = useRef<HTMLDivElement | null>(null);
  const keys = useDialog(onClose, panel);
  return createPortal(
    <div
      className={`fixed inset-0 ${LAYER.overlay} flex items-end justify-center bg-scrim sm:p-4 ${still ? "sm:items-start sm:pt-16" : "sm:items-center"}`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={keys}
    >
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        className={`animate-sheet flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-sheet bg-surface [--dlg-ground:var(--color-surface)] has-[[data-fcard]]:bg-page has-[[data-fcard]]:[--dlg-ground:var(--color-page)] [--field:var(--color-fill)] shadow-xl contrast-more:border contrast-more:border-edge-strong outline-none sm:animate-rise sm:rounded-sheet sm:pb-0 ${WIDTH[width]} ${tall ? "h-[88dvh]" : ""} ${still ? "sm:max-h-full" : ""}`}
      >
        <Closing value={{ onClose, title }}>
          {onSubmit === undefined ? (
            children
          ) : (
            <form
              className="flex min-h-0 flex-1 flex-col"
              onSubmit={(event) => {
                event.preventDefault();
                onSubmit();
              }}
            >
              {children}
            </form>
          )}
        </Closing>
      </div>
    </div>,
    document.body,
  );
}

/** The title on the left, what acts beside it, and the close. */
export function DialogHead({ actions, lead, closable = true }: { actions?: ReactNode; /** A face or mark before the title. */ lead?: ReactNode; /** False where only a button of the body closes it: what is shown once. */ closable?: boolean }): ReactNode {
  const held = useContext(Closing);
  return (
    <div className="flex h-14 shrink-0 items-center gap-2 border-b border-edge px-4 sm:px-6">
      {lead}
      <h2 title={held?.title} className="min-w-0 flex-1 truncate text-base font-semibold">{held?.title}</h2>
      {actions}
      {closable && <IconButton icon={CloseGlyph} label="Close" onClick={held?.onClose} />}
    </div>
  );
}

/** Scrolls where the window is short; what it holds stands 16 apart. */
export function DialogBody({ children }: { children: ReactNode }): ReactNode {
  return <div className="relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-bar-4 pb-8 sm:p-bar-6 sm:pb-8">{children}</div>;
}

const WORDS = "[&>[data-words]:not([data-danger])]:text-muted! [&>[data-words]:not([data-danger])]:font-medium! [&>[data-words]:not([data-danger])]:no-underline! [&>[data-words]:not([data-danger])]:h-5! [&>[data-words]:not([data-danger])]:min-h-0! [&>[data-words]:not([data-danger])]:text-sm! [&>:nth-last-child(1_of_[data-words]:not([data-danger]))]:-mr-3 [&>[data-words]:not([data-danger])]:[@media(pointer:coarse)]:after:-top-3 [&>[data-words]:not([data-danger])]:[@media(pointer:coarse)]:after:-bottom-3";
const DANGER = "[&>[data-danger]]:order-first [&>[data-danger]]:h-11! [&>[data-danger]]:w-full [&>[data-danger]]:max-w-none [&>[data-danger]]:text-base! [&>[data-danger]]:font-semibold! [&>[data-danger]]:bg-danger! [&>[data-danger]]:text-on-act! [&>[data-danger]:disabled]:bg-fill! [&>[data-danger]:disabled]:text-faint!";
const MAIN = "[&>[data-main]]:order-first [&>[data-main]]:h-11! [&>[data-main]]:w-full [&>[data-main]]:max-w-none [&>[data-main]]:text-base!";

/** The main act across the whole column, 44 high, at every width, and under it the words that act (Delete, Cancel) in one line at the right; it fades over a body that scrolls. */
export function DialogFoot({ children }: { children: ReactNode }): ReactNode {
  const own = useRef<HTMLDivElement | null>(null);
  // Development only: a foot whose buttons carry neither attribute would draw as bare controls.
  useEffect(() => {
    const box = own.current;
    const dev = (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV === true;
    if (dev && box !== null && box.querySelector("button, a") !== null && box.querySelector("[data-main], [data-words], [data-danger]") === null) console.error("DialogFoot holds controls that are neither a main act nor words");
  }, []);
  return (
    <div ref={own} className={`relative flex shrink-0 flex-wrap justify-end gap-y-4 px-4 pb-4 before:pointer-events-none before:absolute before:inset-x-0 before:-top-4 before:h-4 before:bg-[linear-gradient(to_top,var(--dlg-ground),transparent)] before:content-[''] sm:px-6 sm:pb-6 ${MAIN} ${DANGER} ${WORDS}`}>
      <ControlLine size="md">{children}</ControlLine>
    </div>
  );
}
