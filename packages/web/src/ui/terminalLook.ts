// The side terminal's colours and stylesheet, pure: webcheck reads the table with no DOM (Q3.757).

/** Every colour slot xterm takes, filled from the palette's tokens; both palettes owe each text tone 4.5:1 on `surface`. */
export const TERMINAL_TOKENS = {
  background: "surface",
  foreground: "fg",
  cursor: "fg",
  cursorAccent: "surface",
  selectionBackground: "raised",
  selectionForeground: "fg",
  black: "faint",
  red: "danger",
  green: "syn-string",
  yellow: "caution",
  blue: "syn-number",
  magenta: "syn-title",
  cyan: "link",
  white: "muted",
  brightBlack: "faint",
  brightRed: "syn-keyword",
  brightGreen: "add-ink",
  brightYellow: "syn-type",
  brightBlue: "link",
  brightMagenta: "syn-title",
  brightCyan: "syn-number",
  brightWhite: "fg",
  scrollbarSliderBackground: "bar",
  scrollbarSliderHoverBackground: "bar-held",
  scrollbarSliderActiveBackground: "bar-held",
} as const;

export type TerminalColours = Record<keyof typeof TERMINAL_TOKENS, string>;

/** `read` answers a token's value as the stylesheet resolves it now, so the theme follows the palette switch. */
export function terminalTheme(read: (token: string) => string): TerminalColours {
  const out = {} as TerminalColours;
  for (const [slot, token] of Object.entries(TERMINAL_TOKENS) as [keyof typeof TERMINAL_TOKENS, string][]) {
    // xterm reads an alpha only in the comma form or as hex.
    out[slot] = read(`--color-${token}`).trim().replace(/^(\w+)\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/, "$1a($2, $3, $4, $5)");
  }
  return out;
}

/** xterm's own stylesheet without the mouse changes it declares: no module here changes the mouse (Q3.627). */
export function withoutCursorRules(css: string): string {
  return css.replace(/\bcursor\s*:[^;}]*;?/g, "");
}
