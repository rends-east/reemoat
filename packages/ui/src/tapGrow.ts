// Tap-target pads exist only under a coarse pointer: a pad that grows hit-testing grows hover with it.

/** Every class keeps the coarse-pointer prefix and is written out whole, since Tailwind cannot see an interpolated class. */
export const TAP_GROW_Y =
  "[@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:inset-x-0 [@media(pointer:coarse)]:after:-top-1 [@media(pointer:coarse)]:after:-bottom-2 [@media(pointer:coarse)]:after:content-['']";

// The eye sees a shape of 24, 32 or 36; the finger hits 44. A pad takes the height there (up and down by 10, 6 or 4), and `square` the width too where it is narrower.
// The element must be positioned (the helper does not say so, since a button that is absolute already is).
const PAD = {
  24: { tall: "[@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:inset-x-0 [@media(pointer:coarse)]:after:-inset-y-2.5 [@media(pointer:coarse)]:after:content-['']", square: "[@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:-inset-2.5 [@media(pointer:coarse)]:after:content-['']" },
  32: { tall: "[@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:inset-x-0 [@media(pointer:coarse)]:after:-inset-y-1.5 [@media(pointer:coarse)]:after:content-['']", square: "[@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:-inset-1.5 [@media(pointer:coarse)]:after:content-['']" },
  36: { tall: "[@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:inset-x-0 [@media(pointer:coarse)]:after:-inset-y-1 [@media(pointer:coarse)]:after:content-['']", square: "[@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:-inset-1 [@media(pointer:coarse)]:after:content-['']" },
} as const;

export const tapPad = (seen: 24 | 32 | 36, square = false): string => PAD[seen][square ? "square" : "tall"];
