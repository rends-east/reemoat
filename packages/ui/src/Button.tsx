import type { ComponentType, MouseEvent, ReactNode, Ref } from "react";
import { CONTROL_H, useControlSize, type ControlSize } from "./controlSize.js";
import { tapPad } from "./tapGrow.js";
import { Icon } from "./Icon.js";
import { Spinner } from "./Spinner.js";

export type ButtonKind = "primary" | "finish" | "secondary" | "quiet" | "danger";
export type IconType = ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;

// A box is for the one main act: dark with white words, or `finish`, pale pink, for the press that ends a chain (the dark palette turned round). Every other act is words, a capsule of fill only under a mouse.
const KIND: Record<ButtonKind, string> = {
  primary: "border border-transparent bg-act font-semibold text-on-act hover:bg-act-hover active:bg-act-press disabled:bg-fill disabled:text-faint [@media(prefers-contrast:more)]:border-edge-strong",
  finish: "border border-transparent bg-finish font-semibold text-on-finish hover:bg-finish-hover active:bg-finish-press disabled:bg-fill disabled:text-faint [@media(prefers-contrast:more)]:border-edge-strong [@media(prefers-contrast:more)]:bg-finish-press",
  secondary: "[@media(prefers-contrast:more)]:border font-semibold text-fg underline decoration-faint decoration-1 underline-offset-3 hover:decoration-fg [@media(hover:hover)]:hover:bg-fill active:bg-fill-press disabled:text-faint [@media(prefers-contrast:more)]:border-edge-strong",
  quiet: "[@media(prefers-contrast:more)]:border font-medium text-muted [@media(hover:hover)]:hover:bg-fill active:bg-fill-press disabled:text-faint [@media(prefers-contrast:more)]:border-edge-strong",
  danger: "[@media(prefers-contrast:more)]:border font-medium text-danger [@media(hover:hover)]:hover:bg-fill active:bg-fill-press disabled:text-faint [@media(prefers-contrast:more)]:border-edge-strong",
};

// 16 at the sides for the boxed main act and 12 for words (the pad and the hover capsule need it); words at the end of a line take the 12 back with `flush`.
const SIDES: Record<ButtonKind, string> = { primary: "px-4", finish: "px-4", secondary: "px-3", quiet: "px-3", danger: "px-3" };
const TEXT: Record<ControlSize, string> = { sm: "text-xs", md: "text-sm [@media(pointer:coarse)]:text-xs" };
export const FLUSH = { start: "-ml-3 max-w-none", end: "-mr-3 max-w-none" } as const;

/** One look for a button and for what must look like one (a link, an old call site's own box); a screen uses `Button`. */
export function buttonClasses(kind: ButtonKind, size: ControlSize): string {
  return `tap press relative inline-flex max-w-full shrink-0 items-center justify-center gap-1 rounded-capsule whitespace-nowrap aria-busy:cursor-progress ${CONTROL_H[size]} ${SIDES[kind]} ${TEXT[size]} ${tapPad(size === "sm" ? 32 : 36)} ${KIND[kind]}`;
}

export function Button({
  kind = "secondary",
  size,
  icon,
  busy = false,
  disabled = false,
  onClick,
  type = "button",
  title,
  label,
  href,
  external = false,
  expanded,
  haspopup,
  solid = false,
  flush,
  wide = false,
  autoFocus,
  ref,
  children,
}: {
  kind?: ButtonKind;
  size?: ControlSize;
  icon?: IconType;
  busy?: boolean;
  disabled?: boolean;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  type?: "button" | "submit";
  title?: string;
  /** The button's name where its words are not enough. */
  label?: string;
  /** A link that is drawn as a button; it cannot be busy or off. */
  href?: string;
  /** The link opens beside this page and gets no hold on it. */
  external?: boolean;
  expanded?: boolean;
  haspopup?: "menu" | "listbox" | "dialog";
  /** The act that destroys, in a `Confirm`: a danger ground with the main act's words. */
  solid?: boolean;
  /** Words at the end (or start) of a line end where the line ends. */
  flush?: "start" | "end";
  /** The main act at the foot of a form: across the whole column, 44 high, words 15. */
  wide?: boolean;
  autoFocus?: boolean;
  ref?: Ref<HTMLButtonElement>;
  children: ReactNode;
}): ReactNode {
  const height = useControlSize(size);
  const base = solid && kind === "danger" ? `${buttonClasses(kind, height)} bg-danger! text-on-act! font-semibold` : buttonClasses(kind, height);
  const flushed = flush !== undefined && kind !== "primary" && kind !== "finish" ? `${base} ${FLUSH[flush]}` : base;
  const classes = wide ? `${flushed} h-11! w-full max-w-none text-base!` : flushed;
  const whole = title ?? (typeof children === "string" ? children : undefined);
  // Busy lays the spinner over the content and hides it, so the button keeps the width it had.
  const inside = (
    <>
      {busy && (
        <span className="absolute inset-0 flex items-center justify-center">
          <Spinner size={16} tone={kind === "primary" ? "on-act" : kind === "finish" ? "on-finish" : "live"} />
        </span>
      )}
      <span className={`inline-flex min-w-0 items-center justify-center gap-1 ${busy ? "invisible" : ""}`}>
        {icon !== undefined && <Icon as={icon} size={16} />}
        <span className="truncate">{children}</span>
      </span>
    </>
  );
  if (href !== undefined) {
    return (
      <a href={href} {...(external && { target: "_blank", rel: "noreferrer noopener" })} title={whole} aria-label={label} data-danger={kind === "danger" ? "" : undefined} data-main={kind === "primary" || kind === "finish" || solid ? "" : undefined} className={classes} onClick={onClick}>
        {inside}
      </a>
    );
  }
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      data-main={kind === "primary" || kind === "finish" || solid ? "" : undefined}
      data-words={kind === "primary" || kind === "finish" || solid ? undefined : ""}
      data-danger={kind === "danger" ? "" : undefined}
      aria-label={label}
      aria-expanded={expanded}
      aria-haspopup={haspopup}
      title={whole}
      autoFocus={autoFocus}
      className={classes}
      onClick={busy ? undefined : onClick}
    >
      {inside}
    </button>
  );
}
