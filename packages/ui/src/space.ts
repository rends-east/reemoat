/** The owner's scale of distances, on the 4/8 grid; the name says what a distance is FOR (KIT.md), never how far. */
export type Gap = "none" | "2xs" | "xs" | "s" | "m" | "l" | "xl" | "2xl" | "3xl";

export const GAP_PX: Record<Gap, number> = { none: 0, "2xs": 4, xs: 8, s: 16, m: 24, l: 32, xl: 48, "2xl": 64, "3xl": 80 };

// Whole class names, because Tailwind reads the source for them and cannot read a template. The theme's own `--spacing-xs` and kin are left alone: they size `max-w-xs`.
export const GAP_COL: Record<Gap, string> = {
  none: "gap-y-0",
  "2xs": "gap-y-1",
  xs: "gap-y-2",
  s: "gap-y-4",
  m: "gap-y-6",
  l: "gap-y-8",
  xl: "gap-y-12",
  "2xl": "gap-y-16",
  "3xl": "gap-y-20",
};

export const GAP_ROW: Record<Gap, string> = {
  none: "gap-x-0",
  "2xs": "gap-x-1",
  xs: "gap-x-2",
  s: "gap-x-4",
  m: "gap-x-6",
  l: "gap-x-8",
  xl: "gap-x-12",
  "2xl": "gap-x-16",
  "3xl": "gap-x-20",
};
