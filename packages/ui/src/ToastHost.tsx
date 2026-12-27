import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertGlyph, CheckGlyph, CloseGlyph } from "./glyphs.js";
import { LAYER } from "./layers.js";
import { dismiss, hold, release, subscribe, snapshot, type Toast } from "./toast.js";

export function ToastHost(): ReactNode {
  const current = useSyncExternalStore(
    subscribe,
    snapshot,
  );

  // Portaled to body: layers.ts makes #root inert while a sheet is open, and an ancestor's backdrop-filter would break fixed.
  // The status region stays mounted and only its contents swap, since a region inserted with its content is often not announced.
  return createPortal(
    // The stack ignores pointers and each toast takes them, so the gaps never swallow a tap on the composer.
    <div
      className={`pointer-events-none fixed inset-x-0 bottom-0 ${LAYER.toast} flex flex-col items-center gap-4 px-4`}
      style={{ bottom: "var(--float-lift, 0px)", paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
      role="status"
      aria-live="polite"
    >
      {current.map((entry) => (
        <ToastCard key={entry.id} entry={entry} />
      ))}
    </div>,
    document.body,
  );
}

// A second line of acts ends where the close ends, so it takes back the close's column (20 and the 16 before it).
function ToastCard({ entry }: { entry: Toast }): ReactNode {
  const text = useRef<HTMLSpanElement | null>(null);
  const acts = useRef<HTMLSpanElement | null>(null);
  const [stacked, setStacked] = useState(false);
  useLayoutEffect(() => {
    if (text.current !== null && acts.current !== null) setStacked(acts.current.offsetTop > text.current.offsetTop + 4);
  }, []);
  return (
    <div
      onPointerEnter={() => hold(entry.id)}
      onPointerLeave={() => release(entry.id)}
      onFocus={() => hold(entry.id)}
      onBlur={() => release(entry.id)}
      // Errors are alerts: a polite announcement may be held past the dismissal timeout.
      role={entry.tone === "error" ? "alert" : undefined}
      className={`pointer-events-auto flex w-full max-w-md items-start gap-x-4 rounded-tile bg-act px-4 py-4 text-xs leading-5 text-on-act shadow-xl [:root[data-theme=dark]_&]:bg-raised [:root[data-theme=dark]_&]:text-fg ${entry.tone === "error" ? "font-medium" : ""}`}
    >
      <span className={`flex h-5 items-center ${entry.tone === "error" ? "text-label-red [:root[data-theme=dark]_&]:text-danger" : ""}`}>{entry.tone === "error" ? <AlertGlyph /> : <CheckGlyph />}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-x-6 gap-y-2">
        <span ref={text} className="max-w-full min-w-0 flex-[1_0_auto] wrap-anywhere">{entry.text}</span>
        {entry.acts !== undefined && (
          <span ref={acts} className={`flex shrink-0 items-center gap-x-6 ${stacked ? "translate-x-9" : ""}`}>
            {entry.acts.map((act) =>
              act.href !== undefined ? (
                <a key={act.label} href={act.href} onClick={() => dismiss(entry.id)} className="tap font-semibold">
                  {act.label}
                </a>
              ) : (
                <button
                  key={act.label}
                  type="button"
                  onClick={() => {
                    dismiss(entry.id);
                    act.onPress?.();
                  }}
                  className="tap font-semibold"
                >
                  {act.label}
                </button>
              ),
            )}
          </span>
        )}
      </div>
      <button
        onClick={() => dismiss(entry.id)}
        // A coarse-pointer-only pad gives a 44px target without layout; on a mouse it would grow the hover area ahead of the glyph.
        className="tap relative flex size-5 shrink-0 items-center justify-center rounded-sm opacity-70 [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:-inset-2.5 [@media(pointer:coarse)]:after:content-['']"
        aria-label="Dismiss"
      >
        <CloseGlyph size={13} />
      </button>
    </div>
  );
}
