import type { MouseEvent, Ref } from "react";
import type { ReactNode } from "react";
import { type ButtonKind, type IconType } from "./Button.js";
import { CONTROL_H, useControlSize, type ControlSize } from "./controlSize.js";
import { tapPad } from "./tapGrow.js";
import { Icon } from "./Icon.js";
import { Spinner } from "./Spinner.js";

/** `xs` is 24px, for a button standing inside a line of text, and `compact` 32px, for a composer or a bar; under a finger their target grows to 44 without moving their neighbours. */
export type IconButtonSize = ControlSize | "xs" | "compact";

const KIND: Record<Exclude<ButtonKind, "finish"> | "bare", string> = {
  primary: "bg-act text-on-act hover:bg-act-hover active:bg-act-press disabled:bg-fill disabled:text-faint",
  secondary: "text-fg hover:bg-fill active:bg-fill-press disabled:text-faint",
  quiet: "text-muted hover:bg-fill hover:text-fg active:bg-fill-press disabled:opacity-40",
  danger: "text-danger hover:bg-fill active:bg-fill-press disabled:opacity-40",
  bare: "disabled:opacity-40",
};

const BOX: Record<IconButtonSize | "none", string> = {
  none: "",
  xs: `relative size-6 ${tapPad(24, true)}`,
  compact: `relative size-8 ${tapPad(32, true)}`,
  sm: `relative ${CONTROL_H.sm} w-8 ${tapPad(32, true)}`,
  md: `relative ${CONTROL_H.md} w-9 ${tapPad(36, true)}`,
};

/** One look for a button that is a glyph and for what must look like one; a screen uses `IconButton`. `bare` carries no ink, for a ground of its own. */
export function iconButtonClasses(kind: Exclude<ButtonKind, "finish"> | "bare", size: IconButtonSize | "none", _round = true): string {
  return `tap press inline-flex shrink-0 items-center justify-center aria-pressed:bg-raised aria-pressed:text-fg aria-expanded:bg-raised aria-expanded:text-fg rounded-full ${BOX[size]} ${KIND[kind]}`;
}

export const ICON_PX: Record<IconButtonSize, 14 | 16> = {
  xs: 14,
  compact: 16,
  sm: 16,
  md: 16,
};

/** A square with one glyph: the name is required, since the glyph is not one. */
export function IconButton({
  icon,
  label,
  kind = "quiet",
  size,
  round = false,
  busy = false,
  disabled = false,
  active,
  lit = false,
  expanded,
  haspopup,
  title,
  type = "button",
  onClick,
  ref,
}: {
  icon: IconType;
  label: string;
  kind?: Exclude<ButtonKind, "finish">;
  size?: IconButtonSize;
  round?: boolean;
  busy?: boolean;
  disabled?: boolean;
  /** Drawn as `aria-pressed`; leave out for a button that is not a toggle. */
  active?: boolean;
  /** Filled while a choice behind it narrows something, without claiming to be a toggle. */
  lit?: boolean;
  expanded?: boolean;
  haspopup?: "menu" | "listbox" | "dialog";
  title?: string;
  type?: "button" | "submit";
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  ref?: Ref<HTMLButtonElement>;
}): ReactNode {
  const line = useControlSize(size === "xs" || size === "compact" ? "md" : size);
  const box = size === "xs" || size === "compact" ? size : line;
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      data-main={kind === "primary" ? "" : undefined}
      aria-label={label}
      aria-pressed={active}
      aria-expanded={expanded}
      aria-haspopup={haspopup}
      title={title ?? label}
      onClick={busy ? undefined : onClick}
      className={`${iconButtonClasses(kind, box, round)} ${lit ? "bg-raised" : ""}`}
    >
      {busy ? <Spinner size={16} tone={kind === "primary" ? "on-act" : "live"} /> : <Icon as={icon} size={ICON_PX[box]} />}
    </button>
  );
}
