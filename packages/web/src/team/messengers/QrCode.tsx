import { useMemo, type ReactNode } from "react";
import { qrModules } from "./qr";

const QUIET = 4;

/** Black on white in both themes, which is what a camera reads: not a colour of the palette. */
export function QrCode({ text, label }: { text: string; label: string }): ReactNode {
  const drawn = useMemo(() => {
    try {
      const rows = qrModules(text);
      return { size: rows.length + QUIET * 2, path: rows.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + QUIET} ${y + QUIET}h1v1h-1z` : ""))).join("") };
    } catch {
      // Longer than any code holds.
      return null;
    }
  }, [text]);
  if (drawn === null) return <p role="alert" className="text-sm text-danger">This code cannot be drawn.</p>;
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${drawn.size} ${drawn.size}`} shapeRendering="crispEdges" className="mx-auto block aspect-square w-full max-w-64 rounded-lg">
      <rect width={drawn.size} height={drawn.size} fill="white" />
      <path d={drawn.path} fill="black" />
    </svg>
  );
}
