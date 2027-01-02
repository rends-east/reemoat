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

export function terminalTheme(read: (token: string) => string): TerminalColours {
  const out = {} as TerminalColours;
  for (const [slot, token] of Object.entries(TERMINAL_TOKENS) as [keyof typeof TERMINAL_TOKENS, string][]) {
    out[slot] = read(`--color-${token}`).trim().replace(/^(\w+)\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/, "$1a($2, $3, $4, $5)");
  }
  return out;
}

export function withoutCursorRules(css: string): string {
  return css.replace(/\bcursor\s*:[^;}]*;?/g, "");
}
