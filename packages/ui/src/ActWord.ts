/** What a word that acts looks like: `fg` 600 with a thin underline at rest (`faint`, `fg` under a mouse), so that it looks pressable; pink is the main button's line and the caret, nothing else. */
export const ACT_WORD = "font-semibold text-fg underline decoration-faint decoration-1 underline-offset-3 hover:decoration-fg";

/** What lies inverted over the page, slate in light and a raised card with a line in dark: a toast and a tooltip. */
export const INVERTED = "border border-brand bg-brand text-on-brand [:root[data-theme=dark]_&]:border-edge [:root[data-theme=dark]_&]:bg-raised [:root[data-theme=dark]_&]:text-fg";
