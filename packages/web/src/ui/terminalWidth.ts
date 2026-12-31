import { createPaneWidth } from "./paneWidth";

export const TERMINAL_MIN = 320;
export const TERMINAL_MAX = 720;
export const TERMINAL_DEFAULT = 360;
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
