import type { ComponentType, ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { CONTROL, GROUP_ROW, Icon, SETTINGS_HEADING, Spinner } from "../bits";

type Glyph = ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;

const ROW = GROUP_ROW;

export const TABLE = "w-full text-sm";
export const TH = `px-4 py-2 text-left ${SETTINGS_HEADING}`;
export const TD = "px-4 py-2 align-middle";

export function Group({
  title,
  count,
  action,
  footer,
  error = null,
  still = false,
  unboxed = false,
  fit = false,
  children,
}: {
  title?: string;
  count?: string;
  action?: ReactNode;
  footer?: ReactNode;
  error?: ReactNode;
  still?: boolean;
  unboxed?: boolean;
  fit?: boolean;
  children: ReactNode;
}): ReactNode {
  return (
    <section className="mt-6 first:mt-0">
      {(title !== undefined || action !== undefined) && (
        <div className="mb-2 flex min-h-6 items-center gap-2 px-4">
          {title !== undefined && <h3 className={SETTINGS_HEADING}>{title}</h3>}
          {count !== undefined && <span className="text-2xs text-faint">{count}</span>}
          {action !== undefined && <span className="ml-auto flex items-center">{action}</span>}
        </div>
      )}
      {unboxed ? (
        children
      ) : (
        <div data-ground="" className={`divide-y divide-edge rounded-lg border ${still ? "border-edge" : "border-edge-strong"} ${fit ? "w-fit max-w-full" : ""}`}>
          {children}
        </div>
      )}
      {error !== null && <div className="mt-2 px-4 text-xs text-danger">{error}</div>}
      {footer !== undefined && <p className="mt-2 px-4 text-xs text-muted">{footer}</p>}
    </section>
  );
}

function RowText({
  title,
  subline,
  detail,
  muted,
}: {
  title: ReactNode;
  subline?: ReactNode;
  detail?: ReactNode;
  muted?: boolean;
}): ReactNode {
  return (
    <span className="min-w-[40%] flex-1">
      <span className={`block truncate text-sm ${muted === true ? "text-muted" : ""}`}>{title}</span>
      {subline !== undefined && subline !== null && <span className="block truncate text-2xs text-faint">{subline}</span>}
      {detail !== undefined && detail !== null && <span className="block truncate text-2xs text-faint">{detail}</span>}
    </span>
  );
}

export function LinkRow({
  title,
  value,
  subline,
  detail,
  glyph,
  badge,
  disabled = false,
  onClick,
}: {
  title: ReactNode;
  value?: ReactNode;
  subline?: ReactNode;
  detail?: ReactNode;
  glyph?: ReactNode;
  badge?: ReactNode;
  disabled?: boolean;
  onClick: () => void;
}): ReactNode {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className={`${ROW} tap ${disabled ? "" : "hover:bg-hover"}`}>
      {glyph}
      <RowText title={title} subline={subline} detail={detail} muted={disabled} />
      {badge}
      {value !== undefined && value !== null && <span className="min-w-0 max-w-[55%] truncate text-sm text-muted">{value}</span>}
      <Icon as={ChevronRight} size={16} className="text-faint" />
    </button>
  );
}

export function ValueRow({
  title,
  value,
  subline,
  mono = false,
  badge,
}: {
  title: ReactNode;
  value?: ReactNode;
  subline?: ReactNode;
  mono?: boolean;
  badge?: ReactNode;
}): ReactNode {
  return (
    <div className={ROW}>
      <RowText title={title} subline={subline} />
      {badge}
      {value !== undefined && value !== null && (
        <span className={`min-w-0 max-w-[60%] truncate text-muted ${mono ? "font-mono text-2xs" : "text-sm"}`}>{value}</span>
      )}
    </div>
  );
}

export function ActionRow({
  title,
  subline,
  glyph,
  tone = "plain",
  busy = false,
  disabled = false,
  onClick,
}: {
  title: ReactNode;
  subline?: ReactNode;
  glyph: Glyph;
  tone?: "plain" | "danger";
  busy?: boolean;
  disabled?: boolean;
  onClick: () => void;
}): ReactNode {
  const still = busy || disabled;
  const ink = tone === "danger" ? "text-danger" : "";
  const hover = still ? "" : tone === "danger" ? "hover:bg-danger/10" : "hover:bg-hover";
  return (
    <button type="button" disabled={still} aria-busy={busy || undefined} onClick={onClick} className={`${ROW} tap ${ink} ${hover}`}>
      <RowText title={title} subline={subline} muted={disabled} />
      {busy ? <Spinner /> : <Icon as={glyph} size={16} className={disabled ? "text-faint" : tone === "danger" ? "" : "text-muted"} />}
    </button>
  );
}

export function DangerRow({
  label,
  icon,
  disabled = false,
  whole = false,
  onClick,
}: {
  label: string;
  icon: Glyph;
  disabled?: boolean;
  whole?: boolean;
  onClick: () => void;
}): ReactNode {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`tap items-center gap-2 text-sm font-medium text-danger hover:bg-danger/10 disabled:text-faint ${
        whole ? "flex min-h-12 rounded-lg px-4" : `-mx-2 inline-flex ${CONTROL} rounded-md px-2`
      }`}
    >
      <Icon as={icon} size={16} />
      {label}
    </button>
  );
}

export const TWO_STEP_ROW = "min-h-11 px-4 py-1.5";

export function EmptyRow({ children, action }: { children: ReactNode; action?: ReactNode }): ReactNode {
  return (
    <div className={ROW}>
      <span className="min-w-0 flex-1 text-sm text-muted">{children}</span>
      {action}
    </div>
  );
}
