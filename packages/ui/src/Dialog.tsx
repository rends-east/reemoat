import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ControlLine } from "./controlSize.js";
import { HeadSlot } from "./HeadActs.js";
import { IconButton } from "./IconButton.js";
import { CloseGlyph } from "./glyphs.js";
import { LAYER } from "./layers.js";
import { useDialog } from "./useDialog.js";
import { useWindow, Within } from "./windows.js";

const WIDTH = { sm: "sm:max-w-[25rem]", md: "sm:max-w-[35rem]", lg: "sm:max-w-[45rem]" } as const;

const WRITTEN = "textarea, [contenteditable='true'], input:not([type]):not([role]), input[type='text']:not([role]), input[type='email'], input[type='url'], input[type='password'], input[type='number']";

const Closing = createContext<{ onClose: () => void; title: string } | null>(null);

export function Dialog({
  title,
  onClose,
  width = "md",
  tall = false,
  onSubmit,
  children,
}: {
  title: string;
  onClose: () => void;
  width?: keyof typeof WIDTH;
  tall?: boolean;
  onSubmit?: () => void;
  children: ReactNode;
}): ReactNode {
  const panel = useRef<HTMLDivElement | null>(null);
  const keys = useDialog(onClose, panel);
  const typed = useRef(false);
  const chain = useWindow();
  return createPortal(
    <Within value={chain}>
    <div
      className={`fixed inset-0 ${LAYER.overlay} flex items-end justify-center bg-scrim sm:items-center sm:p-4`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && !typed.current) onClose();
      }}
      onKeyDown={keys}
    >
      <div
        ref={panel}
        onInput={(event) => {
          if (event.target instanceof Element && event.target.matches(WRITTEN)) typed.current = true;
        }}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        className={`animate-sheet flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-sheet bg-surface [--dlg-ground:var(--color-surface)] shadow-xl contrast-more:border contrast-more:border-edge-strong outline-none sm:animate-rise sm:max-h-[min(92dvh,calc(100dvh-2rem))] sm:rounded-sheet sm:pb-0 ${WIDTH[width]} ${tall ? "h-[88dvh]" : ""}`}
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
    </div>
    </Within>,
    document.body,
  );
}

export function DialogHead({ actions, lead, closable = true, onClose, focused = false, locked = false }: { actions?: ReactNode; lead?: ReactNode; closable?: boolean; onClose?: () => void; focused?: boolean; locked?: boolean }): ReactNode {
  const held = useContext(Closing);
  return (
    <div data-dialog-head="" className="flex h-12 shrink-0 items-center gap-2 border-b border-edge px-4 sm:h-11">
      {lead}
      <h2 title={held?.title} className="min-w-0 flex-1 truncate text-base font-semibold">{held?.title}</h2>
      <HeadSlot at="page" />
      {actions}
      <HeadSlot at="page-end" />
      {closable && (
        <span className="-mr-2 flex">
          <IconButton icon={CloseGlyph} label="Close" shortcut="cancel" size="sm" autoFocus={focused} disabled={locked} onClick={onClose ?? held?.onClose} />
        </span>
      )}
    </div>
  );
}

export function DialogBody({ children }: { children: ReactNode }): ReactNode {
  return <div data-dialog-body="" data-gap="s" className="relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-bar-4 [&>[data-titled]:not(:first-child)]:mt-4">{children}</div>;
}

const WORDS = "[&>[data-words]:not([data-danger])]:text-muted! [&>[data-words]:not([data-danger])]:font-medium! [&>[data-words]:not([data-danger])]:no-underline! [&>[data-words]:not([data-danger])]:h-5! [&>[data-words]:not([data-danger])]:min-h-0! [&>[data-words]:not([data-danger])]:text-sm! [&>:nth-last-child(1_of_[data-words]:not([data-danger]))]:-mr-3 [&>[data-words]:not([data-danger])]:[@media(pointer:coarse)]:after:-top-3 [&>[data-words]:not([data-danger])]:[@media(pointer:coarse)]:after:-bottom-3";
const DANGER = "[&>[data-danger]]:order-first [&>[data-danger]]:h-9! [&>[data-danger]]:[@media(pointer:coarse)]:h-10! [&>[data-danger]]:w-full [&>[data-danger]]:max-w-none [&>[data-danger]]:text-sm! [&>[data-danger]]:font-semibold! [&>[data-danger]]:bg-danger-solid! [&>[data-danger]]:text-on-finish! [@media(hover:hover)]:[&>[data-danger]:not(:disabled,:active):hover]:bg-danger-solid-hover! [&>[data-danger]:not(:disabled):active]:bg-danger-solid-press! [&>[data-danger]:disabled]:bg-fill! [&>[data-danger]:disabled]:text-faint!";
const MAIN = "[&>[data-main]]:order-first [&>[data-main]]:h-9! [&>[data-main]]:[@media(pointer:coarse)]:h-10! [&>[data-main]]:w-full [&>[data-main]]:max-w-none [&>[data-main]]:text-sm!";

export function DialogFoot({ children }: { children: ReactNode }): ReactNode {
  const own = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const box = own.current;
    const dev = (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV === true;
    if (dev && box !== null && box.querySelector("button, a") !== null && box.querySelector("[data-main], [data-words], [data-danger]") === null) console.error("DialogFoot holds controls that are neither a main act nor words");
  }, []);
  return (
    <div ref={own} data-dialog-foot="" className={`relative flex shrink-0 flex-wrap justify-end gap-y-4 px-4 pb-4 before:pointer-events-none before:absolute before:inset-x-0 before:-top-4 before:h-4 before:bg-[linear-gradient(to_top,var(--dlg-ground),transparent)] before:content-[''] ${MAIN} ${DANGER} ${WORDS}`}>
      <ControlLine size="md">{children}</ControlLine>
    </div>
  );
}
