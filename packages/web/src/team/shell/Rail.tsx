import { Dot, UnreadCount } from "@reemoat/ui";
import { useChats } from "../chat/box";
import { countFigure, navCounts } from "./counts";
import { BookOpen, FileText, Gauge, Inbox, Keyboard, LogOut, MessageSquare, Monitor, MessagesSquare, Moon, Repeat, Search, Settings, SquarePen, Sun, User, Users } from "lucide-react";
import { useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { subscribeTheme } from "../../theme";
import { appearance, APPEARANCES, chooseAppearance } from "../account/appearance";
import { Icon, Menu, menuRow, TAP_GROW_Y } from "../../ui/bits";
import { useApp } from "../context";
import { PersonAvatar } from "../parts";
import { rightsOf } from "../roles";
import { go, href, type Section } from "../route";
import { hinted, type ActionId } from "../shortcuts";
import { usePlans } from "../usage/hooks";
import { PlansPanel } from "../usage/PlansPanel";
import { DOCS, HelpButton } from "./HelpMenu";
import { Switcher } from "./Switcher";

export const SECTION_NAME: Record<Section, string> = {
  work: "Work", docs: "Documents", team: "Team", chat: "Chat", automations: "Automation", settings: "Settings",
};

const MAIN: readonly [Section, ComponentType<{ size?: number | string; className?: string }>][] = [
  ["work", Inbox],
  ["docs", FileText],
  ["team", Users],
  ["chat", MessageSquare],
  ["automations", Repeat],
];

const PLACE_KEY: Partial<Record<Section, ActionId>> = { docs: "goDocs", team: "goTeam", chat: "goChat" };

export const DRAFT_KEY = "reemoat.team.draft";

function hasDraft(): boolean {
  try {
    return window.localStorage.getItem(DRAFT_KEY) !== null;
  } catch {
    // Storage may be shut; then there is no draft to show.
    return false;
  }
}

/** The narrow strip of sections; in the phone's drawer every icon carries its name. */
export function Rail({ section, labelled }: { section: Section; labelled: boolean }): ReactNode {
  const { store, ui, state } = useApp();
  const { chats } = useChats(store.chat);
  const counts = navCounts(state, chats?.reduce((sum, chat) => sum + chat.unread, 0) ?? 0, section);
  const badge = (one: Section): ReactNode => {
    const count = one === "work" ? counts.work : one === "chat" ? counts.chat : one === "team" ? counts.team : 0;
    if (count === 0) return null;
    const words = one === "team" ? `${count} ${count === 1 ? "run waits" : "runs wait"} for an offline machine` : `${count} unread`;
    return (
      <span role="img" aria-label={words} title={words} className="absolute -top-2.25 left-3">
        <UnreadCount tone="nav">{countFigure(count)}</UnreadCount>
      </span>
    );
  };

  const item = (
    label: string,
    icon: ComponentType<{ size?: number | string; className?: string }>,
    onClick: () => void,
    active = false,
    mark: ReactNode = null,
    hint: string = label,
    key: ActionId | null = null,
  ): ReactNode => (
    <button
      type="button"
      key={label}
      onClick={onClick}
      aria-label={hint}
      title={key === null ? hint : hinted(hint, key)}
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
    <nav aria-label="Sections" data-tips="right" className={`flex h-full min-h-0 shrink-0 flex-col items-center gap-1 py-2 ${labelled ? "w-22 px-1.5" : "w-13"}`}>
      <Switcher />
      {/* The menus at both ends stay outside what scrolls, which would clip them. */}
      <div className="no-scrollbar flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto">
        {rightsOf(state.workspace?.role).write &&
          item("New task", SquarePen, () => ui.newTask(), false, hasDraft() ? <span className="absolute -top-0.5 -right-1"><Dot tone="faint" size={6} /></span> : null, hasDraft() ? "New task, a draft is kept" : "New task", "newTask")}
        {item("Search", Search, ui.search, false, null, "Search", "search")}
        <span className="my-1 h-px w-6 shrink-0 bg-edge" />
        {MAIN.filter(([one]) => (one !== "chat" || rightsOf(state.workspace?.role).chat) && ((one !== "docs" && one !== "automations") || rightsOf(state.workspace?.role).write)).map(([one, icon]) => item(SECTION_NAME[one], icon, () => go(href.section(one)), section === one, badge(one), SECTION_NAME[one], PLACE_KEY[one] ?? null))}
        <span className="flex-1" />
        <PlanButton labelled={labelled} />
        <HelpButton labelled={labelled} />
        {item("Settings", Settings, () => go(href.section("settings")), section === "settings")}
      </div>
      <AccountMenu />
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
        className={`tap press relative flex flex-col items-center justify-center gap-0.5 rounded-md ${labelled ? "w-full py-1.5" : `h-9 w-9 ${TAP_GROW_Y}`} ${open ? "bg-raised text-fg" : "text-muted hover:bg-raised hover:text-fg"}`}
      >
        <Icon as={Gauge} size={18} />
        {labelled && <span className="text-2xs">Plan limits</span>}
      </button>
      {open && <PlansPanel plans={plans} anchor={button} onClose={() => setOpen(false)} />}
    </>
  );
}

const APPEARANCE_ICON = { light: Sun, dark: Moon, system: Monitor } as const;

function AccountMenu(): ReactNode {
  const { store, state, extras } = useApp();
  const chosen = useSyncExternalStore(subscribeTheme, appearance);
  const link = (to: string, icon: ComponentType<{ size?: number | string; className?: string }>, label: string, close: () => void, away = false): ReactNode => (
    <a role="menuitem" href={to} onClick={close} {...(away && { target: "_blank", rel: "noreferrer" })} className={`${menuRow("center")} hover:bg-raised`}>
      <Icon as={icon} size={14} />
      <span className="min-w-0 flex-1">{label}</span>
      {away && <span aria-hidden="true" className="text-faint">↗</span>}
    </a>
  );
  const name = state.me?.name ?? "You";
  const address = state.members.find((one) => one.userId === state.me?.id)?.email ?? null;
  return (
    <Menu
      tall
      panelClassName="w-64"
      trigger={(open, toggle) => (
        <button type="button" onClick={toggle} aria-expanded={open} aria-label="Account" className="tap press mt-1 flex rounded-full">
          <PersonAvatar name={name} size={28} />
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="flex items-center gap-2.5 px-2.5 py-1.5">
            <PersonAvatar name={name} size={32} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{name}</span>
              {address !== null && <span className="block truncate text-xs text-muted">{address}</span>}
            </span>
          </div>
          <span className="my-1 block h-px bg-edge" />
          {link(href.setting("profile"), User, "Profile", close)}
          <div role="group" aria-label="Appearance" className="flex items-center gap-1 px-2.5 py-0.5">
            <span className="min-w-0 flex-1 text-sm">Appearance</span>
            {APPEARANCES.map((one) => (
              <button
                key={one.value}
                type="button"
                role="menuitemradio"
                aria-checked={chosen === one.value}
                aria-label={one.label}
                title={one.label}
                onClick={() => chooseAppearance(one.value)}
                className={`tap press flex h-8 w-8 items-center justify-center rounded-md ${chosen === one.value ? "bg-raised text-fg" : "text-muted hover:bg-raised hover:text-fg"}`}
              >
                <Icon as={APPEARANCE_ICON[one.value]} size={14} />
              </button>
            ))}
          </div>
          {link(href.setting("shortcuts"), Keyboard, "Keyboard shortcuts", close)}
          <span className="my-1 block h-px bg-edge" />
          {link(DOCS, BookOpen, "Documentation", close, true)}
          {link("/", MessagesSquare, "Open the sessions app", close)}
          {extras === null && (
            <>
              <span className="my-1 block h-px bg-edge" />
              <button type="button" role="menuitem" onClick={() => void store.signOut()} className={`${menuRow("center")} text-danger hover:bg-raised`}>
                <Icon as={LogOut} size={14} />
                Sign out
              </button>
            </>
          )}
        </>
      )}
    </Menu>
  );
}
