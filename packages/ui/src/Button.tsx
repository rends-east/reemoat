import { shortcutAttrs } from "./shortcut.js";
import type { ComponentType, MouseEvent, ReactNode, Ref } from "react";
import { CONTROL_H, useControlSize, type ControlSize } from "./controlSize.js";
import { tapPad } from "./tapGrow.js";
import { Icon } from "./Icon.js";
import { Spinner } from "./Spinner.js";

export type ButtonKind = "primary" | "finish" | "choice" | "secondary" | "quiet" | "danger";
export type IconType = ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;

const KIND: Record<ButtonKind, string> = {
  primary: "border border-transparent bg-act font-semibold text-on-act hover:bg-act-hover active:bg-act-press disabled:bg-fill disabled:text-faint [@media(prefers-contrast:more)]:border-edge-strong",
  finish: "border border-transparent bg-finish font-semibold text-on-finish hover:bg-finish-hover active:bg-finish-press disabled:bg-fill disabled:text-faint [@media(prefers-contrast:more)]:border-edge-strong [@media(prefers-contrast:more)]:bg-finish-press",
  choice: "border border-transparent bg-choice font-semibold text-on-choice hover:bg-choice-hover active:bg-choice-press disabled:bg-fill disabled:text-faint [@media(prefers-contrast:more)]:border-edge-strong [@media(prefers-contrast:more)]:bg-choice-press",
  secondary: "[@media(prefers-contrast:more)]:border font-semibold text-fg underline decoration-faint decoration-1 underline-offset-3 hover:decoration-fg [@media(hover:hover)]:hover:no-underline active:no-underline aria-expanded:no-underline [@media(hover:hover)]:hover:bg-hover active:bg-chosen aria-expanded:bg-chosen! disabled:text-faint [@media(prefers-contrast:more)]:border-edge-strong",
  quiet: "[@media(prefers-contrast:more)]:border font-medium text-muted [@media(hover:hover)]:hover:bg-hover active:bg-chosen aria-expanded:bg-chosen! disabled:text-faint [@media(prefers-contrast:more)]:border-edge-strong",
  danger: "[@media(prefers-contrast:more)]:border font-medium text-danger [@media(hover:hover)]:hover:bg-hover active:bg-chosen aria-expanded:bg-chosen! disabled:text-faint [@media(prefers-contrast:more)]:border-edge-strong",
};

const SIDES: Record<ButtonKind, string> = { primary: "px-4", finish: "px-4", choice: "px-4", secondary: "px-3", quiet: "px-3", danger: "px-3" };
const TEXT: Record<ControlSize, string> = { sm: "text-xs", md: "text-sm [@media(pointer:coarse)]:text-xs" };
export const FLUSH = { start: "-ml-3 max-w-none", end: "-mr-3 max-w-none" } as const;
export const SIGN_FLUSH = "-mr-2";

export function ButtonWords({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className={`inline-flex min-w-0 items-center justify-center font-medium text-muted ${FLUSH.start} ${CONTROL_H.sm} ${SIDES.quiet} ${TEXT.sm}`}>
      <span className="inline-flex min-w-0 items-center justify-center">{children}</span>
    </div>
  );
}

export function buttonClasses(kind: ButtonKind, size: ControlSize): string {
  return `tap press relative inline-flex max-w-full shrink-0 items-center justify-center gap-1 rounded-capsule whitespace-nowrap aria-busy:cursor-progress ${CONTROL_H[size]} ${SIDES[kind]} ${TEXT[size]} ${tapPad(size === "sm" ? 32 : 36)} ${KIND[kind]}`;
}

export function Button({
  kind = "secondary",
  size,
  icon,
  busy = false,
  greyBusy = false,
  disabled = false,
  onClick,
  type = "button",
  title,
  shortcut,
  label,
  href,
  external = false,
  expanded,
  haspopup,
  solid = false,
  flush,
  wide = false,
  filled = false,
  autoFocus,
  ref,
  children,
}: {
  kind?: ButtonKind;
  size?: ControlSize;
  icon?: IconType;
  busy?: boolean;
  greyBusy?: boolean;
  disabled?: boolean;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  type?: "button" | "submit";
  title?: string;
  shortcut?: string;
  label?: string;
  href?: string;
  external?: boolean;
  expanded?: boolean;
  haspopup?: "menu" | "listbox" | "dialog";
  solid?: boolean;
  flush?: "start" | "end";
  wide?: boolean;
  filled?: boolean;
  autoFocus?: boolean;
  ref?: Ref<HTMLButtonElement>;
  children: ReactNode;
}): ReactNode {
  const height = useControlSize(size);
  const base = solid && kind === "danger" ? `${buttonClasses(kind, height)} bg-danger-solid! text-on-finish! font-semibold [@media(hover:hover)]:[&:not(:disabled,:active):hover]:bg-danger-solid-hover! [&:not(:disabled):active]:bg-danger-solid-press!` : buttonClasses(kind, height);
  const flushed = flush !== undefined && kind !== "primary" && kind !== "finish" && kind !== "choice" ? `${base} ${FLUSH[flush]}` : base;
  const sized = wide ? `${flushed} h-9! [@media(pointer:coarse)]:h-10! w-full max-w-none text-sm!` : flushed;
  const grey = busy && greyBusy;
  const classes = grey ? `${sized} bg-fill! text-faint!` : filled ? `${sized} no-underline! bg-fill! [@media(hover:hover)]:hover:bg-fill-hover! active:bg-fill-press!` : sized;
  const whole = title ?? (typeof children === "string" && shortcut === undefined ? children : undefined);
  const inside = (
    <>
      {busy && (
        <span className="absolute inset-0 flex items-center justify-center">
          <Spinner size={16} tone={grey ? "live" : kind === "primary" ? "on-act" : kind === "finish" || kind === "choice" ? "on-finish" : "live"} />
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
      <a {...shortcutAttrs(shortcut)} href={href} {...(external && { target: "_blank", rel: "noreferrer noopener" })} title={whole} aria-label={label} data-danger={kind === "danger" ? "" : undefined} data-main={kind === "primary" || kind === "finish" || kind === "choice" || solid ? "" : undefined} className={classes} onClick={onClick}>
        {inside}
      </a>
    );
  }
  return (
    <button
      {...shortcutAttrs(shortcut)}
      ref={ref}
      type={type}
      disabled={disabled}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      data-main={kind === "primary" || kind === "finish" || kind === "choice" || solid ? "" : undefined}
      data-words={kind === "primary" || kind === "finish" || kind === "choice" || solid ? undefined : ""}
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
