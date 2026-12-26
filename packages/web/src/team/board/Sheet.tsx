import { Maximize2, Minimize2, X } from "lucide-react";
import { useLayoutEffect, useRef, type DragEvent, type ClipboardEvent, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { IconButton, SHEET_FOOT, SHEET_HEAD } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { LAYER } from "../../ui/overlay";
import { useDialog } from "../dialog";

export interface SheetText {
  value: string;
  onChange: (next: string) => void;
  label: string;
  placeholder: string;
  autoFocus?: boolean;
}

/** A dialog written on like a sheet of paper: head, one line for who, a title and words with no border, a row of chips, a foot. */
export function Sheet({
  title,
  tabs,
  wide,
  onWide,
  onClose,
  who,
  name,
  nameRef,
  invalid = false,
  text,
  under,
  chips,
  notes,
  foot,
  over = false,
  handlers,
  onSubmit,
}: {
  title: string;
  tabs?: ReactNode;
  wide?: boolean;
  onWide?: () => void;
  onClose: () => void;
  who?: ReactNode;
  name?: SheetText & { maxLength?: number };
  nameRef?: Ref<HTMLInputElement>;
  invalid?: boolean;
  text: SheetText;
  under?: ReactNode;
  chips?: ReactNode;
  notes?: ReactNode;
  foot: ReactNode;
  over?: boolean;
  handlers?: { onDragOver?: (event: DragEvent) => void; onDragLeave?: (event: DragEvent) => void; onDrop?: (event: DragEvent) => void; onPaste?: (event: ClipboardEvent) => void };
  onSubmit: () => void;
}): ReactNode {
  const panel = useRef<HTMLDivElement | null>(null);
  const dialogKeys = useDialog(onClose, panel);
  const words = useRef<HTMLTextAreaElement | null>(null);
  // The box is as tall as its text; the stylesheet stops it at half the window, where it scrolls.
  useLayoutEffect(() => {
    const box = words.current;
    if (box === null) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  }, [text.value, wide]);
  const keys = (event: KeyboardEvent): void => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      onSubmit();
    }
  };

  return createPortal(
    <div
      className={`fixed inset-0 ${LAYER.overlay} flex items-end justify-center bg-scrim sm:items-start sm:p-4 sm:pt-[8dvh]`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={dialogKeys}
    >
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`animate-sheet pb-safe flex outline-none max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-edge bg-surface shadow-2xl sm:max-h-[84dvh] sm:animate-rise sm:rounded-2xl sm:pb-0 ${
          wide ? "sm:h-[84dvh] sm:max-w-4xl" : "sm:max-w-xl"
        }`}
      >
        <div className={SHEET_HEAD}>
          <h2 className="min-w-0 truncate text-base font-semibold">{title}</h2>
          {tabs}
          <span className="flex-1" />
          {onWide !== undefined && (
            <span className="hidden sm:block">
              <IconButton icon={wide ? Minimize2 : Maximize2} label={wide ? "Smaller" : "Larger"} size="nav" onClick={onWide} />
            </span>
          )}
          <IconButton icon={X} label="Close" size="nav" onClick={onClose} />
        </div>
        <form
          {...handlers}
          className={`flex min-h-0 flex-1 flex-col ${over ? "bg-raised" : ""}`}
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
          onKeyDown={keys}
        >
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 sm:px-5">
            {who !== undefined && <div className="flex items-center gap-3 text-sm">{who}</div>}
            {name !== undefined && (
              <input
                ref={nameRef}
                autoFocus={name.autoFocus ?? true}
                value={name.value}
                maxLength={name.maxLength}
                aria-label={name.label}
                aria-invalid={invalid || undefined}
                placeholder={name.placeholder}
                onChange={(event) => name.onChange(event.target.value)}
                className={`no-focus-ring w-full min-w-0 bg-transparent text-lg font-semibold outline-none placeholder:text-faint ${invalid ? "placeholder:text-danger" : ""}`}
              />
            )}
            <textarea
              {...VERBATIM_FIELD}
              ref={words}
              autoFocus={text.autoFocus}
              value={text.value}
              aria-label={text.label}
              placeholder={text.placeholder}
              onChange={(event) => text.onChange(event.target.value)}
              className={`no-focus-ring w-full resize-none overflow-y-auto bg-transparent text-sm outline-none placeholder:text-faint ${
                wide ? "min-h-[36dvh] sm:max-h-[60dvh]" : "min-h-20 max-h-[50dvh]"
              }`}
            />
            {under}
            {chips !== undefined && <div className="flex flex-wrap items-center gap-1.5">{chips}</div>}
          </div>
          {notes !== undefined && <div className="flex shrink-0 flex-col gap-1.5 px-4 pb-2 text-xs text-muted sm:px-5">{notes}</div>}
          <div className={SHEET_FOOT}>{foot}</div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
