import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type Ref,
} from "react";
import { AlertTriangle, Check, ChevronRight, MoreHorizontal } from "lucide-react";
import { buttonClasses, FIELD_LOOK, GROUP_ROW, SwitchTrack, iconButtonClasses, LegacyPick, MENU_PANEL, menuPlacement, menuRow, TAP_GROW_Y, useListKeys, pillClasses, Spinner, type ButtonKind, type PickProps } from "@reemoat/ui";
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
import { useDismissible } from "./overlay";
// Toast.tsx imports Icon from here; the cycle is benign because each side reads the other only inside function bodies.
import { toast } from "./Toast";

/** The composer's Send slot, every occupant and the cell: 32px under a mouse, 36 under a thumb (Q3.654). */
export const SEND_BOX = "h-8 w-8 [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9";

export const COLUMN = "mx-auto w-full max-w-[45rem]";

/** The kit's field look at a height of its own: 36px under a mouse, 44 under a finger. */
export const FIELD = FIELD_LOOK;

// Never compose FIELD with a vertical padding: equal-specificity utilities race by stylesheet order, so state a min height instead.

/** FIELD's height, shared by every dropdown trigger and popover row: 36px under a mouse, 44px under a finger. */
export const CONTROL = "min-h-9";

export const LINK = "text-fg underline decoration-edge-strong decoration-1 underline-offset-2 hover:decoration-fg";

/** A link in what an agent wrote: blue, as a link is everywhere else, and only there; the app's own links stay LINK (Q3.691). */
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

/** The session's name, else its folder; plain text, never rendered through Markdown. */
export function sessionLabel(
  row: { snapshot: { title?: string | null; workspace: { requestedCwd: string; scratch?: boolean } } },
  // folderLabel, not displayCwd: SessionLine compares this with its subline to avoid drawing one folder twice.
  roots: readonly string[] = [],
): string {
  const title = row.snapshot.title?.trim();
  if (title !== undefined && title.length > 0) return title;
  return workspaceLabel(row.snapshot.workspace, roots);
}

/** What a session's folder is called: a chat with no folder says so, never its tmp path (Q3.751). */
export function workspaceLabel(workspace: { requestedCwd: string; scratch?: boolean }, roots: readonly string[] = []): string {
  if (workspace.scratch === true) return NO_FOLDER;
  return folderLabel(workspace.requestedCwd, roots);
}

export const NO_FOLDER = "No folder";

/** `@mira`, drawn under what the session is about rather than instead of it; null from a daemon older than nicknames. Q3.677. */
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
  // A parked agent reads as idle, never ended; this must run before the terminal arms below.
  if (isParked(session as SessionSnapshot)) return "idle";
  if (resumeStalled(session as SessionSnapshot)) return "stalled";
  if (waitingForDaemon(session as SessionSnapshot)) return "waiting";
  return session.status === "failed" ? "failed" : "ended";
}

/** Three tones only, so StreamDot draws a first connect and a backoff retry alike as pending. */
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

// Derived from the name, never random, and every entry is a single code point (no joiners or variation selectors).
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

/** Every OfflineReason member has an entry, and each names a different thing to do. */
export const OFFLINE_TEXT: Record<NonNullable<OfflineReason>, string> = {
  no_route: "unreachable",
  no_token: "no token",
  not_enrolled: "not set up yet",
  cp_unreachable: "server unreachable",
  over_limit: "over the machine limit",
  owner_disabled: "its owner is disabled",
  no_machine_key: "needs a newer daemon",
  // About this device, not the row's machine: only a keyless shell reaches it, and Re-key under Devices clears it.
  no_device_key: "re-key this device under Settings → Devices",
  // The first is compared under the machine's own settings, the second let in from another device by the code this one shows.
  machine_key_changed: "not answering on the key this device holds, and the server names another; see Settings → Machines",
  device_pending: "waiting for this device to be let in; its code is under Settings → Devices",
};

/** A phrase for inside a sentence, so unknown reads as words, never a bare ellipsis. */
export function reachText(reach: Reach, reason: OfflineReason): string {
  if (reach === "online") return "online";
  if (reach === "probing") return "probing…";
  if (reach === "unknown") return "not checked yet";
  return reason === null ? "unreachable" : OFFLINE_TEXT[reason];
}

/** The one place the "not reachable" sentence is composed; webcheck's REACH_SCREENS are the screens that mount it. */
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

/** False only for codes a retry can never fix; workspace_missing stays retryable because the folder can be put back. */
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

