import { radiusOf, RIPPLE_MS, waveAt, type Bubble, type Ink, type Soap } from "./bubbleSim";

export interface Cell { x: number; y: number; alpha: number; ink: Ink }

export const SIGN_HALF = 7;
export const DENT_MS = 140;
export const BLOW_MS = 190;
const CROWN_MS = 260;

const arc = (degrees: number, from: number, to: number): boolean => degrees >= from && degrees < to;

const skins = new Map<string, Cell[]>();

export function skin(radius: number, squash: number): Cell[] {
  const held = skins.get(`${radius} ${Math.round(squash * 4)}`);
  return held ?? drawn(radius, Math.round(squash * 4) / 4);
}

function drawn(radius: number, squash: number): Cell[] {
  const cells: Cell[] = [];
  const wide = radius + squash;
  const tall = radius - squash;
  const reach = Math.ceil(Math.max(wide, tall)) + 1;
  const inside = (x: number, y: number): boolean => (x / (wide + 0.8)) ** 2 + (y / (tall + 0.8)) ** 2 <= 1;
  for (let y = -reach; y <= reach; y += 1) for (let x = -reach; x <= reach; x += 1) {
    if (!inside(x, y) || (inside(x - 1, y) && inside(x + 1, y) && inside(x, y - 1) && inside(x, y + 1))) continue;
    const at = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
    const ink: Ink = arc(at, 5, 70) ? "blue" : arc(at, 190, 255) ? "pink" : "grey";
    cells.push({ x, y, ink, alpha: ink === "grey" ? 0.55 : 0.75 });
  }
  const film = (from: number, to: number, ink: Ink): void => {
    for (let at = from; at <= to; at += 2.5) {
      const turn = (at * Math.PI) / 180;
      cells.push({ x: Math.round(Math.cos(turn) * (wide - 1.6)), y: Math.round(Math.sin(turn) * (tall - 1.6)), ink, alpha: 0.28 });
    }
  };
  film(12, 62, "blue");
  film(196, 246, "pink");
  film(318, 342, "blue");
  skins.set(`${radius} ${Math.round(squash * 4)}`, cells);
  return cells;
}

function shine(radius: number): Cell[] {
  const cells = new Map<string, Cell>();
  const line = (from: number, to: number, inset: number, alpha: number): void => {
    for (let at = from; at <= to; at += 1) {
      const x = Math.round(Math.cos((at * Math.PI) / 180) * (radius - inset));
      const y = Math.round(Math.sin((at * Math.PI) / 180) * (radius - inset));
      cells.set(`${x},${y}`, { x, y, alpha, ink: "light" });
    }
  };
  line(206, 236, 5, 0.42);
  line(210, 230, 6, 0.42);
  line(246, 253, 5.5, 0.42);
  line(32, 50, 5, 0.25);
  return [...cells.values()];
}

const within = (bubble: Bubble, x: number, y: number): boolean => {
  const radius = radiusOf(bubble.size);
  return (x / (radius + bubble.squash + 0.8)) ** 2 + (y / (radius - bubble.squash + 0.8)) ** 2 <= 1;
};

export function surfaceAt(bubble: Bubble, x: number): number {
  const beside = Math.abs(x - bubble.boat.x);
  const wake = bubble.boat.y > -2 && beside > SIGN_HALF - 1.5 && beside <= SIGN_HALF + 1.5 ? (Math.floor(bubble.time / 340) % 2 === 0 || beside <= SIGN_HALF ? 1 : 0) : 0;
  const meniscus = Math.abs(x) >= radiusOf(bubble.size) - 1.5 ? 1 : 0;
  return -Math.max(waveAt(x, bubble.time) + wake, meniscus);
}

export const dented = (bubble: Bubble): number | null => (bubble.dent !== null && bubble.time - bubble.dent.since < DENT_MS ? bubble.dent.angle : null);

