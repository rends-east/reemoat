import { CalendarDays } from "lucide-react";
import { createContext, useContext, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, IconButton, Monogram, SHEET_FOOT, SHEET_HEAD } from "../ui/bits";
import { copyText } from "../ui/clipboard";
import { CHECKBOX } from "../ui/kit/Field";
import { toast } from "../ui/Toast";
import { LAYER } from "../ui/overlay";
import { useDialog } from "./dialog";
import { X } from "lucide-react";
import { usePicture } from "./account/pictures";
import { TeamContext } from "./context";
import { liveStatuses, statusOf, SYSTEM, type Status } from "./statuses";
import { dayWords, overdue } from "./ties";
export { AgentAvatar } from "./agents/Avatar";
import type { Label, LabelColor, Priority, Project, Role, Task, TaskStatus } from "./types";
import { zoneOf } from "./prefs";

export const HEADING = "text-sm font-semibold";
export const SMALL_HEADING = "text-2xs font-semibold text-faint";
export const SECTION = "mt-8";
export const LINK_BUTTON = "tap inline-flex min-h-9 items-center rounded-md border border-edge-strong px-2.5 text-xs font-medium hover:bg-raised [@media(pointer:coarse)]:min-h-11";

/** Its own context, so that a memoised card or row is drawn again only when the statuses change. */
export const StatusContext = createContext<readonly Status[]>(SYSTEM);
export const useStatuses = (): readonly Status[] => useContext(StatusContext);

type Glyph = "dashed" | "ring" | "half" | "three" | "blocked" | "done" | "cross";

const STATUS_GLYPH = {
  backlog: ["dashed", "text-faint"],
  todo: ["ring", "text-muted"],
  in_progress: ["half", "text-label-orange"],
  in_review: ["three", "text-add-ink"],
  blocked: ["blocked", "text-danger"],
  done: ["done", "text-label-blue"],
  cancelled: ["cross", "text-faint"],
} as const;

const OWN_GLYPH = { unstarted: "ring", started: "half", done: "done", closed: "cross" } as const;
const OWN_TONE: Record<LabelColor, string> = {
  gray: "text-label-gray", red: "text-label-red", orange: "text-label-orange", yellow: "text-label-yellow", green: "text-label-green",
  teal: "text-label-teal", blue: "text-label-blue", purple: "text-label-purple", pink: "text-label-pink",
};

const RING = { cx: 7, cy: 7, r: 5.75, fill: "none", stroke: "currentColor", strokeWidth: 1.5 } as const;

function GlyphDrawing({ glyph, hole }: { glyph: Glyph; hole: string }): ReactNode {
  switch (glyph) {
    case "dashed":
      return <circle {...RING} strokeDasharray="2.2 2.4" />;
    case "ring":
      return <circle {...RING} />;
    case "half":
      return (
        <>
          <circle {...RING} />
          <path d="M7 3.5a3.5 3.5 0 0 1 0 7z" fill="currentColor" />
        </>
      );
    case "three":
      return (
        <>
          <circle {...RING} />
          <path d="M7 3.5a3.5 3.5 0 1 1-3.5 3.5H7z" fill="currentColor" />
        </>
      );
    case "blocked":
      return (
        <>
          <mask id={hole}>
            <rect width="14" height="14" fill="white" />
            <path d="M4 7h6" stroke="black" strokeWidth={1.8} strokeLinecap="round" />
          </mask>
          <circle cx={7} cy={7} r={6.5} fill="currentColor" mask={`url(#${hole})`} />
        </>
      );
    case "done":
      return (
        <>
          <mask id={hole}>
            <rect width="14" height="14" fill="white" />
            <path d="M4.2 7.2l1.9 1.9 3.7-3.9" fill="none" stroke="black" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
          </mask>
          <circle cx={7} cy={7} r={6.5} fill="currentColor" mask={`url(#${hole})`} />
        </>
      );
    case "cross":
      return (
        <>
          <circle {...RING} />
          <path d="M4.9 4.9l4.2 4.2M9.1 4.9L4.9 9.1" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
        </>
      );
  }
}

