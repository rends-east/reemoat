import type { ReactNode } from "react";

export interface FacesOne {
  key: string;
  name: string;
  face: ReactNode;
}

const SHOWN = 3;
const over = (size: number): number => (size === 16 ? 4 : 6);

export function facesWords(names: readonly string[]): string {
  return names.length <= SHOWN ? names.join(", ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

const cut = (size: number): string => `radial-gradient(circle at ${size * 1.5 - over(size)}px 50%, transparent ${size / 2 + 1}px, #000 ${size / 2 + 1.5}px)`;

export function Faces({ faces, size = 20, words = false }: { faces: readonly FacesOne[]; size?: 16 | 20 | 24; words?: boolean }): ReactNode {
  const names = faces.map((one) => one.name);
  const title = facesWords(names);
  const more = faces.length - SHOWN;
  const spots = [...faces.slice(0, SHOWN).map((one) => ({ key: one.key, node: one.face })), ...(more > 0 ? [{ key: "+", node: <span className="inline-flex h-full w-full items-center justify-center rounded-full bg-raised text-2xs font-semibold text-fg tabular-nums">+{more}</span> }] : [])];
  return (
    <span title={title} className="inline-flex min-w-0 max-w-full items-center gap-2">
      <span aria-hidden="true" className="pointer-events-none flex shrink-0">
        {spots.map((one, at) => (
          <span key={one.key} className="inline-flex shrink-0" style={{ width: size, height: size, marginLeft: at === 0 ? 0 : -over(size), ...(at < spots.length - 1 && { maskImage: cut(size), WebkitMaskImage: cut(size) }) }}>
            {one.node}
          </span>
        ))}
      </span>
      {words ? <span className="truncate">{names.join(", ")}</span> : <span className="sr-only">{title}</span>}
    </span>
  );
}