function gives(cells: Cell[], angle: number | null): Cell[] {
  if (angle === null) return cells;
  return cells.map((cell) => {
    const off = Math.abs(((Math.atan2(cell.y, cell.x) - angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    return off > 0.24 ? cell : { ...cell, x: cell.x + Math.round(Math.cos(angle)), y: cell.y + Math.round(Math.sin(angle)) };
  });
}

export function trailFrame(bubble: Bubble): Cell[] {
  const cells: Cell[] = [];
  const most = radiusOf(bubble.size) - 2;
  const dot = (x: number, y: number, alpha: number): void => {
    if (Math.hypot(x, y) <= most) cells.push({ x, y, ink: "grey", alpha });
  };
  for (const one of bubble.ripples) {
    const age = bubble.time - one.since;
    if (age < 0) continue;
    const alpha = Math.ceil((1 - age / RIPPLE_MS) * 5) / 5;
    const out = Math.round(SIGN_HALF + 1 + age / 40);
    if (age < CROWN_MS) {
      const high = Math.sin((age / CROWN_MS) * Math.PI);
      for (const side of [-1, 1]) for (const [off, tall] of [[0, 6], [2, 4], [4, 2]] as const) {
        const x = Math.round(one.x) + side * (SIGN_HALF + 1 + off + Math.floor(age / 90));
        for (let i = 1; i <= Math.round(high * tall); i += 1) dot(x + side * Math.floor(i / 3), -i, i === Math.round(high * tall) ? 0.9 : 0.55);
      }
    }
    for (const side of [-1, 1]) for (let i = 0; i < 4; i += 1) dot(Math.round(one.x) + side * (out + i), i === 1 || i === 2 ? -2 : -1, alpha);
  }
  const { shark, charge, blow } = bubble;
  if (blow !== null && bubble.time - blow.since < BLOW_MS) {
    const out = 2 + Math.floor((bubble.time - blow.since) / 40);
    for (const fan of [-2.2, -1.65, 1.65, 2.2]) {
      const turn = blow.angle + fan;
      for (let i = out; i < out + 3; i += 1) {
        const x = Math.round(blow.x + Math.cos(turn) * i);
        const y = Math.round(blow.y + Math.sin(turn) * i);
        if (Math.hypot(x, y) <= most) cells.push({ x, y, ink: Math.abs(fan) > 2 ? "blue" : "pink", alpha: 0.95 });
      }
    }
  }
  if (charge !== null && charge.aimed !== null && shark.y < 7.5 && shark.pose === "side") {
    const fin = Math.round(shark.x - shark.facing);
    for (let i = 0; i < 9; i += 1) dot(fin - shark.facing * (3 + i * 2), -1 - ((i + Math.floor(bubble.time / 90)) % 2), Math.ceil(9 - i) / 10);
    for (let i = 0; i < 2; i += 1) dot(fin + shark.facing * (3 + i), -2 + i, 0.8);
  }
  return cells;
}

export function lineFrame(bubble: Bubble): Cell[] {
  const reach = Math.ceil(radiusOf(bubble.size)) + 2;
  const rim = new Set(skin(radiusOf(bubble.size), bubble.squash).map((cell) => `${cell.x},${cell.y}`));
  const cells: Cell[] = [];
  for (let x = -reach; x <= reach; x += 1) {
    const y = surfaceAt(bubble, x);
    if (within(bubble, x, y) && !rim.has(`${x},${y}`)) cells.push({ x, y, ink: "grey", alpha: 0.9 });
  }
  return cells;
}

export function backFrame(bubble: Bubble): Cell[] {
  const radius = radiusOf(bubble.size);
  const rim = skin(radius, bubble.squash);
  const edge = new Set(rim.map((cell) => `${cell.x},${cell.y}`));
  const cells: Cell[] = [];
  const reach = Math.ceil(radius) + 2;
  for (let x = -reach; x <= reach; x += 1) {
    for (let y = surfaceAt(bubble, x) + 1; y <= reach; y += 1) if (within(bubble, x, y) && !edge.has(`${x},${y}`)) cells.push({ x, y, ink: "grey", alpha: 0.09 });
  }
  const dashes = [[-0.42, 0.22, 4], [0.34, 0.34, 5], [-0.08, 0.6, 3], [0.46, 0.68, 3]] as const;
  for (const [fx, fy, long] of dashes) {
    const from = Math.round(fx * radius + Math.sin(bubble.time / 1200 + fy * 9) * 2);
    const y = Math.round(fy * radius);
    for (let x = from; x < from + long; x += 1) if (within(bubble, x, y)) cells.push({ x, y, ink: "grey", alpha: 0.28 });
  }
  return [...cells, ...shine(radius), ...gives(rim, dented(bubble))];
}

const rings = new Map<number, { x: number; y: number }[]>();

export function ring(wide: number): { x: number; y: number }[] {
  const held = rings.get(wide);
  if (held !== undefined) return held;
  const middle = (wide - 1) / 2;
  const cells: { x: number; y: number }[] = [];
  for (let y = 0; y < wide; y += 1) for (let x = 0; x < wide; x += 1) {
    const far = Math.hypot(x - middle, y - middle);
    if (wide < 3 || (far <= wide / 2 + 0.05 && far > wide / 2 - 1.05 && !(wide === 3 && far > 1.2))) cells.push({ x: x - middle, y: y - middle });
  }
  rings.set(wide, cells);
  return cells;
}

export function soapCells(soap: Pick<Soap, "x" | "y" | "wide" | "ink" | "age" | "life">): Cell[] {
  const alpha = soap.ink === "grey" ? 0.75 : 0.95;
  const left = soap.life - soap.age;
  if (left < 120 && soap.wide > 1) {
    const spread = soap.wide / 2 + ((120 - left) / 120) * 2.5;
    const dots = soap.wide > 4 ? 6 : 4;
    return Array.from({ length: dots }, (_, at): Cell => {
      const turn = (at / dots) * Math.PI * 2 + 0.5;
      return { x: soap.x + Math.cos(turn) * spread, y: soap.y + Math.sin(turn) * spread, ink: soap.ink, alpha };
    });
  }
  const grown = Math.round(soap.wide * Math.min(1, soap.age / 150));
  const wide = grown < 3 ? 1 : grown;
  const cells = ring(wide).map((one): Cell => ({ x: soap.x + one.x, y: soap.y + one.y, ink: soap.ink, alpha }));
  if (wide >= 5) cells.push({ x: soap.x - soap.wide * 0.18, y: soap.y - soap.wide * 0.18, ink: "light", alpha: 0.5 });
  return cells;
}
