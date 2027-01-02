import { ChevronLeft, ChevronRight, Download, Loader, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { formatBytes } from "../paths";
import { IconButton } from "./bits";
import { useLeaving } from "./leaving";
import { useWindow } from "@reemoat/ui";
import { LAYER, useDismissible } from "./overlay";
import { SHEET_EASE, SHEET_MS } from "./sheetMotion";

interface ZoomAt {
  fx: number;
  fy: number;
  x: number;
  y: number;
}

interface Press {
  x: number;
  y: number;
  left: number;
  top: number;
  moved: boolean;
}

const DRAG_SLOP = 4;

function shrunk(img: HTMLImageElement): boolean {
  return img.naturalWidth > img.clientWidth + 1 || img.naturalHeight > img.clientHeight + 1;
}

function still(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function originBox(origin: HTMLElement | null): DOMRect | null {
  const img = origin?.querySelector("img") ?? null;
  const box = (img ?? origin)?.getBoundingClientRect();
  if (box === undefined || box.width === 0 || box.height === 0) return null;
  const onScreen = box.bottom > 0 && box.right > 0 && box.top < window.innerHeight && box.left < window.innerWidth;
  if (!onScreen) return null;
  if (img === null || img.naturalWidth === 0 || img.naturalHeight === 0) return box;
  const scale = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
  const width = img.naturalWidth * scale;
  const height = img.naturalHeight * scale;
  return new DOMRect(box.left + (box.width - width) / 2, box.top + (box.height - height) / 2, width, height);
}

function placed(at: DOMRect, drawn: DOMRect): string {
  return `translate(${drawn.left - at.left}px, ${drawn.top - at.top}px) scale(${drawn.width / at.width}, ${drawn.height / at.height})`;
}

const VIEWER_STATE = "reemoatViewer";
let viewers = 0;

const pushed = (): boolean => (window.history.state as Record<string, unknown> | null)?.[VIEWER_STATE] === true;

function useBack(shown: boolean, onClose: () => void): void {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!shown) return undefined;
    viewers += 1;
    if (!pushed()) window.history.pushState({ ...(window.history.state as object | null), [VIEWER_STATE]: true }, "");
    const moved = (): void => {
      if (!pushed()) close.current();
    };
    window.addEventListener("popstate", moved);
    return () => {
      window.removeEventListener("popstate", moved);
      viewers -= 1;
      queueMicrotask(() => {
        if (viewers === 0 && pushed()) window.history.back();
      });
    };
  }, [shown]);
}

const MOTION: KeyframeAnimationOptions = { duration: SHEET_MS, easing: SHEET_EASE };

