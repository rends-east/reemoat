import type { ReactNode } from "react";

/** The six roles of the type scale, each with the weight it is set in unless told another. */
const ROLE = {
  display: "text-xl font-semibold",
  title: "text-lg font-semibold",
  heading: "text-sm font-semibold",
  body: "text-sm",
  small: "text-xs",
  caption: "text-2xs",
} as const;
const TONE = { fg: "text-fg", muted: "text-muted", faint: "text-faint", danger: "text-danger", brand: "text-fg", wait: "text-wait" } as const;
const WEIGHT = { 400: "font-normal", 500: "font-medium", 600: "font-semibold" } as const;
const TAG = { span: "span", p: "p", div: "div", h1: "h1", h2: "h2", h3: "h3", h4: "h4", label: "label" } as const;

export type TextRole = keyof typeof ROLE;
export type TextTone = keyof typeof TONE;

export function Text({
  role = "body",
  tone = "fg",
  weight,
  as = "span",
  truncate = false,
  mono = false,
  wrap = false,
  children,
}: {
  role?: TextRole;
  tone?: TextTone;
  weight?: keyof typeof WEIGHT;
  as?: keyof typeof TAG;
  truncate?: boolean;
  mono?: boolean;
  wrap?: boolean;
  children: ReactNode;
}): ReactNode {
  const Tag = TAG[as];
  return <Tag className={`${ROLE[role]} ${TONE[tone]} ${weight ? WEIGHT[weight] : ""} ${truncate ? "truncate" : ""} ${mono ? "font-mono" : ""} ${wrap ? "wrap-anywhere" : ""}`}>{children}</Tag>;
}