// agent_signed_out and the daemon exit reasons are answered before this table; an unknown reason is drawn as itself.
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
  // A parked session draws no notice; without this it would fall through to the exit-text catch-all.
  if (isParked(session)) return null;
  if (resumeStalled(session)) {
    const error = session.resume?.error;
    const code = error?.code ?? "no_agent_session_id";
    // The only place "sign in" is earned: the daemon tried to resume and was refused.
    return {
      tone: "warn",
      text: `could not reconnect the agent — ${resumeFailureText(code, error?.message ?? "", agent, machineName)}`,
      action:
        code === "agent_auth_required" ? "sign_in" : resumeRetryable(code) ? "reconnect" : null,
    };
  }
  if (waitingForDaemon(session)) {
    // A deferred wait (no CLI yet, no attempt spent) shows the short reason, never the daemon's message.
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
  // The exit is history, not a live login state, so the remedy is Reconnect rather than Sign in.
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

/** Absence against failure: only a failure is a live region and carries the warning glyph. */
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
    <div aria-hidden="true">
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

/** Exactly one row and no count, since these lists usually hold zero or one item (Q3.548). */
export function SkeletonRow({ tall = false }: { tall?: boolean } = {}): ReactNode {
  return (
    <div aria-busy="true" className={`flex ${tall ? "min-h-14" : "min-h-11"} items-center px-4`}>
      <div aria-hidden="true" className="h-3 w-1/3 animate-pulse rounded-sm bg-raised" />
    </div>
  );
}

export type ButtonTone = "primary" | "finish" | "plain" | "destructive" | "ghost";

/** The old four names, in the kit's. */
const KIND: Record<ButtonTone, ButtonKind> = { primary: "primary", finish: "finish", plain: "secondary", destructive: "danger", ghost: "quiet" };

/** The old small is the kit's `sm`, 32px with 13px text; the old default is `md`, 36 (it was 44). */
export type ButtonSize = "sm" | "md";

/** Stands behind the kit's `Button`: the look is one (`buttonClasses`), and the class is what a screen has not yet moved off. */
export function Button({
  children,
  onClick,
  tone = "plain",
  size = "md",
  disabled = false,
  type = "button",
  title,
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
  className?: string;
  ariaLabel?: string;
  /** For ChooseServer, whose locked field cannot take focus. */
  autoFocus?: boolean;
}): ReactNode {
  return (
    <button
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

/** The only door to the destructive tone; its required glyph is what identifies it. */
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

/** danger requires the glyph as a union, so a missing icon is a compile error. */
export type TwoStepAct =
  | { label: string; danger: true; icon: DangerIcon; ariaLabel?: string }
  | { label: string; danger?: false; icon?: undefined; ariaLabel?: string };

/** A promise keeps the question open until it resolves and leaves it standing on rejection; void closes it on the tap. */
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

/** Exported for MachineLimitPanel, which draws the box itself (Q3.552). */
export const TWO_STEP_BOX = "flex flex-wrap items-center gap-2";

/**
 * One box in both arms, the act then Cancel, and Cancel never filled; busy is owned here for a promise-returning act (Q3.218, Q3.552).
 * Arming is controlled by the caller because the flag is per row on a polled list.
 */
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

// A fixed height rather than a max height, so a pop-up never resizes between screens; layering lives in overlay.ts.
export const SHEET_PANEL =
  "pb-safe animate-sheet sm:animate-rise relative flex h-[92dvh] min-h-0 w-full flex-col overflow-hidden rounded-t-2xl border-t border-edge bg-surface shadow-2xl sm:h-[min(44rem,88dvh)] sm:max-w-2xl sm:rounded-2xl sm:border sm:pb-0";
export const SHEET_HEAD =
  "flex min-h-14 shrink-0 items-center gap-2 border-b border-edge px-4 sm:px-6";
/** Must be a flex column that clips, never scrolls or pads, and paints its own ground for the section slide (Q3.553). */
export const SHEET_BODY = "flex min-h-0 flex-1 flex-col overflow-hidden bg-surface";
/** The main act across the column, then the line of words under it: no line above, 16 between, 16 at the sides and the foot. */
export const SHEET_FOOT = "flex shrink-0 flex-col gap-4 px-4 pb-4 sm:px-6 sm:pb-6";

/** A screen's action bar goes inside the body, not in Sheet's footer, so the body is one height on every screen (Q3.472). */
export const SHEET_SCREEN = "flex min-h-0 flex-1 flex-col";
/** The composer's Send slot is the one exception, named: its own 32px square, round, 36 under a thumb (Q3.654). */
const SEND_BUTTON = `relative ${SEND_BOX} [@media(pointer:coarse)]:[&_svg]:size-4 ${TAP_GROW_Y}`;

/** The old sizes in the kit's: a 24px mark in text, 32 (a 44 target under a finger, no larger box) for a row's, bar's or composer's button, 36 for a whole one. */
const ICON_SIZE = { sm: "xs", chip: "compact", nav: "compact", lg: "md", bar: "md" } as const;

const ICON_KIND = { ghost: "quiet", primary: "primary", plain: "secondary", destructive: "danger", viewer: "bare" } as const;

/** Stands behind the kit's `IconButton`: one look (`iconButtonClasses`), the class is what a screen has not yet moved off. */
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
  /** Renders as `aria-pressed`. Omit for buttons that are not a toggle. */
  active?: boolean;
  expanded?: boolean;
  haspopup?: "menu" | "listbox" | "dialog";
  title?: string;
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

/**
 * A button with a grid-rows transition rather than details, so React owns the open state and the height can animate;
 * inert keeps a closed fold out of the tab order.
 */
export function Disclosure({
  label,
  children,
  first,
  defaultOpen = false,
}: {
  label: ReactNode;
  children: ReactNode;
  first: boolean;
  /** Read once at mount; the fold is uncontrolled after that. */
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
  MENU_PANEL,
  TAP_GROW_Y,
  menuPlacement,
  menuRow,
  menuSpot,
  useListKeys,
} from "@reemoat/ui";
export type { DropdownItem } from "@reemoat/ui";

/** The old call: its class says where it stands. */
export function Dropdown<T extends string>({ className = "", ...rest }: PickProps<T> & { className?: string }): ReactNode {
  return <LegacyPick {...rest} legacyClass={className} />;
}
/** The first section on a screen takes this alone; later ones add SETTINGS_SECTION. */
export const SETTINGS_HEADING = "text-2xs font-semibold tracking-wider text-muted uppercase";
export const SETTINGS_SECTION = "mt-8 border-t border-edge pt-5";

export const tabPill = pillClasses;

/** The sm rail's row: a pane beside it changes, so there is no chevron, which would promise a deeper screen. */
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
        active ? "bg-raised" : "hover:bg-raised/50"
      }`}
    >
      {icon !== undefined && <Icon as={icon} size={16} className="text-muted" />}
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{title}</span>
    </button>
  );
}

/** Pick one inside a Group: no border in either state; a disabled row dims its title and glyph, never the subline, which carries the refusal. */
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
  /** Omit where nothing is being chosen: no aria-pressed and no check slot. */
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
      // Hover is granted by state, since hover still matches a disabled button.
      className={`tap ${GROUP_ROW} ${selected === true ? "bg-raised" : disabled ? "" : "hover:bg-raised"}`}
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

/**
 * A settings row that is a switch, inside a Group. It draws what the server last answered and never the press: `busy` holds
 * it while the write is out, so a switch waiting on a server reads as waiting rather than as flipped (Q3.220, Q3.675).
 */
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
      className={`tap ${GROUP_ROW} ${still ? "" : "hover:bg-raised"}`}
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

/** Opens the two-step confirmation and never performs the act; danger is a tone here, not a DangerButton. */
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
        danger ? "text-danger hover:bg-danger/10" : "text-fg hover:bg-raised"
      }`}
    >
      {label}
    </button>
  );
}

