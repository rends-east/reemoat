import {
  useId,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type Ref,
} from "react";
import { AlertTriangle, Check, ChevronRight, MoreHorizontal } from "lucide-react";
import { buttonClasses, FIELD_LOOK, GROUP_ROW, SwitchTrack, iconButtonClasses, LegacyPick, Floating, MENU_MAX_PX, menuRow, TAP_GROW_Y, useListKeys, pillClasses, Spinner, type ButtonKind, type PickProps, shortcutAttrs } from "@reemoat/ui";
import { errorText } from "../http";
import { folderLabel, shortPath } from "../paths";
import type { OfflineReason, Reach } from "../reachState";
import {
  isParked,
  isTerminal,
  resumeStalled,
  waitingForDaemon,
  type ExitReason,
  type SessionSnapshot,
} from "../wire";
import { toast } from "./Toast";

export const SEND_BOX = "h-8 w-8 [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9";

export const COLUMN = "mx-auto w-full max-w-[45rem]";

export const FIELD = FIELD_LOOK;

export const CONTROL = "min-h-9";

export const LINK = "text-fg underline decoration-edge-strong decoration-1 underline-offset-2 hover:decoration-fg";

export const TRANSCRIPT_LINK = "text-link underline decoration-link/40 decoration-1 underline-offset-2 hover:decoration-link";

export function shortDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return "<1m";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}


export { shortPath };

export function sessionLabel(
  row: { snapshot: { title?: string | null; workspace: { requestedCwd: string; scratch?: boolean } } },
  roots: readonly string[] = [],
): string {
  const title = row.snapshot.title?.trim();
  if (title !== undefined && title.length > 0) return title;
  return workspaceLabel(row.snapshot.workspace, roots);
}

export function workspaceLabel(workspace: { requestedCwd: string; scratch?: boolean }, roots: readonly string[] = []): string {
  if (workspace.scratch === true) return NO_FOLDER;
  return folderLabel(workspace.requestedCwd, roots);
}

export const NO_FOLDER = "No folder";

export function nicknameLine(snapshot: { nickname?: string | null }): string | null {
  const name = snapshot.nickname;
  return typeof name === "string" && name.length > 0 ? `@${name}` : null;
}

export type StatusTone =
  | "blocked"
  | "running"
  | "starting"
  | "stopping"
  | "waiting"
  | "stalled"
  | "idle"
  | "ended"
  | "failed";

export function statusTone(
  session: Pick<SessionSnapshot, "status" | "exit" | "agentSessionId" | "resume">,
): StatusTone {
  if (!isTerminal(session.status)) {
    switch (session.status) {
      case "blocked":
        return "blocked";
      case "running":
        return "running";
      case "starting":
        return "starting";
      case "stopping":
        return "stopping";
      default:
        return "idle";
    }
  }
  if (isParked(session as SessionSnapshot)) return "idle";
  if (resumeStalled(session as SessionSnapshot)) return "stalled";
  if (waitingForDaemon(session as SessionSnapshot)) return "waiting";
  return session.status === "failed" ? "failed" : "ended";
}

export function Dot({ tone }: { tone: "on" | "pending" | "off" }): ReactNode {
  const style =
    tone === "on"
      ? "bg-fg"
      : tone === "pending"
        ? "border border-edge-strong bg-transparent animate-pulse"
        : "border border-edge-strong bg-transparent";
  return <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${style}`} />;
}

export { Badge, Spinner } from "@reemoat/ui";

const FACES = ["🧑", "👩", "👨", "🧔", "👱", "🧓", "🤠", "🦸", "🧙", "🧚", "👮", "👷"] as const;

export function personEmoji(name: string | null): string {
  const seed = name?.trim() ?? "";
  if (seed === "") return FACES[0];
  let total = 0;
  for (const ch of seed) total += ch.codePointAt(0) ?? 0;
  return FACES[total % FACES.length] ?? FACES[0];
}

export function Monogram({
  name,
  glyph,
  size = "sm",
  className = "",
}: {
  name: string | null;
  glyph?: string;
  size?: "sm" | "rail" | "row" | "md" | "lg";
  className?: string;
}): ReactNode {
  const letter = name === null ? "" : [...name.trim()][0]?.toUpperCase() ?? "";
  const box =
    size === "lg"
      ? "h-12 w-12 rounded-full text-xl"
      : size === "md"
        ? "h-10 w-10 rounded-full text-lg"
        : size === "row"
          ? "h-8 w-8 rounded-full text-base"
          : size === "rail"
            ? "h-8 w-8 rounded-md text-xs font-semibold"
            : "h-7 w-7 rounded-md text-2xs font-semibold";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center ${box} ${className}`}
    >
      {glyph ?? letter}
    </span>
  );
}

