import { Bin, type IconType } from "@reemoat/ui";
import { AlertTriangle, Brain, Check, ChevronRight, FilePen, FileText, Globe, Loader, Minus, Paperclip, Search, Terminal, Wrench, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Icon } from "../../ui/bits";
import { ChangeCounts, DiffView } from "../../ui/DiffView";
import { Markdown } from "../../ui/Markdown";
import { toolTitle } from "../steps";
import { elicitationOutcome, runSummary, stopReasonText, stripFence, toolSummary, type EventNode, type GroupNode, type TailNode, type ToolNode } from "../../ui/tail";

const KIND_ICON: Record<string, IconType> = {
  read: FileText, edit: FilePen, delete: Bin, move: FilePen, search: Search, execute: Terminal, think: Brain, fetch: Globe,
};

export function Steps({ rows }: { rows: readonly TailNode[] }): ReactNode {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      {rows.map((row) => (
        <Row key={row.key} node={row} />
      ))}
    </div>
  );
}

function Row({ node }: { node: TailNode }): ReactNode {
  switch (node.kind) {
    case "text":
      return (
        <div data-said-text="" className="py-1 text-sm wrap-anywhere">
          <Markdown text={node.text} finished breaks />
        </div>
      );
    case "tool":
      return <Tool node={node} />;
    case "group":
      return <Group node={node} />;
    case "change":
      return (
        <Fold label={<span className="truncate font-mono text-2xs">{node.event.path}</span>} icon={FilePen}>
          <DiffView change={node.event} />
        </Fold>
      );
    case "event":
      return <Event node={node} />;
    default:
      return null;
  }
}

function Fold({
  label,
  icon,
  lead,
  trailing,
  children,
}: {
  label: ReactNode;
  icon: IconType;
  lead?: ReactNode;
  trailing?: ReactNode;
  children: ReactNode;
}): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-w-0">
      <button
        type="button"
        disabled={children === null}
        aria-expanded={children === null ? undefined : open}
        onClick={() => setOpen(!open)}
        className={`tap flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-1 text-left text-xs [@media(pointer:coarse)]:min-h-11 ${children === null ? "" : "hover:bg-hover"}`}
      >
        {lead}
        <Icon as={icon} size={13} className="text-faint" />
        <span className="flex min-w-0 flex-1 items-center gap-1.5">{label}</span>
        {trailing}
        {children !== null && <Icon as={ChevronRight} size={13} className={`text-faint transition-transform ${open ? "rotate-90" : ""}`} />}
      </button>
      {open && children !== null && <div className="mt-1 ml-3 flex min-w-0 flex-col gap-1.5 border-l-2 border-edge py-1 pl-2">{children}</div>}
    </div>
  );
}

function Tool({ node }: { node: ToolNode }): ReactNode {
  const { summary, detail } = toolSummary(node.rawInput, node.locations);
  const state = node.status === "failed" ? X : node.turnEnded ? Minus : node.status === "completed" ? Check : Loader;
  const output = node.output?.map(stripFence).join("\n") ?? "";
  const title = toolTitle(node.title, node.status === "completed");
  const opens = detail !== null || output !== "" || node.changes.length > 0 || node.children.length > 0;
  return (
    <Fold
      icon={KIND_ICON[node.toolKind] ?? Wrench}
      lead={<Icon as={state} size={12} className={`${node.status === "failed" ? "text-danger" : "text-muted"} ${state === Loader ? "animate-spin" : ""}`} />}
      trailing={node.changes.length > 0 ? <ChangeCounts events={node.changes} /> : undefined}
      label={
        <>
          <span className="min-w-0 truncate">{title}</span>
          {summary !== null && summary !== node.title && !node.title.includes(summary) && <span className="min-w-0 truncate font-mono text-2xs text-faint">{summary}</span>}
        </>
      }
    >
      {opens ? (
        <>
          {node.changes.map((change, index) => (
            <DiffView key={`${change.path}- ${index}`} change={change} />
          ))}
          {detail !== null && <Block text={detail} />}
          {output !== "" && <Block text={output} />}
          {node.children.length > 0 && <Steps rows={node.children} />}
        </>
      ) : null}
    </Fold>
  );
}

function Block({ text }: { text: string }): ReactNode {
  return <pre className="max-h-64 overflow-auto rounded-md bg-(--well,var(--color-plate)) px-bar-2 py-1.5 font-mono text-2xs leading-snug whitespace-pre-wrap wrap-anywhere">{text}</pre>;
}

function Group({ node }: { node: GroupNode }): ReactNode {
  return (
    <Fold icon={Wrench} label={<span className="truncate">{runSummary(node.tally)}</span>}>
      <Steps rows={node.children} />
    </Fold>
  );
}

function Said({ icon, tone = "text-fg", children }: { icon: typeof Wrench; tone?: string; children: ReactNode }): ReactNode {
  return (
    <p className={`flex items-start gap-2 px-1 py-1 text-xs ${tone}`}>
      <Icon as={icon} size={13} className="mt-0.5" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  );
}

function Event({ node }: { node: EventNode }): ReactNode {
  const event = node.stored.event;
  switch (event.type) {
    case "permission_request":
      return <Said icon={AlertTriangle}>asked: {toolTitle(node.heading ?? event.title)}</Said>;
    case "permission_resolved":
      return <Said icon={Check} tone="text-muted">{event.outcome === "cancelled" ? "dropped" : "answered"}: {toolTitle(node.heading ?? event.title)}</Said>;
    case "elicitation_request":
      return <Said icon={AlertTriangle}>asked: {event.message}</Said>;
    case "elicitation_resolved":
      return <Said icon={Check} tone="text-muted">{elicitationOutcome(event).verb}: {event.message}</Said>;
    case "plan":
      return (
        <ul className="rounded-lg bg-plate px-3 py-2">
          {event.entries.map((entry, index) => (
            <li key={index} className={`flex items-start gap-1.5 text-xs wrap-anywhere ${entry.status === "completed" ? "text-faint line-through" : ""}`}>
              <Icon as={entry.status === "completed" ? Check : ChevronRight} size={11} className="mt-1" />
              <span className="min-w-0">{entry.content}</span>
            </li>
          ))}
        </ul>
      );
    case "file_sent":
      return <Said icon={Paperclip}>sent {event.file.name}</Said>;
    case "error":
      return <Said icon={X} tone="text-danger">{event.message}</Said>;
    case "turn_end":
      return <Said icon={Minus} tone="text-muted">{stopReasonText(event.stopReason)}</Said>;
    default:
      return null;
  }
}
