import { Download, Loader, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { formatBytes } from "../paths";
import { IconButton } from "./bits";
import { useLeaving } from "./leaving";
import { LAYER, useDismissible } from "./overlay";
import { SHEET_EASE, SHEET_MS } from "./sheetMotion";

/** Where a zoom was asked from: the point on the picture, as fractions, and where on screen it must stay. */
interface ZoomAt {
  fx: number;
  fy: number;
  x: number;
  y: number;
}

/** A mouse press on the picture, and the scroll it started from. */
interface Press {
  x: number;
  y: number;
  left: number;
  top: number;
  moved: boolean;
}

/** How far a press may wander and still be a click. */
const DRAG_SLOP = 4;

/** Whether the fitted picture is drawn smaller than its own pixels, which is all actual size can add. */
function shrunk(img: HTMLImageElement): boolean {
  return img.naturalWidth > img.clientWidth + 1 || img.naturalHeight > img.clientHeight + 1;
}

function still(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The thumbnail's picture as drawn, fitted inside its box, or null when it is not on screen to grow from. */
function originBox(origin: HTMLElement | null): DOMRect | null {
  const img = origin?.querySelector("img") ?? null;
  const box = (img ?? origin)?.getBoundingClientRect();
  if (box === undefined || box.width === 0 || box.height === 0) return null;
  const onScreen = box.bottom > 0 && box.right > 0 && box.top < window.innerHeight && box.left < window.innerWidth;
  if (!onScreen) return null;
  // A tile letterboxes the picture (`object-contain`); growing from the whole box would stretch it on the way.
  if (img === null || img.naturalWidth === 0 || img.naturalHeight === 0) return box;
  const scale = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
  const width = img.naturalWidth * scale;
  const height = img.naturalHeight * scale;
  return new DOMRect(box.left + (box.width - width) / 2, box.top + (box.height - height) / 2, width, height);
}

/** The transform that draws a picture laid out at `at` where `drawn` is, for an element with a top-left origin. */
function placed(at: DOMRect, drawn: DOMRect): string {
  return `translate(${drawn.left - at.left}px, ${drawn.top - at.top}px) scale(${drawn.width / at.width}, ${drawn.height / at.height})`;
}

const MOTION: KeyframeAnimationOptions = { duration: SHEET_MS, easing: SHEET_EASE };

/**
 * One image over the whole app on a dark ground, its name and Download above it; Escape, ✕ or a press beside the picture
 * closes it. It grows out of the thumbnail it was opened from and shrinks back into it (Q3.752).
 */
export function ImageViewer({
  open,
  onClose,
  url,
  name,
  bytes,
  onSave,
  origin,
  keyed,
}: {
  open: boolean;
  onClose: () => void;
  url: string;
  name: string;
  bytes: number;
  onSave: () => Promise<void>;
  /** The thumbnail: hidden while its picture is out here, and focused again after a keyboard open. */
  origin: RefObject<HTMLElement | null>;
  /** Opened from the keyboard (a click with `detail` 0). After a pointer open the thumbnail is not focused again: a closing
   *  Escape would ring it, and with macOS's keyboard navigation on a click focuses a button too. */
  keyed: boolean;
}): ReactNode {
  const { shown, leaving, onAnimationEnd } = useLeaving(open, SHEET_MS);
  // A sheet, so `#root` is inert under it and `j`/`k` stand down.
  useDismissible("sheet", onClose, shown);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const area = useRef<HTMLDivElement | null>(null);
  const picture = useRef<HTMLImageElement | null>(null);
  const [saving, setSaving] = useState(false);
  // Actual size only where the fitted picture is smaller than its pixels; never scaled past them.
  const [zoomable, setZoomable] = useState(false);
  const [zoom, setZoom] = useState<ZoomAt | null>(null);
  const press = useRef<Press | null>(null);
  // Set by a press that moved; the click that ends it then neither zooms nor closes.
  const dragged = useRef(false);
  // The arrival waits for a picture with a size: a fresh element may not have decoded the cached bytes yet.
  const arriving = useRef(false);
  // Where the picture was drawn before a zoom, to move from rather than jump.
  const before = useRef<DOMRect | null>(null);
  // Read as the viewer opens; `keyed` is false again by the time it has left.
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

  // Before the first paint, or the picture shows in place for a frame and then jumps to the thumbnail.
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

  // Declared after useDismissible: its cleanup takes `inert` off first, or the opener cannot take focus back.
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
    // A zoomed picture would cross the clipped box on its way; it fades with the ground instead.
    const to = zoom === null ? originBox(origin.current) : null;
    const leave = img.animate(
      to === null ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: "none" }, { transform: placed(img.getBoundingClientRect(), to) }],
      { ...MOTION, fill: "forwards" },
    );
    // Opened again on the way out: back where it belongs.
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

  // The point zoomed on stays under the pointer, and the picture moves there from where it was drawn.
  useLayoutEffect(() => {
    const scroller = area.current;
    const img = picture.current;
    const was = before.current;
    before.current = null;
    if (scroller === null || img === null) return;
    // Measured untransformed: `was` is where the eye is, a move still under way included.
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
      {/* The ground and the bar fade; the picture travels instead, so it never fades out of the thumbnail's place. */}
      <div
        aria-hidden={true}
        onAnimationEnd={onAnimationEnd}
        className={`${leaving ? "animate-scrim-out" : "animate-scrim"} absolute inset-0 bg-viewer`}
      />
      <div className={`${leaving ? "animate-scrim-out" : "animate-scrim"} pt-safe relative flex shrink-0 items-center gap-1 pr-2 pl-4`}>
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-xs">{name}</p>
          <p className="text-2xs text-on-viewer/70">{formatBytes(bytes)}</p>
        </div>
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
      {/* `m-auto` rather than centring the box: a zoomed picture larger than it then scrolls from its own edge instead of past it. */}
      <div
        ref={area}
        className={`pb-safe relative flex min-h-0 flex-1 px-4 pt-2 ${zoom === null ? "overflow-hidden" : "overflow-auto overscroll-contain"}`}
      >
        {/* Not draggable: a press and a move pans a zoomed picture and never carries the file out. The magnifier is
            the fifth named exception to Q3.627, on the owner's word (Q3.752). */}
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
            // A finger pans the box natively; only a mouse is dragged by hand.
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
      </div>
    </div>,
    document.body,
  );
}