export const OFFLINE_TEXT: Record<NonNullable<OfflineReason>, string> = {
  no_route: "unreachable",
  no_token: "no token",
  not_enrolled: "not set up yet",
  cp_unreachable: "server unreachable",
  over_limit: "over the machine limit",
  owner_disabled: "its owner is disabled",
  no_machine_key: "needs a newer daemon",
  no_device_key: "re-key this device under Settings → Devices",
  machine_key_changed: "not answering on the key this device holds, and the server names another; see Settings → Machines",
  device_pending: "waiting for this device to be let in; its code is under Settings → Devices",
};

export function reachText(reach: Reach, reason: OfflineReason): string {
  if (reach === "online") return "online";
  if (reach === "probing") return "probing…";
  if (reach === "unknown") return "not checked yet";
  return reason === null ? "unreachable" : OFFLINE_TEXT[reason];
}

export function NotReachable({
  machine,
  tail = ".",
}: {
  machine: { name: string; reach: Reach; offlineReason: OfflineReason };
  tail?: ReactNode;
}): ReactNode {
  return (
    <>
      {machine.name} is not reachable right now — {reachText(machine.reach, machine.offlineReason)}
      {tail}
    </>
  );
}


export function resumeFailureText(
  code: string,
  message: string,
  agent: string,
  machine: string,
): string {
  switch (code) {
    case "no_agent_session_id":
      return "there is no agent conversation to reconnect to";
    case "resume_unsupported":
      return `${agent} cannot reattach to an earlier conversation`;
    case "agent_forgot_session":
      return `${agent} no longer has this conversation — the transcript here is intact`;
    case "workspace_missing":
      return "this session's folder is gone";
    case "workspace_unresponsive":
      return "this session's folder is not answering";
    case "agent_unavailable":
      return `${agent} is not installed on ${machine}`;
    case "agent_start_timeout":
      return `${agent} did not start in time`;
    case "agent_auth_required":
      return `${agent} is not signed in on ${machine}`;
    default:
      return message;
  }
}

export function resumeRetryable(code: string): boolean {
  return (
    code !== "no_agent_session_id" &&
    code !== "resume_unsupported" &&
    code !== "agent_forgot_session"
  );
}

export interface SessionNotice {
  tone: "quiet" | "warn";
  text: string;
  action: "reconnect" | "sign_in" | null;
}

const EXIT_TEXT: Partial<Record<ExitReason, string>> = {
  stopped: "you stopped this conversation",
  agent_exited: "the agent exited",
  start_failed: "the agent could not be started",
  start_timeout: "the agent did not start in time",
  agent_kill_failed: "the agent could not be stopped",
  parked: "the agent was released after a quiet spell",
};

export function exitText(reason: ExitReason): string {
  return EXIT_TEXT[reason] ?? `ended: ${reason}`;
}

