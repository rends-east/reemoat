import {
  CalendarDays, Circle, CircleAlert, CircleCheck, CircleDashed, CircleDot, CircleEllipsis, CircleX, Construction, TriangleAlert,
} from "lucide-react";
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, IconButton, Monogram, SHEET_FOOT, SHEET_HEAD } from "../ui/bits";
import { copyText } from "../ui/clipboard";
import { CHECKBOX } from "../ui/kit/Field";
import { toast } from "../ui/Toast";
import { LAYER, useDismissible } from "../ui/overlay";
import { X } from "lucide-react";
import { usePicture } from "./account/pictures";
import { TeamContext } from "./context";
import { href } from "./route";
import { liveStatuses, statusOf, SYSTEM, type Status } from "./statuses";
import { dayWords, overdue } from "./ties";
export { AgentAvatar } from "./agents/Avatar";
import type { Label, LabelColor, Priority, Project, Role, Task, TaskStatus } from "./types";

/** Its own context, so that a memoised card or row is drawn again only when the statuses change. */
export const StatusContext = createContext<readonly Status[]>(SYSTEM);
export const useStatuses = (): readonly Status[] => useContext(StatusContext);

const STATUS_ICON = {
  backlog: [CircleDashed, "text-faint"],
  todo: [Circle, "text-muted"],
  in_progress: [CircleDot, "text-fg"],
  in_review: [CircleEllipsis, "text-brand"],
  blocked: [CircleAlert, "text-danger"],
  done: [CircleCheck, "text-muted"],
  cancelled: [CircleX, "text-faint"],
} as const;

const OWN_ICON = { unstarted: Circle, started: CircleDot, done: CircleCheck, closed: CircleX } as const;
const OWN_TONE: Record<LabelColor, string> = {
  gray: "text-label-gray", red: "text-label-red", orange: "text-label-orange", yellow: "text-label-yellow", green: "text-label-green",
  teal: "text-label-teal", blue: "text-label-blue", purple: "text-label-purple", pink: "text-label-pink",
};

export function StatusMark({ status, size = 14 }: { status: TaskStatus; size?: number }): ReactNode {
  const held = statusOf(useStatuses(), status);
  const [shape, tone] = STATUS_ICON[status as keyof typeof STATUS_ICON] ?? [held.parking ? CircleDashed : OWN_ICON[held.category], OWN_TONE[held.color]];
  return (
    <span className="inline-flex shrink-0" title={held.name}>
      <Icon as={shape} size={size} className={tone} />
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

export function PriorityMark({ priority }: { priority: Priority }): ReactNode {
  if (priority === "none") return null;
  return (
    <span className="inline-flex shrink-0" title={`${PRIORITY_NAME[priority]} priority`}>
      {priority === "urgent" ? (
        <Icon as={TriangleAlert} size={14} className="text-danger" />
      ) : (
        <svg viewBox="0 0 12 12" width={12} height={12} aria-hidden="true" className="fill-muted">
          {[0, 1, 2].map((bar) => (
            <rect key={bar} x={bar * 4.5} y={8 - bar * 3} width={3} height={4 + bar * 3} rx={1} opacity={bar < PRIORITY_BARS[priority] ? 1 : 0.3} />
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

export const day = (at: number): string => new Date(at).toLocaleDateString("en", { month: "short", day: "numeric" });

/** A page of settings-like sections, centred and scrolling on its own. */
export function PageBody({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="relative min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-8">{children}</div>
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
    <span className={`inline-flex items-center gap-1 text-2xs tabular-nums ${late ? "font-medium text-danger" : "text-muted"}`} title={late ? "Overdue" : "Due"}>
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
    <span className="inline-flex max-w-full min-w-0 items-center gap-1 rounded-full bg-raised px-2 py-0.5 text-2xs">
      <LabelDot color={label.color} />
      <bdi className="truncate">{label.name}</bdi>
    </span>
  );
}

export function ProgressRing({ done, total, bare = false }: { done: number; total: number; bare?: boolean }): ReactNode {
  const round = 2 * Math.PI * 5;
  return (
    <span className="inline-flex items-center gap-1 text-2xs text-muted tabular-nums" title={`${done} of ${total} subtasks done`}>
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

export function NotBuilt({ title }: { title: string }): ReactNode {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-raised text-muted">
        <Icon as={Construction} size={22} />
      </span>
      <h2 className="text-lg font-semibold">{title} is not built yet</h2>
      <p className="max-w-sm text-sm text-muted">This section is part of the design and arrives in a later step.</p>
      <a href={href.board} className="text-sm underline decoration-edge-strong underline-offset-2 hover:decoration-fg">
        Back to the board
      </a>
    </div>
  );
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
  useDismissible("sheet", onClose, true);
  useEffect(() => {
    const previous = document.activeElement;
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  return createPortal(
    <div
      className={`fixed inset-0 ${LAYER.overlay} flex items-end justify-center bg-scrim sm:items-center sm:p-4`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`animate-sheet pb-safe flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-edge bg-surface shadow-2xl sm:animate-rise sm:rounded-2xl sm:pb-0 ${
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
