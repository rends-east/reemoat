import type { Frame, Part } from "./parts/timeline";

type Styled = HTMLElement | SVGElement;

export class Painter {
  private readonly held = new Map<string, Styled>();
  private readonly written = new Map<string, string>();

  private constructor(frame: HTMLElement) {
    for (const one of frame.querySelectorAll<Styled>("[data-n]")) this.held.set(one.dataset["n"]!, one);
  }

  static on(frame: HTMLElement): Painter {
    return new Painter(frame);
  }

  private set(name: string, property: string, value: string): void {
    const key = `${name} ${property}`;
    if (this.written.get(key) === value) return;
    this.written.set(key, value);
    this.held.get(name)?.style.setProperty(property, value);
  }

  private part(name: string, part: Part): void {
    if (part.move !== undefined) this.set(name, "transform", part.move);
    if (part.opacity !== undefined) this.set(name, "opacity", String(Math.round(part.opacity * 1000) / 1000));
    if (part.clip !== undefined) this.set(name, "clip-path", part.clip);
    if (part.dash !== undefined) this.set(name, "stroke-dashoffset", String(Math.round(part.dash * 1000) / 1000));
  }

  paint(picture: Frame): void {
    const { pointer, ring } = picture;
    for (const [name, part] of Object.entries(picture.parts)) this.part(name, part);
    this.part("pointer", { move: `translate(${Math.round(pointer.x * 10) / 10}px, ${Math.round(pointer.y * 10) / 10}px) scale(${Math.round(pointer.scale * 1000) / 1000})`, opacity: pointer.opacity });
    this.part("ring", { move: `translate(${Math.round(ring.x * 10) / 10}px, ${Math.round(ring.y * 10) / 10}px)`, opacity: ring.opacity });
    this.part("ring.circle", { move: `scale(${Math.round((0.04 + 0.96 * ring.size) * 1000) / 1000})` });
  }
}
