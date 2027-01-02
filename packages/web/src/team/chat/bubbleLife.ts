import { BURST_MS, burstFrame, POP_MS } from "./bubbleBurst";
import { angleOf, swimmer } from "./bubbleArt";
import { backFrame, dented, lineFrame, soapCells, surfaceAt, trailFrame } from "./bubbleFrame";
import { FLOAT, giveOf } from "./bubbleKick";
import { CELL, dab, fish, inksOf, penOf } from "./bubblePaint";
import { createBubble, radiusOf, settle, stepBubble, SWAY, type Bubble } from "./bubbleSim";

const SLOW_MS = 125;
const SWELL_MS = 250;
const LARGE = 140;
const SMALL = 112;
const LEAST = 96;
const SEAT = 48;
const SIGN_MS = 240;
const TILTS = [0, -5, 5, -10, 10, -15, 15, -20, 20, -30, 30, -40, 40, -50, 50];
const SPRITE = { wide: 52, tall: 52 };
const CLEAR = 24 + SWAY;

export interface BubbleNodes { seat: HTMLElement; floating: HTMLElement; canvas: HTMLCanvasElement; sign: HTMLElement; front: HTMLCanvasElement; shark: HTMLCanvasElement; foam: HTMLCanvasElement }

const still = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export class BubbleLife {
  private bubble: Bubble;
  private across = LARGE;
  private frame: number | null = null;
  private last: number | null = null;
  private drawn = 0;
  private dent: number | null = null;
  private visible = true;
  private typed = false;
  private pointer: { x: number; y: number } | null = null;
  private burst = false;
  private inks: ReturnType<typeof inksOf>;
  private looks = "";
  private readonly undo: (() => void)[] = [];

  private constructor(private readonly nodes: BubbleNodes) {
    this.across = this.room();
    this.bubble = createBubble(this.across / CELL);
    this.inks = inksOf(nodes.canvas);
  }

  static on(nodes: BubbleNodes): BubbleLife {
    const life = new BubbleLife(nodes);
    life.start();
    return life;
  }

  private room(): number {
    const { seat } = this.nodes;
    const stack = seat.parentElement;
    const pane = seat.closest("[data-pulls]");
    const foot = pane?.querySelector("[data-foot]");
    if (stack === null || pane === null || foot == null) return LARGE;
    const third = stack.querySelector("[data-questions]")?.firstElementChild?.children[2] as HTMLElement | undefined;
    const fits = (across: number): boolean => across + stack.offsetHeight - seat.offsetHeight <= foot.getBoundingClientRect().top - pane.getBoundingClientRect().top - CLEAR * 2;
    for (const asked of [true, false]) {
      if (third !== undefined) third.style.display = asked ? "" : "none";
      const across = [LARGE, SMALL, LEAST].find(fits);
      if (across !== undefined) return across;
    }
    return LEAST;
  }

  private centre(): void {
    const { seat } = this.nodes;
    const stack = seat.parentElement;
    const pane = seat.closest("[data-pulls]");
    const foot = pane?.querySelector("[data-foot]");
    const last = stack?.lastElementChild;
    if (stack === null || pane === null || foot == null || last == null) return;
    const held = Number.parseFloat(stack.style.top) || 0;
    const above = seat.getBoundingClientRect().top - pane.getBoundingClientRect().top;
    const below = foot.getBoundingClientRect().top - last.getBoundingClientRect().bottom;
    stack.style.position = "relative";
    stack.style.top = `${held + (below - above) / 2}px`;
  }

  private start(): void {
    const pane = this.nodes.seat.closest<HTMLElement>("[data-pulls]");
    const watch = (target: EventTarget, name: string, heard: (event: Event) => void): void => {
      target.addEventListener(name, heard, { passive: true });
      this.undo.push(() => target.removeEventListener(name, heard));
    };
    if (pane !== null) {
      watch(pane, "scroll", () => this.centre());
      watch(pane, "input", () => (this.typed = true));
      watch(pane, "pointermove", (event) => {
        const { clientX, clientY, pointerType } = event as PointerEvent;
        this.pointer = pointerType === "touch" ? null : { x: clientX, y: clientY };
      });
      watch(pane, "pointerleave", () => (this.pointer = null));
      const sized = new ResizeObserver(() => this.fit());
      sized.observe(pane);
      for (const one of [this.nodes.seat.parentElement, pane.querySelector("[data-foot]")]) if (one !== null) sized.observe(one);
      this.undo.push(() => sized.disconnect());
    }
    watch(document, "visibilitychange", () => this.run());
    const seen = new IntersectionObserver((entries) => {
      this.visible = entries.some((one) => one.isIntersecting);
      this.run();
    });
    seen.observe(this.nodes.floating);
    const themed = new MutationObserver(() => {
      this.inks = inksOf(this.nodes.canvas);
      this.draw(true);
    });
    themed.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    this.undo.push(() => seen.disconnect(), () => themed.disconnect());
    this.place();
    this.centre();
    this.draw(true);
    this.run();
    this.swell();
    this.ready(0);
  }

  private ready(at: number): void {
    if (at >= TILTS.length * 4 || still()) return;
    swimmer("side", at % 4, 1, TILTS[Math.floor(at / 4)]!);
    const next = window.setTimeout(() => this.ready(at + 1), 20);
    this.undo.push(() => window.clearTimeout(next));
  }

  private half(): number {
    return (Math.ceil(radiusOf(this.across / CELL)) + 4) * CELL + CELL / 2;
  }

  private place(): void {
    const { seat, floating, canvas, front, foam } = this.nodes;
    floating.style.width = floating.style.height = seat.style.height = `${this.across}px`;
    seat.style.width = `${SEAT}px`;
    floating.style.left = `${(seat.offsetWidth - this.across) / 2}px`;
    const offset = `${this.across / 2 - this.half()}px`;
    for (const one of [canvas, front, foam]) one.style.left = one.style.top = offset;
  }

  private fit(): void {
    const across = this.room();
    if (across !== this.across) {
      this.across = across;
      this.bubble = createBubble(across / CELL);
      this.looks = "";
    }
    this.place();
    this.centre();
    this.draw(true);
  }

  private run(): void {
    const wanted = !this.burst && this.visible && document.visibilityState === "visible" && !still();
    if (wanted === (this.frame !== null)) return;
    if (!wanted) {
      window.cancelAnimationFrame(this.frame!);
      this.frame = null;
      this.last = null;
      return;
    }
    const loop = (now: number): void => {
      const ms = this.last === null ? 16 : Math.min(50, Math.max(0, now - this.last));
      this.last = now;
      stepBubble(this.bubble, ms, { typed: this.typed, near: this.near() }, Math.random);
      this.typed = false;
      this.draw(false);
      this.frame = window.requestAnimationFrame(loop);
    };
    this.frame = window.requestAnimationFrame(loop);
  }

  private near(): { x: number; y: number } | null {
    if (this.pointer === null) return null;
    const box = this.nodes.floating.getBoundingClientRect();
    const x = this.pointer.x - (box.left + box.width / 2);
    const y = this.pointer.y - (box.top + box.height / 2);
    const far = Math.hypot(x, y);
    return far === 0 || far > this.across / 2 + 40 ? null : { x: x / far, y: y / far };
  }

  private draw(all: boolean): void {
    const { floating, canvas, sign, front, shark, foam } = this.nodes;
    const { bubble, inks } = this;
    const half = this.half();
    const middle = { x: half, y: half };
    const dent = dented(bubble);
    if (all || dent !== this.dent || bubble.time - this.drawn >= SLOW_MS) {
      this.drawn = bubble.time;
      this.dent = dent;
      const back = penOf(canvas, half * 2, half * 2);
      if (back !== null) dab(back, backFrame(bubble), inks, middle);
      const line = penOf(front, half * 2, half * 2);
      if (line !== null) dab(line, lineFrame(bubble), inks, middle);
    }
    const bubbles = penOf(foam, half * 2, half * 2);
    if (bubbles !== null) dab(bubbles, [...trailFrame(bubble), ...bubble.soaps.flatMap(soapCells)], inks, middle);
    const looks = `${bubble.shark.pose}${bubble.shark.tail}${bubble.shark.facing}${angleOf(bubble.shark.pitch)}${inks.grey}`;
    if (looks !== this.looks) {
      this.looks = looks;
      const pen = penOf(shark, SPRITE.wide, SPRITE.tall);
      if (pen !== null) {
        pen.translate(SPRITE.wide / 2, SPRITE.tall / 2);
        fish(pen, bubble.shark, inks);
      }
    }
    const centre = this.across / 2;
    const x = centre + bubble.shark.x * CELL - SPRITE.wide / 2;
    const y = centre + bubble.shark.y * CELL - SPRITE.tall / 2;
    shark.style.transform = `translate(${x}px, ${y}px)`;
    floating.style.translate = `${bubble.lean.x}px ${bubble.lean.y + bubble.bob}px`;
    const size = sign.offsetWidth;
    const { give, boat } = bubble;
    const { along, across } = give === null ? { along: 1, across: 1 } : giveOf(bubble.time - give.since, give.amount);
    const angle = give?.angle ?? 0;
    const pressed = give !== null && give.amount < 0 ? (1 - along) * size * 0.5 : 0;
    const left = centre + boat.x * CELL - size / 2 + Math.cos(angle) * pressed;
    const top = centre + (boat.y + boat.dip - FLOAT) * CELL - size / 2 + Math.sin(angle) * pressed;
    const line = centre + surfaceAt(bubble, Math.round(boat.x)) * CELL - top;
    sign.style.transform = `translate(${left}px, ${top}px)`;
    const [dry, wet] = sign.children as unknown as [HTMLElement, HTMLElement];
    dry.style.clipPath = `inset(-50% -50% calc(100% - ${line}px) -50%)`;
    wet.style.clipPath = `inset(${line}px -50% -50% -50%)`;
    const shape = `rotate(${angle}rad) scale(${along}, ${across}) rotate(${-angle}rad) rotate(${boat.tilt + boat.spin}deg)`;
    for (const one of [dry, wet]) (one.firstElementChild as HTMLElement).style.transform = shape;
  }

  private swell(): void {
    if (still()) return;
    const { floating } = this.nodes;
    const field = floating.closest("[data-pulls]")?.querySelector("[data-foot]");
    if (field == null) return;
    const box = floating.getBoundingClientRect();
    const drop = Math.max(0, field.getBoundingClientRect().top - (box.top + box.height / 2));
    floating.animate(
      [
        { transform: `translateY(${drop}px) scale(0.08)`, opacity: 0.4 },
        { transform: `translateY(${drop * 0.25}px) scale(0.75)`, opacity: 1, offset: 0.55 },
        { transform: "translateY(-2px) scale(1.07, 0.95)", offset: 0.8 },
        { transform: "none" },
      ],
      { duration: SWELL_MS, easing: "ease-out" },
    );
  }

  pop(): void {
    if (this.burst) return;
    this.burst = true;
    this.run();
    const { floating, sign } = this.nodes;
    if (!still() && this.visible) burstOver(floating, sign, this.bubble, this.across);
    floating.style.visibility = "hidden";
  }

  back(): void {
    if (!this.burst) return;
    this.burst = false;
    settle(this.bubble);
    this.nodes.floating.style.visibility = "";
    this.draw(true);
    this.run();
    this.swell();
  }

  stop(): void {
    this.burst = true;
    this.run();
    for (const one of this.undo) one();
  }
}

