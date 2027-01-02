import { shortcutAttrs } from "./shortcut.js";
import type { MouseEvent, Ref } from "react";
import type { ReactNode } from "react";
import { type ButtonKind, type IconType } from "./Button.js";
import { useControlSize, type ControlSize } from "./controlSize.js";
import { tapPad } from "./tapGrow.js";
import { Icon } from "./Icon.js";
import { Spinner } from "./Spinner.js";

export type IconButtonSize = ControlSize | "xs" | "compact";

const KIND: Record<Exclude<ButtonKind, "finish" | "choice"> | "bare" | "remove", string> = {
  remove: "text-muted hover:bg-hover hover:text-danger focus-visible:bg-hover focus-visible:text-danger active:bg-chosen disabled:text-faint",
  primary: "bg-act text-on-act hover:bg-act-hover active:bg-act-press disabled:bg-fill disabled:text-faint",
  secondary: "text-fg hover:bg-hover active:bg-chosen disabled:text-faint",
  quiet: "text-muted hover:bg-hover hover:text-fg active:bg-chosen disabled:opacity-40",
  danger: "text-danger hover:bg-hover active:bg-chosen disabled:opacity-40",
  bare: "disabled:opacity-40",
};

const BOX: Record<IconButtonSize | "none", string> = {
  none: "",
  xs: `relative size-6 ${tapPad(24, true)}`,
  compact: `relative size-8 ${tapPad(32, true)}`,
  sm: `relative size-8 ${tapPad(32, true)}`,
  md: `relative size-9 ${tapPad(36, true)}`,
};

export function iconButtonClasses(kind: Exclude<ButtonKind, "finish" | "choice"> | "bare" | "remove", size: IconButtonSize | "none", _round = true): string {
  return `tap press inline-flex shrink-0 items-center justify-center aria-pressed:bg-chosen aria-pressed:text-fg aria-expanded:bg-chosen aria-expanded:text-fg rounded-full ${BOX[size]} ${KIND[kind]}`;
}

export const ICON_PX: Record<IconButtonSize, 14 | 16> = {
  xs: 14,
  compact: 16,
  sm: 16,
  md: 16,
};

export function IconButton({
  icon,
  label,
  kind = "quiet",
  size,
  round = false,
  flush = false,
  busy = false,
  disabled = false,
  active,
  lit = false,
  expanded,
  haspopup,
  title,
  shortcut,
  type = "button",
  onClick,
  autoFocus,
  ref,
  dots = false,
}: {
  icon: IconType;
  label: string;
  kind?: Exclude<ButtonKind, "finish" | "choice"> | "remove";
  size?: IconButtonSize;
  round?: boolean;
  flush?: boolean;
  busy?: boolean;
  disabled?: boolean;
  active?: boolean;
  lit?: boolean;
  expanded?: boolean;
  haspopup?: "menu" | "listbox" | "dialog";
  title?: string;
  shortcut?: string;
  type?: "button" | "submit";
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  autoFocus?: boolean;
  ref?: Ref<HTMLButtonElement>;
  dots?: boolean;
}): ReactNode {
  const line = useControlSize(size === "xs" || size === "compact" ? "md" : size);
  const box = size === "xs" || size === "compact" ? size : line;
  return (
    <button
      {...shortcutAttrs(shortcut)}
      ref={ref}
      type={type}
      disabled={disabled}
      data-dots={dots ? "" : undefined}
      autoFocus={autoFocus}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      data-main={kind === "primary" ? "" : undefined}
      aria-label={label}
      aria-pressed={active}
      aria-expanded={expanded}
      aria-haspopup={haspopup}
      title={title ?? label}
      onClick={busy ? undefined : onClick}
      className={`${iconButtonClasses(kind, box, round)} ${lit ? "bg-chosen!" : ""} ${flush ? "sm:pointer-fine:-right-[0.75rem]" : ""}`}
    >
      {busy ? <Spinner size={16} tone={kind === "primary" ? "on-act" : "live"} /> : <Icon as={icon} size={ICON_PX[box]} />}
    </button>
  );
}
