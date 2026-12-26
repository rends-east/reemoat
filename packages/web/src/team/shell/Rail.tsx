import { useChats } from "../chat/box";
import { BookOpen, CircleHelp, FileText, Gauge, Inbox, LogOut, MessageSquare, Moon, Plus, Repeat, Search, Settings, Sun, Users } from "lucide-react";
import { useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { currentTheme, setTheme, subscribeTheme } from "../../theme";
import { Icon, Menu, menuRow, MENU_HEADING, TAP_GROW_Y } from "../../ui/bits";
import { useApp } from "../context";
import { PersonAvatar } from "../parts";
import { rightsOf } from "../roles";
import { go, href, type Section } from "../route";
import { Switcher } from "./Switcher";

export const SECTION_NAME: Record<Section, string> = {
  work: "Work", docs: "Documents", team: "Team", chat: "Chat", automations: "Automation", settings: "Settings", help: "Help",
};

const MAIN: readonly [Section, ComponentType<{ size?: number | string; className?: string }>][] = [
  ["work", Inbox],
  ["docs", FileText],
  ["team", Users],
  ["chat", MessageSquare],
  ["automations", Repeat],
];

export const DRAFT_KEY = "reemoat.team.draft";

function hasDraft(): boolean {
  try {
    return window.localStorage.getItem(DRAFT_KEY) !== null;
  } catch {
    return false;
  }
}

/** The narrow strip of sections; in the phone's drawer every icon carries its name. */
export function Rail({ section, labelled }: { section: Section; labelled: boolean }): ReactNode {
  const { store, ui, state } = useApp();
  const { chats } = useChats(store.chat);
  const unreadWork = state.inbox?.filter((row) => row.unread).length ?? 0;
  const unreadChat = section === "chat" ? 0 : (chats?.reduce((sum, chat) => sum + chat.unread, 0) ?? 0);
  const stuck = state.tasks.some((task) => task.run?.status === "queued" && state.agents.find((agent) => agent.id === task.run?.agentId)?.online === false);
  const badge = (one: Section): ReactNode => {
    const count = one === "work" ? unreadWork : one === "chat" ? unreadChat : 0;
    if (count > 0) return <span className="absolute -top-2 -right-2.5 min-w-4 rounded-full bg-brand px-1 text-center text-2xs font-semibold text-on-brand">{count > 99 ? "99+" : count}</span>;
    return one === "team" && stuck ? <span title="Runs are waiting for an offline machine" className="absolute top-0 right-0 h-2 w-2 rounded-full bg-brand" /> : null;
  };

  const item = (
    label: string,
    icon: ComponentType<{ size?: number | string; className?: string }>,
    onClick: () => void,
    active = false,
    mark: ReactNode = null,
  ): ReactNode => (
    <button
      type="button"
      key={label}
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-current={active ? "page" : undefined}
      className={`tap press relative flex flex-col items-center justify-center gap-0.5 rounded-md ${labelled ? "w-full py-1.5" : `h-9 w-9 ${TAP_GROW_Y}`} ${
        active ? "bg-raised text-fg" : "text-muted hover:bg-raised hover:text-fg"
      }`}
    >
      <span className="relative flex">
        <Icon as={icon} size={18} />
        {mark}
      </span>
      {labelled && <span className="text-2xs">{label}</span>}
    </button>
  );

  return (
    <nav aria-label="Sections" className={`flex h-full min-h-0 shrink-0 flex-col items-center gap-1 py-2 ${labelled ? "w-22 px-1.5" : "w-13"}`}>
      <Switcher />
      {/* The menus at both ends stay outside what scrolls, which would clip them. */}
      <div className="no-scrollbar flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto">
        {rightsOf(state.workspace?.role).write &&
          item("New task", Plus, () => ui.newTask(), false, hasDraft() ? <span className="absolute -top-0.5 -right-1 h-1.5 w-1.5 rounded-full bg-brand" /> : null)}
        {item("Search", Search, ui.search)}
        <span className="my-1 h-px w-6 shrink-0 bg-edge" />
        {MAIN.filter(([one]) => (one !== "chat" || rightsOf(state.workspace?.role).chat) && ((one !== "docs" && one !== "automations") || rightsOf(state.workspace?.role).write)).map(([one, icon]) => item(SECTION_NAME[one], icon, () => go(href.section(one)), section === one, badge(one)))}
        <span className="flex-1" />
        {item("Limits", Gauge, () => go(href.section("settings")))}
        {item("Help", CircleHelp, () => go(href.section("help")), section === "help")}
        {item("Settings", Settings, () => go(href.section("settings")), section === "settings")}
      </div>
      <AccountMenu />
    </nav>
  );
}

function AccountMenu(): ReactNode {
  const { store, state, extras } = useApp();
  const dark = useSyncExternalStore(subscribeTheme, currentTheme) === "dark";
  return (
    <Menu
      placement="up"
      panelClassName="w-52"
      trigger={(open, toggle) => (
        <button type="button" onClick={toggle} aria-expanded={open} aria-label="Account" className="tap press mt-1 flex rounded-full">
          <PersonAvatar name={state.me?.name ?? "You"} size={28} />
        </button>
      )}
    >
      {(close) => (
        <>
          {state.me !== null && <p className={MENU_HEADING}>{state.me.name}</p>}
          <button type="button" onClick={() => setTheme(dark ? "light" : "dark")} className={`${menuRow("center")} hover:bg-raised`}>
            <Icon as={dark ? Sun : Moon} size={14} />
            {dark ? "Light theme" : "Dark theme"}
          </button>
          <a href="/" onClick={close} className={`${menuRow("center")} hover:bg-raised`}>
            <Icon as={BookOpen} size={14} />
            Open the sessions app
          </a>
          {extras === null && (
            <button type="button" onClick={() => void store.signOut()} className={`${menuRow("center")} hover:bg-raised`}>
              <Icon as={LogOut} size={14} />
              Sign out
            </button>
          )}
        </>
      )}
    </Menu>
  );
}
