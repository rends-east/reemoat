import { useEffect, useRef, type ReactNode } from "react";
import { frameOf } from "./seaFrame";
import { createSea, ROWS, stepSea, type Point, type Sea } from "./seaSim";

const COLS = 160;
const CELL = 2;
const TICK = 1000 / 12;
const LIFTED = 6;
const STILL = 24;

class Water {
  private sea: Sea = createSea(COLS);
  private hand: Point | null = null;
  private stirred = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private inSight = true;
  private readonly calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  private readonly stops: (() => void)[] = [];

  private constructor(private readonly canvas: HTMLCanvasElement) {}

  static on(canvas: HTMLCanvasElement): Water {
    const water = new Water(canvas);
    for (let i = 0; water.calm.matches && i < STILL; i += 1) water.sea = stepSea(water.sea, { at: null, moved: false }, Math.random);
    water.watch();
    return water;
  }

  private listen(target: EventTarget, type: string, heard: (event: Event) => void): void {
    target.addEventListener(type, heard, { passive: true });
    this.stops.push(() => target.removeEventListener(type, heard));
  }

  private reach(x: number, y: number): void {
    const box = this.canvas.getBoundingClientRect();
    if (box.width === 0) return;
    const cell = box.width / this.sea.cols;
    this.hand = { x: (x - box.left) / cell, y: (y - box.top) / cell };
    this.stirred = true;
  }

  private watch(): void {
    this.canvas.style.marginTop = `-${LIFTED}px`;
    this.canvas.style.color = "var(--color-muted)";
    const again = (): void => this.run();
    const redraw = (): void => this.draw();
    const seen = new IntersectionObserver((entries) => {
      this.inSight = entries.at(-1)?.isIntersecting ?? true;
      this.run();
    });
    seen.observe(this.canvas);
    const sizes = new ResizeObserver(redraw);
    if (this.canvas.parentElement !== null) sizes.observe(this.canvas.parentElement);
    const theme = new MutationObserver(redraw);
    theme.observe(document.documentElement, { attributes: true });
    this.stops.push(() => seen.disconnect(), () => sizes.disconnect(), () => theme.disconnect());
    this.listen(document, "visibilitychange", again);
    this.listen(this.calm, "change", again);
    this.listen(window, "resize", redraw);
    const page = this.canvas.closest("[data-empty-page]") ?? this.canvas;
    this.listen(page, "pointermove", (event) => {
      if (event instanceof PointerEvent && event.pointerType !== "touch") this.reach(event.clientX, event.clientY);
    });
    this.listen(page, "pointerleave", (event) => {
      if (event instanceof PointerEvent && event.pointerType !== "touch") this.hand = null;
    });
    const touched = (event: Event): void => {
      const finger = (event as TouchEvent).touches[0];
      if (finger !== undefined) this.reach(finger.clientX, finger.clientY);
    };
    this.listen(this.canvas, "touchstart", touched);
    this.listen(this.canvas, "touchmove", touched);
    this.run();
  }

  private run(): void {
    const moving = this.inSight && document.visibilityState === "visible" && !this.calm.matches;
    if (moving && this.timer === undefined) {
      this.timer = setInterval(() => this.advance(), TICK);
    } else if (!moving) this.rest();
    this.draw();
  }

  private advance(): void {
    this.sea = stepSea(this.sea, { at: this.hand, moved: this.stirred }, Math.random);
    this.stirred = false;
    this.draw();
  }

  private rest(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  private draw(): void {
    const room = this.canvas.parentElement?.clientWidth ?? COLS * CELL;
    const cols = Math.min(COLS, Math.floor(room / CELL));
    const ratio = window.devicePixelRatio || 1;
    const size = Math.max(1, Math.round(CELL * ratio));
    if (cols <= 0) return;
    if (cols !== this.sea.cols) this.sea = createSea(cols);
    if (this.canvas.width !== cols * size || this.canvas.height !== ROWS * size) {
      this.canvas.width = cols * size;
      this.canvas.height = ROWS * size;
      this.canvas.style.width = `${(cols * size) / ratio}px`;
      this.canvas.style.height = `${(ROWS * size) / ratio}px`;
    }
    const pen = this.canvas.getContext("2d");
    if (pen === null) return;
    pen.clearRect(0, 0, this.canvas.width, this.canvas.height);
    pen.fillStyle = getComputedStyle(this.canvas).color;
    for (const [x, y, tone] of frameOf(this.sea)) {
      pen.globalAlpha = tone;
      pen.fillRect(x * size, y * size, size, size);
    }
  }

  stop(): void {
    this.rest();
    for (const one of this.stops.splice(0)) one();
  }
}

export function PixelSea(): ReactNode {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current === null) return;
    const water = Water.on(canvas.current);
    return () => water.stop();
  }, []);
  return (
    <div aria-hidden="true" className="flex justify-center">
      <canvas ref={canvas} className="block shrink-0" />
    </div>
  );
}
