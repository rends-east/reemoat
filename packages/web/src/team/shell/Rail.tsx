import { Dot, UnreadCount, shortcutAttrs } from "@reemoat/ui";
import { useChats } from "../chat/box";
import { hasTaskDraft } from "../board/draft.js";
import { useDisplay } from "../inbox/display";
import { countFigure, navCounts } from "./counts";
import { FileText, Gauge, Inbox, MessageSquare, Repeat, Search, Settings, SquarePen, Users } from "lucide-react";
import { useRef, useState, type ComponentType, type ReactNode } from "react";
import { Icon, TAP_GROW_Y } from "../../ui/bits";
import { useApp } from "../context";
import { rightsOf } from "../roles";
import { go, href, type Section } from "../route";
import { type ActionId } from "../shortcuts";
import { usePlans } from "../usage/hooks";
import { PlansPanel } from "../usage/PlansPanel";
import { HelpButton } from "./HelpMenu";
import { Switcher } from "./Switcher";

export const SECTION_NAME: Record<Section, string> = {
  work: "Work", docs: "Documents", team: "Team", chat: "Chat", automations: "Autopilots", settings: "Settings",
};

const MAIN: readonly [Section, ComponentType<{ size?: number | string; className?: string }>][] = [
  ["work", Inbox],
  ["docs", FileText],
  ["team", Users],
  ["chat", MessageSquare],
  ["automations", Repeat],
];

const PLACE_KEY: Partial<Record<Section, ActionId>> = { work: "goTasks", docs: "goDocs", team: "goTeam", chat: "goChat" };

const BOARD_TOP = 8;
const BOARD_EDGE = 1;
const HEAD = 48;
const SQUARE_BOX = 32;
const LEVEL = `calc(${(BOARD_TOP + HEAD / 2 - SQUARE_BOX / 2) / 16}rem + ${BOARD_EDGE}px)`;

export function Rail({ section, labelled }: { section: Section; labelled: boolean }): ReactNode {
  const { store, ui, state } = useApp();
  const draft = hasTaskDraft(state.workspace?.id ?? "", state.me?.id ?? "");
  const { chats } = useChats(store.chat);
  const { badge: onWork } = useDisplay(state.workspace?.id);
  const counts = navCounts(state, chats?.reduce((sum, chat) => sum + chat.unread, 0) ?? 0, section, onWork);
  const badge = (one: Section): ReactNode => {
    const count = one === "work" ? counts.work : one === "chat" ? counts.chat : one === "team" ? counts.team : 0;
    if (count === 0) return null;
    const words = one === "team" ? `${count} ${count === 1 ? "run waits" : "runs wait"} for an offline machine` : `${count} unread`;
    return (
      <span role="img" aria-label={words} title={words} className={`absolute -top-2.25 ${labelled ? "left-2.5" : "-right-3"}`}>
        <UnreadCount tone="nav">{countFigure(count)}</UnreadCount>
      </span>
    );
  };

  const item = (
    label: string,
    icon: ComponentType<{ size?: number | string; className?: string }>,
    onClick: () => void,
    active: boolean,
    mark: ReactNode = null,
    hint: string = label,
    key: ActionId | null = null,
  ): ReactNode => (
    <button
      type="button"
      key={label}
      onClick={onClick}
      aria-label={hint}
      {...shortcutAttrs(key ?? undefined)}
      title={hint}
      aria-current={active ? "page" : undefined}
      className={`tap press relative flex flex-col items-center justify-center gap-0.5 rounded-md ${labelled ? "w-full py-1.5" : `h-8 w-8 ${TAP_GROW_Y}`} ${
        active ? "bg-chosen text-fg" : "text-muted hover:bg-hover hover:text-fg"
      }`}
    >
      <span className="relative flex">
        <Icon as={icon} size={16} />
        {mark}
      </span>
      {labelled && <span className="text-2xs">{label}</span>}
    </button>
  );

  return (
    <nav aria-label="Sections" data-tips="right" style={labelled ? undefined : { paddingTop: LEVEL }} className={`flex h-full min-h-0 shrink-0 flex-col items-center gap-1 py-2 ${labelled ? "w-22 px-1.5" : "w-10.5"}`}>
      <Switcher labelled={labelled} />
      <div className="no-scrollbar flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto">
        {rightsOf(state.workspace?.role).write &&
          item("New task", SquarePen, () => ui.newTask(), false, draft ? <span className="absolute -top-0.5 -right-1"><Dot tone="faint" size={6} /></span> : null, draft ? "New task, a draft is kept" : "New task", "newTask")}
        {item("Search", Search, ui.search, false, null, "Search", "search")}
        <span className="my-1 h-px w-6 shrink-0 bg-edge-strong/40" />
        {MAIN.filter(([one]) => (one !== "chat" || rightsOf(state.workspace?.role).chat) && ((one !== "docs" && one !== "automations") || rightsOf(state.workspace?.role).write)).map(([one, icon]) => item(SECTION_NAME[one], icon, () => go(href.section(one)), section === one, badge(one), SECTION_NAME[one], PLACE_KEY[one] ?? null))}
        <span className="flex-1" />
        <PlanButton labelled={labelled} />
        {item("Settings", Settings, () => go(href.section("settings")), section === "settings")}
        <HelpButton labelled={labelled} />
      </div>
    </nav>
  );
}

function PlanButton({ labelled }: { labelled: boolean }): ReactNode {
  const plans = usePlans();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  if (plans === null || plans.length === 0) return null;
  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(!open)}
        aria-label="Plan limits"
        title="Plan limits"
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`tap press relative flex flex-col items-center justify-center gap-0.5 rounded-md ${labelled ? "w-full py-1.5" : `h-8 w-8 ${TAP_GROW_Y}`} ${open ? "bg-chosen text-fg" : "text-muted hover:bg-hover hover:text-fg"}`}
      >
        <Icon as={Gauge} size={16} />
        {labelled && <span className="text-2xs">Plan limits</span>}
      </button>
      {open && <PlansPanel plans={plans} anchor={button} onClose={() => setOpen(false)} />}
    </>
  );
}
