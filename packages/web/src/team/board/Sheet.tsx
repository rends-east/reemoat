import { GrowArea, useWindow, Within, RotateBackGlyph } from "@reemoat/ui";
import { Maximize2, Minimize2, X } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent, type ClipboardEvent, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { IconButton, SHEET_FOOT, SHEET_HEAD } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { LAYER } from "../../ui/overlay";
import { useDialog } from "../dialog";
import { Written, type Pictures } from "../editor/Written";

export interface SheetText {
  value: string;
  onChange: (next: string) => void;
  label: string;
  placeholder: string;
  autoFocus?: boolean;
  rich?: { pictures: Pictures };
}

function SheetWords({ text, pictures, tall }: { text: SheetText; pictures: Pictures; tall: "four" | "many" }): ReactNode {
  const [editing, setEditing] = useState(false);
  return (
    <Written focusable value={text.value} label={text.label} placeholder={text.placeholder} editing={editing} tall={tall} pictures={pictures} onStart={() => setEditing(true)} onChange={text.onChange} onLeave={() => setEditing(false)} />
  );
}

export function Sheet({
  title,
  tabs,
  wide,
  slim = false,
  onWide,
  onClear,
  onClose,
  who,
  name,
  nameRef,
  nameLead,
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
  slim?: boolean;
  onWide?: () => void;
  onClear?: () => void;
  onClose: () => void;
  who?: ReactNode;
  name?: SheetText & { maxLength?: number };
  nameRef?: Ref<HTMLInputElement>;
  nameLead?: ReactNode;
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
  const opened = useRef(false);
  useEffect(() => {
    opened.current = true;
  }, []);
  const dialogKeys = useDialog(onClose, panel);
  const chain = useWindow();
  const keys = (event: KeyboardEvent): void => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      onSubmit();
    }
  };

  return createPortal(
    <Within value={chain}>
    <div
      className={`fixed inset-0 ${LAYER.overlay} flex items-end justify-center bg-scrim sm:items-center sm:p-4`}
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
        className={`animate-sheet flex outline-none max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-surface shadow-2xl sm:max-h-[min(84dvh,calc(100dvh-2rem))] max-sm:pb-[env(safe-area-inset-bottom)] sm:animate-rise sm:rounded-2xl ${
          wide ? "sm:h-[84dvh] sm:max-w-4xl" : `sm:min-h-[min(26.5rem,84dvh)] ${slim ? "sm:max-w-[45rem]" : "sm:max-w-[49rem]"}`
        }`}
      >
        <div className={SHEET_HEAD}>
          <h2 className={tabs === undefined ? "min-w-0 truncate text-base font-semibold" : "sr-only"}>{title}</h2>
          {tabs !== undefined && <div className="flex min-w-0 self-stretch">{tabs}</div>}
          <span className="flex-1" />
          {onClear !== undefined && <IconButton icon={RotateBackGlyph} label="Clear" size="nav" onClick={onClear} />}
          {onWide !== undefined && (
            <span className="hidden sm:block">
              <IconButton icon={wide ? Minimize2 : Maximize2} label={wide ? "Smaller" : "Larger"} size="nav" onClick={onWide} />
            </span>
          )}
          <span className="-mr-2 flex">
            <IconButton icon={X} label="Close" shortcut="cancel" size="nav" onClick={onClose} />
          </span>
        </div>
        <form
          {...handlers}
          className={`flex min-h-0 flex-1 flex-col ${over ? "bg-chosen" : ""}`}
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
          onKeyDown={keys}
        >
          <div className={`flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-bar-4 pt-4 ${who === undefined ? "pb-4" : "pb-3.5 [&:has(+[data-notes]:not(:empty))]:pb-2"}`}>
            {name !== undefined && (
              <div className="flex min-w-0 items-center gap-2">
                {nameLead}
              <input
                ref={nameRef}
                autoFocus={!opened.current && (name.autoFocus ?? true)}
                value={name.value}
                maxLength={name.maxLength}
                aria-label={name.label}
                aria-invalid={invalid || undefined}
                placeholder={name.placeholder}
                onChange={(event) => name.onChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  onSubmit();
                }}
                className={`no-focus-ring w-full min-w-0 bg-transparent text-lg font-semibold caret-focus outline-none placeholder:text-faint ${invalid ? "placeholder:text-danger" : ""}`}
              />
              </div>
            )}
            {text.rich !== undefined ? (
              <div key={text.label} className="flex grow flex-col [&>*]:grow">
                <SheetWords text={text} pictures={text.rich.pictures} tall={wide ? "many" : "four"} />
              </div>
            ) : (
              <div key={text.label} className="-ml-2 flex grow flex-col [&>*]:grow">
                <GrowArea
                  {...VERBATIM_FIELD}
                  autoFocus={!opened.current && text.autoFocus}
                  value={text.value}
                  aria-label={text.label}
                  placeholder={text.placeholder}
                  onChange={(event) => text.onChange(event.target.value)}
                  least={wide ? 14 : 4}
                  most="half"
                />
              </div>
            )}
            {under !== undefined && <div className="-mt-1 flex flex-col gap-2 empty:hidden">{under}</div>}
            {(chips !== undefined || who !== undefined) && (
              <div className="flex flex-col gap-2.5 [@media(pointer:coarse)]:gap-3">
                {chips !== undefined && <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 [@media(pointer:coarse)]:gap-y-3">{chips}</div>}
                {who !== undefined && <div className="flex h-4.5 min-w-0 items-center gap-2 text-sm leading-4.5 [@media(pointer:coarse)]:h-auto [&_button]:leading-4.5">{who}</div>}
              </div>
            )}
          </div>
          {notes !== undefined && <div data-notes="" className="flex shrink-0 flex-col gap-1.5 px-4 pb-2 text-xs text-muted empty:hidden">{notes}</div>}
          <div className={SHEET_FOOT}>{foot}</div>
        </form>
      </div>
    </div>
    </Within>,
    document.body,
  );
}