/** A panel anchored to its trigger: absolute and never portalled, so no ancestor between trigger and scroller may clip. */
export function Menu({
  trigger,
  children,
  placement = "down",
  align = "left",
  className = "",
  panelClassName = "",
}: {
  trigger: (open: boolean, toggle: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
  placement?: "up" | "down";
  align?: "left" | "right";
  className?: string;
  panelClassName?: string;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const { panelRef, onKeyDown } = useListKeys(open, boxRef);

  useDismissible("menu", () => setOpen(false), open);

  useEffect(() => {
    if (!open) return;
    // `pointerdown` and never `blur`: the menu is made of buttons, and blur fires
    // before the click that chose one lands.
    const close = (event: Event): void => {
      if (boxRef.current?.contains(event.target as Node) !== true) setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);

  return (
    <div ref={boxRef} className={`relative ${className}`}>
      {trigger(open, () => setOpen(!open))}
      {open && (
        <div
          ref={panelRef}
          onKeyDown={onKeyDown}
          tabIndex={-1}
          role="menu"
          className={`absolute ${MENU_PANEL} max-w-[calc(100vw-2rem)] ${
            placement === "up" ? "bottom-full mb-1" : "top-full mt-1"
          } ${align === "right" ? "right-0" : "left-0"} ${panelClassName}`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/** The one kebab a settings row carries: 44px, named for its subject, its direction measured at the tap. */
export function RowMenu({
  label,
  children,
}: {
  label: string;
  children: (close: () => void) => ReactNode;
}): ReactNode {
  const [placement, setPlacement] = useState<"up" | "down">("down");
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  return (
    <Menu
      align="right"
      placement={placement}
      panelClassName="w-56"
      className="shrink-0"
      trigger={(open, toggle) => (
        <IconButton
          ref={triggerRef}
          icon={MoreHorizontal}
          label={label}
          size="lg"
          expanded={open}
          haspopup="menu"
          onClick={() => {
            if (!open) setPlacement(menuPlacement(triggerRef.current));
            toggle();
          }}
        />
      )}
    >
      {children}
    </Menu>
  );
}
