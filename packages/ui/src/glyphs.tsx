import type { ReactNode } from "react";

interface GlyphProps {
  size?: number | string;
  className?: string;
  "aria-hidden"?: boolean;
}

function glyph(paths: () => ReactNode): (props: GlyphProps) => ReactNode {
  return function Glyph({ size = 14, className = "" }: GlyphProps): ReactNode {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>
        {paths()}
      </svg>
    );
  };
}

export const CloseGlyph = glyph(() => <path d="M18 6 6 18M6 6l12 12" />);
export const TickGlyph = glyph(() => <path d="M20 6 9 17l-5-5" />);
export const MinusGlyph = glyph(() => <path d="M5 12h14" />);
export const ChevronLeftGlyph = glyph(() => <path d="m15 18-6-6 6-6" />);
export const ChevronRightGlyph = glyph(() => <path d="m9 18 6-6-6-6" />);
export const ChevronDownGlyph = glyph(() => <path d="m6 9 6 6 6-6" />);
export const DotsGlyph = glyph(
  () => (
  <>
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
    <circle cx="5" cy="12" r="1" />
  </>
  ),
);
export const CopyGlyph = glyph(
  () => (
  <>
    <rect width="14" height="14" x="8" y="8" rx="2" />
    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  </>
  ),
);
export const CheckGlyph = glyph(
  () => (
  <>
    <circle cx="12" cy="12" r="10" />
    <path d="m9 12 2 2 4-4" />
  </>
  ),
);
export const AlertGlyph = glyph(
  () => (
  <>
    <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
    <path d="M12 9v4M12 17h.01" />
  </>
  ),
);
export const ChevronsUpDownGlyph = glyph(() => <path d="m7 15 5 5 5-5M7 9l5-5 5 5" />);
export function EndChevronsUpDownGlyph({ size = 14, className = "" }: GlyphProps): ReactNode {
  return (
    <svg viewBox="0 0 18 24" width={Number(size) * 0.75} height={size} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>
      <path d="m7 15 5 5 5-5M7 9l5-5 5 5" />
    </svg>
  );
}
export const CalendarGlyph = glyph(
  () => (
    <>
      <path d="M8 2v4M16 2v4" />
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M3 10h18" />
    </>
  ),
);
export const ImageGlyph = glyph(
  () => (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <circle cx="15.3" cy="9" r="2.6" />
      <path d="M6.5 14.5 9 12l6 6" />
    </>
  ),
);
export const TableGlyph = glyph(
  () => (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M3 9.5h18M9.5 9.5V20" />
    </>
  ),
);
export const Bin = glyph(
  () => (
    <>
      <path d="M4 6.5h16" />
      <path d="M9 6.5V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5" />
      <path d="m6 6.5.9 11.9A2.8 2.8 0 0 0 9.7 21h4.6a2.8 2.8 0 0 0 2.8-2.6L18 6.5" />
      <path d="m10.2 11 .3 5.5" />
      <path d="m13.8 11-.3 5.5" />
    </>
  ),
);
export const RotateBackGlyph = glyph(
  () => (
    <>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </>
  ),
);