export function sessionNotice(
  session: SessionSnapshot,
  agent: string,
  machineName: string,
): SessionNotice | null {
  if (session.exit === null) return null;
  if (isParked(session)) return null;
  if (resumeStalled(session)) {
    const error = session.resume?.error;
    const code = error?.code ?? "no_agent_session_id";
    return {
      tone: "warn",
      text: `could not reconnect the agent — ${resumeFailureText(code, error?.message ?? "", agent, machineName)}`,
      action:
        code === "agent_auth_required" ? "sign_in" : resumeRetryable(code) ? "reconnect" : null,
    };
  }
  if (waitingForDaemon(session)) {
    const deferred =
      session.resume?.state === "waiting" && session.resume.attempts === 0 && session.resume.error?.code === "agent_unavailable";
    return {
      tone: "quiet",
      text: deferred
        ? `${resumeFailureText("agent_unavailable", "", agent, machineName)} — waiting for it to be installed`
        : session.resume?.state === "running"
          ? "reconnecting the agent…"
          : "the daemon restarted — reconnecting the agent",
      action: null,
    };
  }
  if (session.exit.reason === "agent_signed_out") {
    return {
      tone: "quiet",
      text: `${agent} could not authenticate on ${machineName}, so this conversation stopped.`,
      action: "reconnect",
    };
  }
  const detail = session.exit.detail === null ? "" : ` — ${session.exit.detail}`;
  const orphan = session.exit.agentConfirmedDead ? "" : " (agent not confirmed dead)";
  return { tone: "quiet", text: `${exitText(session.exit.reason)}${detail}${orphan}`, action: null };
}

