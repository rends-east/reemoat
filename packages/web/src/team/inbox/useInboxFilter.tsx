import { Bot, CalendarClock, CircleDot, Folder, Inbox, Loader, Mail, SignalHigh, Tag, User, UserPen, CalendarPlus } from "lucide-react";
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import type { InboxField } from "@reemoat/protocol";
import { useApp } from "../context";
import { filterRows, INBOX_FIELD_NAME, inboxChoices, inboxWords, NO_FILTER, readFilter, type InboxCondition, type InboxFilter, type InboxNamed, type InboxTask } from "../inbox";
import { AgentAvatar, LabelDot, PersonAvatar, PriorityMark, StatusMark } from "../parts";
import { ProjectIcon } from "../projects/ProjectIcon";
import { useOrderedProjects } from "../projects/FolderTree";
import { useRoute } from "../route";
import type { InboxRow, Priority, TaskStatus } from "../types";
import { withRule } from "../views/filter";
import { FilterMenu, type FieldSet, type FilterAt } from "../views/FilterMenu";
import { FilterChip } from "../../ui/kit/FilterChip";
import type { Box } from "./words";

const GLYPH = { unread: Mail, kind: Inbox, from: UserPen, received: CalendarPlus, status: CircleDot, priority: SignalHigh, working: Loader, project: Folder, assignee: User, label: Tag, due: CalendarClock } satisfies Record<InboxField, typeof Bot>;

// One value for the panel, the page and the keys, so that what one changes the others draw at once.
const listeners = new Set<() => void>();
const memory = new Map<string, string>();
const read = (key: string): string => {
  try {
    return window.localStorage.getItem(key) ?? memory.get(key) ?? "";
  } catch {
    return memory.get(key) ?? "";
  }
};
const write = (key: string, value: string): void => {
  memory.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Kept for this page only.
  }
  for (const one of listeners) one();
};
const listen = (listener: () => void): (() => void) => {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
};

export interface InboxFiltering {
  filter: InboxFilter;
  /** Fields set; above none the funnel is shown and lit. */
  count: number;
  /** Opens the menu at `anchor`; `menu` is drawn by whoever calls this. */
  open(anchor: RefObject<Element | null>): void;
  expanded: boolean;
  clear(): void;
  menu: ReactNode;
  /** A chip a field, with none drawn where nothing is set. */
  chips: ReactNode;
  /** The box's rows as narrowed; the archive's come narrowed from the server. */
  rows(all: readonly InboxRow[], box: Box): InboxRow[];
}

export function useInboxFilter(): InboxFiltering {
  const { store, state } = useApp();
  const route = useRoute();
  const projects = useOrderedProjects();
  const key = `reemoat.team.inboxFilter.${state.workspace?.id ?? ""}`;
  const stored = useSyncExternalStore(listen, () => read(key));
  const filter = readFilter(stored);
  const [at, setAt] = useState<FilterAt<InboxField> | null>(null);
  useEffect(() => {
    store.box.narrow(readFilter(stored));
  }, [store, stored]);
  const change = useCallback((next: InboxFilter): void => write(key, JSON.stringify({ rules: next.rules })), [key]);

  const named: InboxNamed = { members: state.members, agents: state.agents, squads: state.squads, projects, labels: state.labels, statuses: state.statuses };
  const set: FieldSet<InboxField> = {
    groups: [["unread", "kind", "from", "received"], ["status", "priority", "working", "project", "assignee", "label", "due"]],
    name: (field) => INBOX_FIELD_NAME[field],
    icon: (field) => GLYPH[field],
    choices: (field) => inboxChoices(field, named),
    mark: (field, value) => {
      if (field === "status") return <StatusMark status={value as TaskStatus} />;
      if (field === "priority") return <PriorityMark priority={value as Priority} choice />;
      if (field === "project") {
        const found = state.projects.find((one) => one.id === value);
        return found === undefined ? undefined : <ProjectIcon project={found} />;
      }
      if (field === "label") {
        const found = state.labels.find((one) => one.id === value);
        return found === undefined ? undefined : <LabelDot color={found.color} />;
      }
      if (field !== "from" && field !== "assignee") return undefined;
      const agent = state.agents.find((one) => one.id === value);
      if (agent !== undefined) return <AgentAvatar agent={agent} size={16} />;
      const member = state.members.find((one) => one.userId === value);
      return member === undefined ? undefined : <PersonAvatar id={member.userId} name={member.name || member.email || "Somebody"} size={16} />;
    },
  };

  const taskOf = (taskId: string): InboxTask | null => {
    const task = state.tasks.find((one) => one.id === taskId);
    if (task === undefined) return null;
    const category = state.statuses.find((one) => one.key === task.status)?.category;
    return {
      status: task.status, priority: task.priority, projectId: task.projectId, agentId: task.agentId, personId: task.personId, squadId: task.squadId ?? null, labelIds: task.labelIds, dueOn: task.dueOn,
      closed: category === "done" || category === "closed", working: task.run?.status === "running",
    };
  };

  const asked = filter.rules as InboxCondition[];
  return {
    filter,
    count: asked.length,
    open: (anchor) => setAt({ anchor, field: null }),
    expanded: at !== null,
    clear: () => change(NO_FILTER),
    menu: at === null ? null : <FilterMenu<InboxField> at={at} set={set} filter={filter} change={change} onClose={() => setAt(null)} />,
    chips:
      asked.length === 0 ? null : (
        <>
          {asked.map((one, index) => (
            <FilterChip
              key={one.field}
              words={inboxWords(one, named)}
              onOpen={(anchor) => setAt({ anchor: { current: anchor }, field: one.field })}
              onRemove={() => change(withRule(filter, index, null))}
            />
          ))}
        </>
      ),
    rows: (all, box) => (box === "archive" ? [...all] : filterRows(all, filter, taskOf, [state.focus?.taskId, route.id])),
  };
}
