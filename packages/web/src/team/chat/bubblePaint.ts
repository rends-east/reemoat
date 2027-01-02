import { angleOf, swimmer } from "./bubbleArt";
import type { Cell } from "./bubbleFrame";
import type { Ink, Swimmer } from "./bubbleSim";

export const CELL = 2;

export const inksOf = (node: Element): Record<Ink, string> => {
  const look = getComputedStyle(node);
  const dark = document.documentElement.dataset["theme"] === "dark";
  const read = (name: string): string => look.getPropertyValue(name).trim();
  return { grey: read("--color-muted"), blue: read("--color-brand"), pink: read("--color-finish"), light: read(dark ? "--color-fg" : "--color-muted") };
};

export function penOf(canvas: HTMLCanvasElement, wide: number, tall: number): CanvasRenderingContext2D | null {
  const ratio = window.devicePixelRatio || 1;
  const width = Math.round(wide * ratio);
  const height = Math.round(tall * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${wide}px`;
    canvas.style.height = `${tall}px`;
  }
  const pen = canvas.getContext("2d");
  if (pen === null) return null;
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  pen.clearRect(0, 0, wide, tall);
  return pen;
}

export function dab(pen: CanvasRenderingContext2D, cells: readonly Cell[], inks: Record<Ink, string>, middle: { x: number; y: number }): void {
  const ratio = window.devicePixelRatio || 1;
  const snap = (value: number): number => Math.round(value * ratio) / ratio;
  const groups = new Map<string, Cell[]>();
  for (const cell of cells) {
    const key = `${cell.ink} ${cell.alpha}`;
    const held = groups.get(key);
    if (held === undefined) groups.set(key, [cell]);
    else held.push(cell);
  }
  for (const group of groups.values()) {
    pen.globalAlpha = group[0]!.alpha;
    pen.fillStyle = inks[group[0]!.ink];
    pen.beginPath();
    for (const cell of group) pen.rect(snap(middle.x + cell.x * CELL - CELL / 2), snap(middle.y + cell.y * CELL - CELL / 2), CELL, CELL);
    pen.fill();
  }
}

export function fish(pen: CanvasRenderingContext2D, shark: Pick<Swimmer, "tail" | "facing" | "pose" | "pitch">, inks: Record<Ink, string>, seen = 1): void {
  pen.fillStyle = inks.grey;
  for (const [x, y, tone] of swimmer(shark.pose, shark.tail, shark.facing, angleOf(shark.pitch))) {
    pen.globalAlpha = tone * seen;
    pen.fillRect(x * CELL - CELL / 2, y * CELL - CELL / 2, CELL, CELL);
  }
}