export function StatusMark({ status, size = 14 }: { status: TaskStatus; size?: number }): ReactNode {
  const held = statusOf(useStatuses(), status);
  const hole = `sm${useId().replace(/:/g, "")}`;
  const [glyph, tone]: readonly [Glyph, string] = STATUS_GLYPH[status as keyof typeof STATUS_GLYPH] ?? [held.parking ? "dashed" : OWN_GLYPH[held.category], OWN_TONE[held.color]];
  return (
    <span className={`inline-flex shrink-0 ${tone}`} title={held.name}>
      <svg viewBox="0 0 14 14" width={size} height={size} aria-hidden="true" data-glyph={glyph}>
        <GlyphDrawing glyph={glyph} hole={hole} />
      </svg>
      <span className="sr-only">{held.name}</span>
    </span>
  );
}

/** The live ones, as a menu lists them. */
export const useStatusItems = (only?: readonly Status[]): { value: string; label: string; adornment: ReactNode }[] => {
  const all = useStatuses();
  return (only ?? liveStatuses(all)).map((one) => ({ value: one.key, label: one.name, adornment: <StatusMark status={one.key} /> }));
};

export const PRIORITY_NAME: Record<Priority, string> = { urgent: "Urgent", high: "High", medium: "Medium", low: "Low", none: "No priority" };
const PRIORITY_BARS = { urgent: 3, high: 3, medium: 2, low: 1, none: 0 } as const;

/** "No priority" draws a dash only in a list of choices, where its row would otherwise stand out of line with the others. */
const WHERE_CHOSEN = "hidden [[role=menu]_&]:inline-flex [[role=listbox]_&]:inline-flex [[data-row]_&]:inline-flex [[role=option]_&]:inline-flex";

export function PriorityMark({ priority, choice = false }: { priority: Priority; choice?: boolean }): ReactNode {
  const hole = `pm${useId().replace(/:/g, "")}`;
  if (priority === "none") {
    return (
      <span className={`${choice ? "inline-flex" : WHERE_CHOSEN} h-3.5 w-3.5 shrink-0 items-center justify-center text-faint`}>
        <svg viewBox="0 0 14 14" width={14} height={14} aria-hidden="true">
          <path d="M3.5 7h7" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
        </svg>
        <span className="sr-only">No priority</span>
      </span>
    );
  }
  return (
    <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center" title={`${PRIORITY_NAME[priority]} priority`}>
      {priority === "urgent" ? (
        <svg viewBox="0 0 14 14" width={14} height={14} aria-hidden="true" className="text-danger">
          <mask id={hole}>
            <rect width="14" height="14" fill="white" />
            <path d="M7 3.6v4M7 10.1v.2" stroke="black" strokeWidth={1.7} strokeLinecap="round" />
          </mask>
          <rect width={14} height={14} rx={3.5} fill="currentColor" mask={`url(#${hole})`} />
        </svg>
      ) : (
        <svg viewBox="0 0 14 14" width={14} height={14} aria-hidden="true" className={priority === "high" ? "fill-label-orange" : "fill-muted"}>
          {[0, 1, 2].map((bar) => (
            <rect key={bar} x={1 + bar * 4.5} y={12 - (4 + bar * 3)} width={3} height={4 + bar * 3} rx={1} opacity={bar < PRIORITY_BARS[priority] ? 1 : 0.28} />
          ))}
        </svg>
      )}
      <span className="sr-only">{PRIORITY_NAME[priority]} priority</span>
    </span>
  );
}

export const taskKey = (task: Task): string => task.key;

export const ROLE_NAME: Record<Role, string> = { owner: "Owner", admin: "Admin", member: "Member", guest: "Guest" };

export function copy(text: string, what: string): void {
  void copyText(text).then((done) => toast(done ? "ok" : "error", done ? `${what} copied` : "Copying failed"));
}

export const day = (at: number): string => new Date(at).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: zoneOf() });

/** A page of settings-like sections, centred and scrolling on its own. */
export function PageBody({ children, wide = false }: { children: ReactNode; wide?: boolean }): ReactNode {
  return (
    <div className="relative min-h-0 flex-1 overflow-y-auto">
      <div className={`mx-auto w-full ${wide ? "max-w-5xl" : "max-w-3xl"} px-4 py-5 sm:px-8`}>{children}</div>
    </div>
  );
}

