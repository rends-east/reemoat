import { createPaneWidth } from "./paneWidth";

// The side terminal's own width, beside the background panel's and never shared with it (Q3.757); the declared widths are index.css's.

export const TERMINAL_MIN = 320;
export const TERMINAL_MAX = 720;
/** 22.5rem: `index.css`'s width from `md`. */
export const TERMINAL_DEFAULT = 360;
/** 26rem, the background panel's: wider squeezed the composer at 1280px. */
export const TERMINAL_WIDE = 416;

export const terminalPane = createPaneWidth({
  key: "reemoat.terminalWidth",
  min: TERMINAL_MIN,
  max: TERMINAL_MAX,
  unset: null,
  fallback: TERMINAL_DEFAULT,
  prop: "--term-w",
});

export function terminalWidth(): number | null {
  return terminalPane.width();
}

export const subscribeTerminalWidth = terminalPane.subscribe;
