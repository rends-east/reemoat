import { tapPad } from "./tapGrow.js";

export const CHIP_SHAPE =
  "inline-flex min-h-6 max-w-full items-center gap-1 rounded-capsule bg-fill px-2 text-2xs text-fg contrast-more:border contrast-more:border-edge-strong [@media(pointer:coarse)]:min-h-8 [@media(pointer:coarse)]:text-xs";

export const CHIP_LOOK = `tap press relative ${CHIP_SHAPE} hover:bg-fill-hover aria-expanded:bg-fill-press aria-expanded:hover:bg-fill-press ${tapPad(32)}`;