export function ProjectChecks({ projects, chosen, onChange }: { projects: readonly Project[]; chosen: readonly string[]; onChange: (next: string[]) => void }): ReactNode {
  if (projects.length === 0) return <p className="text-xs text-muted">There is no project to give a guest. Make one first.</p>;
  return (
    <fieldset className="flex flex-col">
      <legend className="mb-1 text-xs text-muted">Projects this guest sees</legend>
      {projects.map((project) => (
        <label key={project.id} className="flex min-h-9 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className={CHECKBOX}
            checked={chosen.includes(project.id)}
            onChange={(event) => onChange(event.target.checked ? [...chosen, project.id] : chosen.filter((one) => one !== project.id))}
          />
          <span className="min-w-0 truncate">{project.name}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function PersonAvatar({ id, name, size = 24 }: { id?: string; name: string; size?: number }): ReactNode {
  // Not `useApp`, which would redraw every avatar at every change of the store.
  const context = useContext(TeamContext);
  const state = context?.store.get();
  // Names are unique on identity, so a caller holding only the name still finds its person.
  const person = id ?? (state?.me?.name === name ? state.me.id : state?.members.find((one) => one.name === name)?.userId);
  const picture = usePicture(person, context?.store.client.extras != null);
  return (
    <span title={name} style={{ width: size, height: size }} className="inline-flex shrink-0 overflow-hidden rounded-full">
      {picture !== null ? <img src={picture} alt="" className="h-full w-full object-cover" /> : <Monogram name={name} className="h-full! w-full! rounded-full! bg-raised text-fg" />}
    </span>
  );
}

export function DueDate({ task, now }: { task: Pick<Task, "dueOn" | "status" | "category">; now: number }): ReactNode {
  if (task.dueOn === null) return null;
  const late = overdue(task, now);
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 text-2xs whitespace-nowrap tabular-nums ${late ? "font-medium text-danger" : "text-muted"}`} title={late ? "Overdue" : "Due"}>
      <Icon as={CalendarDays} size={12} />
      {dayWords(task.dueOn)}
      {late && <span className="sr-only">overdue</span>}
    </span>
  );
}

const LABEL_DOT: Record<LabelColor, string> = {
  gray: "bg-label-gray", red: "bg-label-red", orange: "bg-label-orange", yellow: "bg-label-yellow", green: "bg-label-green",
  teal: "bg-label-teal", blue: "bg-label-blue", purple: "bg-label-purple", pink: "bg-label-pink",
};

export function LabelDot({ color }: { color: LabelColor }): ReactNode {
  return <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${LABEL_DOT[color]}`} />;
}

export function LabelChip({ label }: { label: Label }): ReactNode {
  return (
    <span className="inline-flex max-w-full min-w-0 shrink items-center gap-1 rounded-full bg-raised px-2 py-0.5 text-2xs">
      <LabelDot color={label.color} />
      <bdi className="truncate">{label.name}</bdi>
    </span>
  );
}

export function ProgressRing({ done, total, bare = false }: { done: number; total: number; bare?: boolean }): ReactNode {
  const round = 2 * Math.PI * 5;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-2xs text-muted tabular-nums" title={`${done} of ${total} subtasks done`}>
      <svg viewBox="0 0 14 14" width={14} height={14} aria-hidden="true" className="-rotate-90">
        <circle cx={7} cy={7} r={5} fill="none" strokeWidth={2} className="stroke-edge-strong/40" />
        <circle cx={7} cy={7} r={5} fill="none" strokeWidth={2} strokeDasharray={`${(done / total) * round} ${round}`} className="stroke-brand" />
      </svg>
      {!bare && `${done}/${total}`}
    </span>
  );
}

export function ago(at: number): string {
  const minutes = Math.round((Date.now() - at) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export function duration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function Modal({
  title,
  children,
  footer,
  onClose,
  wide = false,
  actions,
}: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  wide?: boolean;
  actions?: ReactNode;
}): ReactNode {
  const panel = useRef<HTMLDivElement | null>(null);
  const keys = useDialog(onClose, panel);
  return createPortal(
    <div
      className={`fixed inset-0 ${LAYER.overlay} flex items-end justify-center bg-scrim sm:items-center sm:p-4`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={keys}
    >
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`animate-sheet pb-safe flex outline-none max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-edge bg-surface shadow-2xl sm:animate-rise sm:rounded-2xl sm:pb-0 ${
          wide ? "h-[88dvh] sm:max-w-4xl" : "sm:max-w-xl"
        }`}
      >
        <div className={SHEET_HEAD}>
          <h2 className="min-w-0 flex-1 truncate text-base font-semibold">{title}</h2>
          {actions}
          <IconButton icon={X} label="Close" size="nav" onClick={onClose} />
        </div>
        <div className="relative min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
        {footer !== undefined && <div className={SHEET_FOOT}>{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