function burstOver(floating: HTMLElement, sign: HTMLElement, bubble: Bubble, across: number): void {
  const box = floating.getBoundingClientRect();
  const pane = floating.closest("[data-pulls]");
  if (pane === null) return;
  const room = pane.getBoundingClientRect();
  const foot = pane.querySelector("[data-foot]")?.getBoundingClientRect();
  const tall = (foot?.top ?? room.bottom) - room.top;
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.dataset["burst"] = "";
  Object.assign(layer.style, { position: "fixed", left: `${room.left}px`, top: `${room.top}px`, width: `${room.width}px`, height: `${tall}px`, overflow: "hidden", zIndex: "40", pointerEvents: "none" });
  const canvas = document.createElement("canvas");
  canvas.style.position = "absolute";
  const boat = sign.cloneNode(true) as HTMLElement;
  boat.lastElementChild?.remove();
  (boat.firstElementChild as HTMLElement).style.clipPath = "none";
  Object.assign(boat.style, { position: "absolute", left: `${box.left - room.left}px`, top: `${box.top - room.top}px` });
  layer.append(boat, canvas);
  document.body.append(layer);
  const inks = inksOf(floating);
  const held = boat.style.transform;
  const middle = { x: box.left - room.left + across / 2, y: box.top - room.top + across / 2 };
  const draw = (ms: number): void => {
    const gone = Math.min(1, Math.max(0, ms - POP_MS) / SIGN_MS);
    boat.style.opacity = `${1 - gone}`;
    boat.style.transform = `translateY(${gone * gone * 14}px) ${held}`;
    const pen = penOf(canvas, room.width, tall);
    if (pen === null) return;
    const { cells, shark } = burstFrame(bubble, ms);
    dab(pen, cells, inks, middle);
    if (shark === null) return;
    pen.translate(middle.x + shark.x * CELL, middle.y + shark.y * CELL);
    fish(pen, shark, inks, shark.alpha);
  };
  let first: number | null = null;
  const loop = (now: number): void => {
    first ??= now;
    const ms = now - first;
    draw(ms);
    if (ms < BURST_MS) window.requestAnimationFrame(loop);
    else layer.remove();
  };
  draw(0);
  window.requestAnimationFrame(loop);
}