export function ImageViewer({
  open,
  onClose,
  url,
  name,
  bytes,
  onSave,
  origin,
  keyed,
  children,
  onStep,
  place,
}: {
  children?: ReactNode;
  onStep?: ((by: -1 | 1) => void) | undefined;
  place?: string | undefined;
  open: boolean;
  onClose: () => void;
  url?: string;
  name: string;
  bytes: number;
  onSave: () => Promise<void>;
  origin: RefObject<HTMLElement | null>;
  keyed: boolean;
}): ReactNode {
  const { shown, leaving, onAnimationEnd } = useLeaving(open, SHEET_MS);
  useDismissible("sheet", onClose, shown);
  useWindow(shown);
  useBack(shown && open, onClose);
  const step = useRef(onStep);
  step.current = onStep;
  const onArrow = (event: ReactKeyboardEvent): void => {
    const by = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (by === 0 || event.altKey || event.metaKey || event.ctrlKey || (event.target as Element).closest("video, audio, [role=tablist]") !== null) return;
    if (step.current === undefined) return;
    event.preventDefault();
    step.current(by);
  };
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const area = useRef<HTMLDivElement | null>(null);
  const picture = useRef<HTMLImageElement | null>(null);
  const [saving, setSaving] = useState(false);
  const [zoomable, setZoomable] = useState(false);
  const [zoom, setZoom] = useState<ZoomAt | null>(null);
  const press = useRef<Press | null>(null);
  const dragged = useRef(false);
  const arriving = useRef(false);
  const before = useRef<DOMRect | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  const arrive = (): void => {
    const img = picture.current;
    if (!arriving.current || img === null || !img.complete || img.naturalWidth === 0) return;
    arriving.current = false;
    if (still()) return;
    const from = originBox(origin.current);
    const at = img.getBoundingClientRect();
    img.animate(
      from === null ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: placed(at, from) }, { transform: "none" }],
      MOTION,
    );
  };

  useLayoutEffect(() => {
    const thumb = origin.current;
    if (!shown || thumb === null) return;
    opener.current = keyed ? thumb : null;
    thumb.style.visibility = "hidden";
    arriving.current = true;
    arrive();
    return () => {
      thumb.style.visibility = "";
    };
  }, [shown, origin]);

  useEffect(() => {
    setZoom(null);
    setZoomable(false);
  }, [url]);

  useEffect(() => {
    if (!shown) return;
    closeRef.current?.focus();
    return () => {
      setZoom(null);
      opener.current?.focus();
    };
  }, [shown]);

  useLayoutEffect(() => {
    const img = picture.current;
    if (!leaving || img === null || still()) return;
    for (const running of img.getAnimations()) running.cancel();
    const to = zoom === null ? originBox(origin.current) : null;
    const leave = img.animate(
      to === null ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: "none" }, { transform: placed(img.getBoundingClientRect(), to) }],
      { ...MOTION, fill: "forwards" },
    );
    return () => leave.cancel();
  }, [leaving, zoom, origin]);

  useEffect(() => {
    if (!shown || zoom !== null) return;
    const measure = (): void => {
      const img = picture.current;
      if (img !== null && img.complete) setZoomable(shrunk(img));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [shown, zoom, url]);

  useLayoutEffect(() => {
    const scroller = area.current;
    const img = picture.current;
    const was = before.current;
    before.current = null;
    if (scroller === null || img === null) return;
    if (was !== null) for (const running of img.getAnimations()) running.cancel();
    if (zoom !== null) {
      const box = img.getBoundingClientRect();
      scroller.scrollLeft += box.left + zoom.fx * box.width - zoom.x;
      scroller.scrollTop += box.top + zoom.fy * box.height - zoom.y;
    }
    if (was === null || still()) return;
    img.animate([{ transform: placed(img.getBoundingClientRect(), was) }, { transform: "none" }], MOTION);
  }, [zoom]);

  const zoomAt = (x: number, y: number): void => {
    const img = picture.current;
    if (img === null || (zoom === null && !zoomable)) return;
    before.current = img.getBoundingClientRect();
    if (zoom !== null) {
      setZoom(null);
      return;
    }
    const box = before.current;
    setZoom({ fx: (x - box.left) / box.width, fy: (y - box.top) / box.height, x, y });
  };

  if (!shown) return null;
  return createPortal(
    <div
      role="dialog"
      onKeyDown={onArrow}
      aria-modal={true}
      aria-label={name}
      onPointerDown={() => {
        dragged.current = false;
      }}
      onClick={(event) => {
        if (dragged.current) return;
        if (!(event.target as Element).closest("button, img")) onClose();
      }}
      className={`${leaving ? "pointer-events-none" : ""} fixed inset-0 flex flex-col text-on-viewer ${LAYER.overlay}`}
    >
      <div
        aria-hidden={true}
        onAnimationEnd={onAnimationEnd}
        className={`${leaving ? "animate-scrim-out" : "animate-scrim"} absolute inset-0 bg-viewer`}
      />
      <div className={`${leaving ? "animate-scrim-out" : "animate-scrim"} pt-safe relative flex shrink-0 items-center gap-1 pr-2 pl-4`}>
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-xs">{name}</p>
          <p className="text-2xs text-on-viewer/70">{[formatBytes(bytes), place].filter(Boolean).join(" · ")}</p>
        </div>
        {onStep !== undefined && (
          <>
            <IconButton icon={ChevronLeft} label="Previous file" tone="viewer" size="lg" onClick={() => onStep(-1)} />
            <IconButton icon={ChevronRight} label="Next file" tone="viewer" size="lg" onClick={() => onStep(1)} />
          </>
        )}
        <IconButton
          icon={saving ? Loader : Download}
          label={`Download ${name}`}
          tone="viewer"
          size="lg"
          disabled={saving}
          className={saving ? "[&_svg]:animate-spin" : ""}
          onClick={() => {
            setSaving(true);
            void onSave().finally(() => setSaving(false));
          }}
        />
        <IconButton ref={closeRef} icon={X} label="Close" tone="viewer" size="lg" onClick={onClose} />
      </div>
      <div
        ref={area}
        className={`pb-safe relative flex min-h-0 flex-1 overflow-auto px-bar-4 pt-2 ${zoom === null ? "" : "overscroll-contain"}`}
      >
        {children !== undefined ? (
          <div className="contents" onClick={(event) => event.stopPropagation()}>{children}</div>
        ) : (
          <img
            ref={picture}
            src={url}
            alt={name}
            draggable={false}
            onLoad={(event) => {
              setZoomable(shrunk(event.currentTarget));
              arrive();
            }}
            onPointerDown={(event) => {
              const scroller = area.current;
              if (event.pointerType !== "mouse" || event.button !== 0 || scroller === null) return;
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              press.current = { x: event.clientX, y: event.clientY, left: scroller.scrollLeft, top: scroller.scrollTop, moved: false };
            }}
            onPointerMove={(event) => {
              const held = press.current;
              const scroller = area.current;
              if (held === null || scroller === null) return;
              const dx = event.clientX - held.x;
              const dy = event.clientY - held.y;
              if (!held.moved && Math.hypot(dx, dy) < DRAG_SLOP) return;
              held.moved = true;
              if (zoom === null) return;
              scroller.scrollLeft = held.left - dx;
              scroller.scrollTop = held.top - dy;
            }}
            onPointerUp={() => {
              dragged.current = press.current?.moved ?? false;
              press.current = null;
            }}
            onPointerCancel={() => {
              press.current = null;
            }}
            onClick={(event) => {
              if (!dragged.current) zoomAt(event.clientX, event.clientY);
            }}
            className={`m-auto origin-top-left select-none ${zoom === null ? "max-h-full max-w-full object-contain" : "max-h-none max-w-none"} ${
              zoom !== null ? "cursor-zoom-out" : zoomable ? "cursor-zoom-in" : ""
            }`}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}