export function Empty({
  children,
  failed = false,
  action,
}: {
  children: ReactNode;
  failed?: boolean;
  action?: ReactNode;
}): ReactNode {
  if (!failed && action === undefined) {
    return <p className="px-4 py-6 text-center text-sm text-muted">{children}</p>;
  }
  return (
    <div role={failed ? "status" : undefined} className="px-4 py-6">
      <p
        className={
          failed
            ?
              "flex items-start justify-center gap-1.5 text-sm text-fg"
            : "text-center text-sm text-muted"
        }
      >
        {failed && (
          <Icon as={AlertTriangle} size={14} className="mt-0.5 text-muted" />
        )}
        <span>{children}</span>
      </p>
      {action !== undefined && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  );
}

export function Skeleton({ rows = 3 }: { rows?: number }): ReactNode {
  return (
    <div aria-hidden="true" className="skeleton-late">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-2 px-4 py-3.5">
          <div className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-edge" />
          <div className="min-w-0 flex-1">
            <div className="h-3 w-1/3 animate-pulse rounded-sm bg-edge" />
            <div className="mt-1.5 h-2.5 w-2/3 animate-pulse rounded-sm bg-raised" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SkeletonRow({ tall = false }: { tall?: boolean } = {}): ReactNode {
  return (
    <div aria-busy="true" className={`skeleton-late flex ${tall ? "min-h-14" : "min-h-11"} items-center px-4`}>
      <div aria-hidden="true" className="h-3 w-1/3 animate-pulse rounded-sm bg-raised" />
    </div>
  );
}

export type ButtonTone = "primary" | "finish" | "plain" | "destructive" | "ghost";

const KIND: Record<ButtonTone, ButtonKind> = { primary: "primary", finish: "finish", plain: "secondary", destructive: "danger", ghost: "quiet" };

export type ButtonSize = "sm" | "md";

export function Button({
  children,
  onClick,
  tone = "plain",
  size = "md",
  disabled = false,
  type = "button",
  title,
  shortcut,
  className = "",
  ariaLabel,
  autoFocus,
}: {
  children: ReactNode;
  onClick?: () => void;
  tone?: ButtonTone;
  size?: ButtonSize;
  disabled?: boolean;
  type?: "button" | "submit";
  title?: string;
  shortcut?: string;
  className?: string;
  ariaLabel?: string;
  autoFocus?: boolean;
}): ReactNode {
  return (
    <button
      {...shortcutAttrs(shortcut)}
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={ariaLabel}
      autoFocus={autoFocus}
      data-main={tone === "primary" || tone === "finish" ? "" : undefined}
      data-words={tone === "primary" || tone === "finish" ? undefined : ""}
      data-danger={tone === "destructive" ? "" : undefined}
      className={`${buttonClasses(KIND[tone], size)} ${className}`}
    >
      {children}
    </button>
  );
}

export function DangerButton({
  icon,
  children,
  onClick,
  size = "md",
  disabled = false,
  title,
  className = "",
  ariaLabel,
}: {
  icon: DangerIcon;
  children: ReactNode;
  onClick?: () => void;
  size?: ButtonSize;
  disabled?: boolean;
  title?: string;
  className?: string;
  ariaLabel?: string;
}): ReactNode {
  return (
    <Button tone="destructive" size={size} onClick={onClick} disabled={disabled} title={title} className={className} ariaLabel={ariaLabel}>
      <Icon as={icon} size={13} />
      {children}
    </Button>
  );
}

export type DangerIcon = ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;

export type TwoStepAct =
  | { label: string; danger: true; icon: DangerIcon; ariaLabel?: string }
  | { label: string; danger?: false; icon?: undefined; ariaLabel?: string };

export function twoStepAct(
  outcome: Promise<unknown> | void,
  hooks: { setBusy: (busy: boolean) => void; disarm: () => void; fail: (cause: unknown) => void },
): void {
  if (outcome === undefined) {
    hooks.disarm();
    return;
  }
  hooks.setBusy(true);
  void outcome.then(
    () => {
      hooks.setBusy(false);
      hooks.disarm();
    },
    (cause: unknown) => {
      hooks.setBusy(false);
      hooks.fail(cause);
    },
  );
}

export const TWO_STEP_BOX = "flex flex-wrap items-center gap-2";

export function TwoStep({
  armed,
  onArm,
  question,
  consequence,
  act,
  onAct,
  onFailure,
  disabled = false,
  rest,
  size = "sm",
  align,
  lead,
  className = "",
}: {
  armed: boolean;
  onArm: (next: boolean) => void;
  question: ReactNode;
  consequence?: ReactNode;
  act: TwoStepAct;
  onAct: () => Promise<unknown> | void;
  onFailure?: (cause: unknown) => void;
  disabled?: boolean;
  rest?: ReactNode;
  size?: ButtonSize;
  align?: "end" | "center";
  lead?: ReactNode;
  className?: string;
}): ReactNode {
  const [busy, setBusy] = useState(false);
  const run = (): void =>
    twoStepAct(onAct(), {
      setBusy,
      disarm: () => onArm(false),
      fail: onFailure ?? ((cause) => toast("error", errorText(cause))),
    });
  const label = busy ? <Spinner /> : act.label;
  return (
    <div className={`${TWO_STEP_BOX} ${align === "center" ? "justify-center" : ""} ${className}`}>
      {lead}
      {armed ? (
        <>
          <span
            className={`min-w-0 text-xs text-fg ${
              align === "center" ? "basis-full text-center" : align === "end" ? "flex-1" : ""
            }`}
          >
            {question}
            {consequence !== undefined && <span className="block text-muted">{consequence}</span>}
          </span>
          {act.danger === true ? (
            <DangerButton icon={act.icon} size={size} disabled={busy || disabled} onClick={run} ariaLabel={act.ariaLabel}>
              {label}
            </DangerButton>
          ) : (
            <Button tone="plain" size={size} disabled={busy || disabled} onClick={run} ariaLabel={act.ariaLabel}>
              {label}
            </Button>
          )}
          <Button size={size} disabled={busy} onClick={() => onArm(false)}>
            Cancel
          </Button>
        </>
      ) : (
        rest
      )}
    </div>
  );
}

export const SHEET_PANEL =
  "pb-safe animate-sheet sm:animate-rise relative flex h-[92dvh] min-h-0 w-full flex-col overflow-hidden rounded-t-2xl border-t border-edge bg-surface shadow-2xl sm:h-[min(44rem,88dvh)] sm:max-w-2xl sm:rounded-2xl sm:border sm:pb-0";
export const SHEET_HEAD =
  "flex h-12 shrink-0 items-center gap-2 border-b border-edge px-4 sm:h-11";
export const SHEET_BODY = "flex min-h-0 flex-1 flex-col overflow-hidden bg-surface";
export const SHEET_FOOT = "flex shrink-0 flex-col gap-4 px-4 pb-4";

export const SHEET_SCREEN = "flex min-h-0 flex-1 flex-col";
const SEND_BUTTON = `relative ${SEND_BOX} [@media(pointer:coarse)]:[&_svg]:size-4 ${TAP_GROW_Y}`;

const ICON_SIZE = { sm: "xs", chip: "compact", nav: "compact", lg: "md", bar: "md" } as const;

const ICON_KIND = { ghost: "quiet", primary: "primary", plain: "secondary", destructive: "danger", viewer: "bare" } as const;

export function IconButton({
  icon,
  label,
  onClick,
  tone = "ghost",
  size,
  shape = "square",
  disabled = false,
  active,
  expanded,
  haspopup,
  title,
  shortcut,
  type = "button",
  className = "",
  ref,
}: {
  icon: ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;
  label: string;
  onClick?: () => void;
  tone?: keyof typeof ICON_KIND;
  size: "sm" | "chip" | "send" | "nav" | "lg" | "bar";
  shape?: "square" | "round";
  disabled?: boolean;
  active?: boolean;
  expanded?: boolean;
  haspopup?: "menu" | "listbox" | "dialog";
  title?: string;
  shortcut?: string;
  type?: "button" | "submit";
  className?: string;
  ref?: Ref<HTMLButtonElement>;
}): ReactNode {
  const box = size === "send" ? SEND_BUTTON : "";
  const classes =
    size === "send"
      ? `${iconButtonClasses(ICON_KIND[tone], "none", shape === "round")} ${box}`
      : iconButtonClasses(ICON_KIND[tone], ICON_SIZE[size], shape === "round");
  return (
    <button
      {...shortcutAttrs(shortcut)}
      ref={ref}
      type={type}
      onClick={onClick}
      disabled={disabled}
      data-main={tone === "primary" ? "" : undefined}
      aria-label={label}
      aria-pressed={active}
      aria-expanded={expanded}
      aria-haspopup={haspopup}
      title={title ?? label}
      className={`${classes} disabled:pointer-events-none ${tone === "viewer" ? "text-on-viewer hover:bg-on-viewer/15" : ""} ${className}`}
    >
      <Icon as={icon} size={size === "send" || size === "chip" || size === "sm" ? 14 : size === "bar" ? 20 : 16} />
    </button>
  );
}

export function Icon({
  as: Component,
  size = 14,
  className = "",
}: {
  as: ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;
  size?: number;
  className?: string;
}): ReactNode {
  return <Component size={size} className={`shrink-0 ${className}`} aria-hidden={true} />;
}

export function Disclosure({
  label,
  children,
  first,
  defaultOpen = false,
}: {
  label: ReactNode;
  children: ReactNode;
  first: boolean;
  defaultOpen?: boolean;
}): ReactNode {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className={first ? "" : "mt-2"}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={id}
        className="tap flex w-full items-center gap-1.5 text-left text-xs text-muted hover:text-fg"
      >
        <Icon
          as={ChevronRight}
          size={13}
          className={`shrink-0 text-faint transition-transform ${open ? "rotate-90" : ""}`}
        />
        <span className="text-fg">{label}</span>
      </button>
      <div
        id={id}
        inert={!open}
        className={`grid transition-[grid-template-rows] duration-200 ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
      >
        <div className="overflow-hidden">
          <div className="pb-1">{children}</div>
        </div>
      </div>
    </div>
  );
}

export {
  GROUP_ROW,
  MENU_BOX,
  MENU_HEADING,
  MENU_MAX_PX,
  TAP_GROW_Y,
  menuRow,
  menuSpot,
  useListKeys,
} from "@reemoat/ui";
export type { DropdownItem } from "@reemoat/ui";

export function Dropdown<T extends string>({ className = "", ...rest }: PickProps<T> & { className?: string }): ReactNode {
  return <LegacyPick {...rest} legacyClass={className} />;
}
export const SETTINGS_HEADING = "text-2xs font-semibold tracking-wider text-muted uppercase";
export const SETTINGS_SECTION = "mt-8 border-t border-edge pt-5";

export const tabPill = pillClasses;

export function RailRow({
  title,
  icon,
  active,
  onClick,
}: {
  title: string;
  icon?: ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;
  active: boolean;
  onClick: () => void;
}): ReactNode {
  return (
    <button
      onClick={onClick}
      className={`tap press flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 py-3 text-left ${
        active ? "bg-chosen" : "hover:bg-hover"
      }`}
    >
      {icon !== undefined && <Icon as={icon} size={16} className="text-muted" />}
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{title}</span>
    </button>
  );
}

export function ChoiceRow({
  glyph,
  title,
  placeholder = false,
  subline = null,
  trailing,
  selected,
  disabled = false,
  onClick,
}: {
  glyph?: ReactNode;
  title: string;
  placeholder?: boolean;
  subline?: string | null;
  trailing?: ReactNode;
  selected?: boolean;
  disabled?: boolean;
  onClick: () => void;
}): ReactNode {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={selected}
      className={`tap ${GROUP_ROW} ${selected === true ? "bg-chosen" : disabled ? "" : "hover:bg-hover"}`}
    >
      {glyph !== undefined && (
        <span className={`shrink-0 ${disabled ? "text-faint" : "text-muted"}`}>{glyph}</span>
      )}
      <span className="min-w-0 flex-1">
        <span
          className={`block truncate text-sm ${selected === true ? "font-medium" : ""} ${
            disabled || placeholder ? "text-muted" : ""
          }`}
        >
          {title}
        </span>
        {subline !== null && subline.length > 0 && (
          <span className="block text-2xs text-faint">{subline}</span>
        )}
      </span>
      {trailing}
      {selected !== undefined && (
        <span className="inline-flex w-4 shrink-0 justify-center text-fg">
          {selected && <Icon as={Check} size={14} />}
        </span>
      )}
    </button>
  );
}

export const SwitchKnob = SwitchTrack;

export function SwitchRow({
  title,
  subline = null,
  on,
  busy = false,
  disabled = false,
  onToggle,
}: {
  title: string;
  subline?: string | null;
  on: boolean;
  busy?: boolean;
  disabled?: boolean;
  onToggle: () => void;
}): ReactNode {
  const still = busy || disabled;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-busy={busy || undefined}
      disabled={still}
      onClick={onToggle}
      className={`tap ${GROUP_ROW} ${still ? "" : "hover:bg-hover"}`}
    >
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-sm ${disabled ? "text-muted" : ""}`}>{title}</span>
        {subline !== null && subline.length > 0 && (
          <span className="block text-2xs text-faint">{subline}</span>
        )}
      </span>
      {busy && <Spinner />}
      <SwitchKnob on={on} />
    </button>
  );
}

export function RowAction({
  label,
  onClick,
  danger = false,
  disabled = false,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}): ReactNode {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
      className={`${menuRow("center")} disabled:text-muted ${
        danger ? "text-danger hover:bg-danger/10" : "text-fg hover:bg-hover"
      }`}
    >
      {label}
    </button>
  );
}

export function Menu({
  trigger,
  children,
  align = "left",
  tall = false,
  className = "",
  panelClassName = "",
}: {
  trigger: (open: boolean, toggle: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "left" | "right";
  tall?: boolean;
  className?: string;
  panelClassName?: string;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const { initialFocus, onKeyDown } = useListKeys();
  const [anchor] = useState(() => ({
    get current(): Element | null {
      return boxRef.current?.querySelector("button") ?? boxRef.current;
    },
  }));

  return (
    <div ref={boxRef} className={className}>
      {trigger(open, () => setOpen(!open))}
      {open && (
        <Floating
          anchor={anchor}
          role="menu"
          label=""
          align={align}
          cap={tall ? undefined : MENU_MAX_PX}
          sizing={`min-w-48 max-w-[calc(100vw-2rem)] border border-edge ${panelClassName || "w-max"}`}
          onClose={() => setOpen(false)}
          onKeyDown={onKeyDown}
          initialFocus={initialFocus}
        >
          {children(() => setOpen(false))}
        </Floating>
      )}
    </div>
  );
}

export function RowMenu({
  label,
  children,
}: {
  label: string;
  children: (close: () => void) => ReactNode;
}): ReactNode {
  return (
    <Menu
      align="right"
      panelClassName="w-56"
      className="shrink-0"
      trigger={(open, toggle) => <IconButton icon={MoreHorizontal} label={label} size="lg" expanded={open} haspopup="menu" onClick={toggle} />}
    >
      {children}
    </Menu>
  );
}
