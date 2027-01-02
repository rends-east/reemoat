import { Floating, listNavKey, menuRow, nextOptionIndex, typeahead, UnreadCount } from "@reemoat/ui";
import { BookOpen, Check, Keyboard, Link2, LogOut, Mail, MessagesSquare, Monitor, Moon, Pin, PinOff, Plus, Sun, SunMoon, User } from "lucide-react";
import { useRef, useState, useSyncExternalStore, type ComponentType, type KeyboardEvent, type ReactNode } from "react";
import { subscribeTheme } from "../../theme";
import { Icon, TAP_GROW_Y } from "../../ui/bits";
import { appearance, APPEARANCES, chooseAppearance } from "../account/appearance";
import { useApp } from "../context";
import { copy, PersonAvatar } from "../parts";
import { rightsOf } from "../roles";
import { go, href, shareable } from "../route";
import { countFigure, navCounts } from "./counts";
import { DOCS } from "./HelpMenu";
import { WorkspaceMark } from "./WorkspaceMark";

const APPEARANCE_ICON = { light: Sun, dark: Moon, system: Monitor } as const;

const ROW = `${menuRow("center")} tap text-fg hover:bg-hover focus-visible:bg-hover`;
const HEADING = "px-2 pt-1 pb-1 text-2xs font-semibold text-faint";

function Lead({ icon, children }: { icon?: ComponentType<{ size?: number | string; className?: string }>; children?: ReactNode }): ReactNode {
  return (
    <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center">
      {icon !== undefined ? <Icon as={icon} size={14} /> : children}
    </span>
  );
}

function Line(): ReactNode {
  return (
    <div role="separator" className="px-2 py-2">
      <div className="h-px bg-edge" />
    </div>
  );
}

function menuKeys(event: KeyboardEvent<HTMLElement>, typed: { text: string; at: number }): void {
  const panel = event.currentTarget;
  const held = document.activeElement as HTMLElement | null;
  const line = held?.closest("[data-line]") ?? null;
  const go = (next: HTMLElement | undefined): void => {
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    next.focus();
    next.scrollIntoView({ block: "nearest" });
  };
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    const across = Array.from(line?.querySelectorAll<HTMLElement>("button, a[href]") ?? []);
    if (across.length > 1) go(across[(across.indexOf(held!) + (event.key === "ArrowRight" ? 1 : across.length - 1)) % across.length]);
    return;
  }
  const rows = Array.from(panel.querySelectorAll<HTMLElement>("[data-row]"));
  const current = rows.findIndex((row) => row === held || (line !== null && row.closest("[data-line]") === line));
  const nav = listNavKey({ key: event.key, shiftKey: event.shiftKey, metaKey: event.metaKey, ctrlKey: event.ctrlKey, altKey: event.altKey, isComposing: event.nativeEvent.isComposing, keyCode: event.keyCode });
  if (nav !== null) {
    const at = nextOptionIndex(nav, current, rows.length);
    if (at !== null) go(rows[at]);
    return;
  }
  if (event.key.length !== 1 || event.metaKey || event.ctrlKey || event.altKey) return;
  const now = Date.now();
  const stale = now - typed.at > 700;
  if (event.key === " " && (stale || typed.text === "")) return;
  typed.text = stale ? event.key : typed.text + event.key;
  typed.at = now;
  const at = typeahead(rows.map((row) => row.dataset["label"] ?? ""), current, typed.text);
  if (at !== null) go(rows[at]);
}

export function Switcher({ labelled }: { labelled: boolean }): ReactNode {
  const { store, ui, state, extras } = useApp();
  const chosen = useSyncExternalStore(subscribeTheme, appearance);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const typed = useRef({ text: "", at: 0 });
  const current = state.workspace;
  const waiting = state.invitations.length;
  const unreadIn = (id: string): boolean => id !== current?.id && (state.elsewhere.get(id) ?? 0) > 0;
  const counts = navCounts(state, 0);
  const name = state.me?.name ?? "You";
  const address = state.members.find((one) => one.userId === state.me?.id)?.email ?? null;
  const pins = state.workspaces.some((workspace) => rightsOf(workspace.role).pin);
  const close = (): void => setOpen(false);
  const act = (label: string, icon: ComponentType<{ size?: number | string; className?: string }>, press: () => void): ReactNode => (
    <button type="button" role="menuitem" data-row="" data-label={label} onClick={() => (close(), press())} className={ROW}>
      <Lead icon={icon} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
  const link = (to: string, label: string, icon: ComponentType<{ size?: number | string; className?: string }>, away = false): ReactNode => (
    <a role="menuitem" data-row="" data-label={label} href={to} onClick={close} {...(away && { target: "_blank", rel: "noreferrer" })} className={ROW}>
      <Lead icon={icon} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {away && <span aria-hidden="true" className="text-faint">↗</span>}
    </a>
  );
  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => {
          if (!open) void store.loadInvitations();
          setOpen(!open);
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Workspace ${current?.name ?? "none"} and your account${counts.workspaces > 0 ? `, ${counts.workspaces} waiting` : ""}`}
        title={`${current?.name ?? "Workspace"} · ${name}`}
        className={`tap press relative mb-1 rounded-md ${labelled ? "" : `flex h-8 w-8 items-center justify-center hover:bg-hover aria-expanded:bg-chosen ${TAP_GROW_Y}`}`}
      >
        <span className="relative flex">
          <WorkspaceMark workspace={current} size={labelled ? "rail" : "small"} />
          {counts.workspaces > 0 && (
            <span role="img" aria-label={`${counts.workspaces} waiting in the workspaces`} className="absolute top-0 right-0 translate-x-1/2 -translate-y-1/2">
              <UnreadCount tone="nav">{countFigure(counts.workspaces)}</UnreadCount>
            </span>
          )}
        </span>
      </button>
      {open && (
        <Floating anchor={button} role="menu" label="Workspaces and your account" width="16.5rem" tab="close" onClose={close} onKeyDown={(event) => menuKeys(event, typed.current)} initialFocus={(panel) => panel.querySelector<HTMLElement>("[data-current]") ?? panel.querySelector<HTMLElement>("[data-row]")}>
          <p role="presentation" className={HEADING}>Workspaces</p>
          {state.workspaces.map((workspace) => (
            <div key={workspace.id} data-line="" className="flex items-center">
              <button
                type="button"
                role="menuitem"
                data-row=""
                data-label={workspace.name}
                {...(workspace.id === current?.id && { "data-current": "", "aria-current": "true" as const })}
                onClick={() => {
                  close();
                  if (workspace.id !== current?.id) go(href.workspace(workspace.slug));
                }}
                className={`${ROW} min-w-0 flex-1`}
              >
                <Lead><WorkspaceMark workspace={workspace} size="line" /></Lead>
                <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
                {unreadIn(workspace.id) && (
                  <span role="img" aria-label={`${state.elsewhere.get(workspace.id) ?? 0} unread`} className="shrink-0">
                    <UnreadCount tone="nav">{countFigure(state.elsewhere.get(workspace.id) ?? 0)}</UnreadCount>
                  </span>
                )}
                {workspace.id === current?.id && <Icon as={Check} size={14} />}
              </button>
              {pins && (
                <span className="flex w-7 shrink-0 justify-end pr-0.5 [@media(pointer:coarse)]:w-11 [@media(pointer:coarse)]:pr-0">
                  {rightsOf(workspace.role).pin && (
                    <button
                      type="button"
                      aria-label={`${workspace.pinned ? "Unpin" : "Pin"} ${workspace.name}`}
                      title={`${workspace.pinned ? "Unpin" : "Pin"} ${workspace.name}`}
                      aria-pressed={workspace.pinned}
                      onClick={() => void store.pin(workspace.id, !workspace.pinned)}
                      className={`tap press flex size-6 items-center justify-center rounded-sm hover:bg-hover hover:text-fg focus-visible:bg-hover [@media(pointer:coarse)]:size-11 ${workspace.pinned ? "text-fg" : "text-muted"}`}
                    >
                      <Icon as={workspace.pinned ? PinOff : Pin} size={14} />
                    </button>
                  )}
                </span>
              )}
            </div>
          ))}
          {waiting > 0 && <p role="presentation" className={HEADING}>Invitations</p>}
          {state.invitations.map((invitation) => (
            <button key={invitation.id} type="button" role="menuitem" data-row="" data-label={invitation.workspace.name} onClick={() => (close(), go(href.invite(invitation.id)))} className={ROW}>
              <Lead icon={Mail} />
              <span className="min-w-0 flex-1 truncate">{invitation.workspace.name}</span>
              <span className="text-2xs">View</span>
            </button>
          ))}
          {state.mayCreate && act("New workspace", Plus, () => ui.newWorkspace())}
          {current !== null && act("Copy workspace link", Link2, () => copy(shareable(href.workspace(current.slug)), "Link"))}
          <Line />
          <p role="presentation" className={HEADING}>Account</p>
          <div role="presentation" className={menuRow("center")}>
            <Lead><PersonAvatar name={name} size={20} /></Lead>
            <span className="max-w-[60%] shrink-0 truncate font-semibold">{name}</span>
            <span className="min-w-0 flex-1 truncate text-right text-muted">{address}</span>
          </div>
          {link(href.setting("profile"), "Profile", User)}
          <div role="group" aria-label="Appearance" data-line="" className={`${menuRow("center")} pr-px`}>
            <Lead icon={SunMoon} />
            <span className="min-w-0 flex-1 truncate">Appearance</span>
            <span className="flex shrink-0">
              {APPEARANCES.map((one) => (
                <button
                  key={one.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={chosen === one.value}
                  aria-label={one.label}
                  title={one.label}
                  {...(chosen === one.value && { "data-row": "", "data-label": "Appearance" })}
                  onClick={() => chooseAppearance(one.value)}
                  className={`tap press flex h-6 w-7 items-center justify-center rounded-sm [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11 ${chosen === one.value ? "bg-chosen text-fg" : "text-muted hover:bg-hover hover:text-fg"}`}
                >
                  <Icon as={APPEARANCE_ICON[one.value]} size={14} />
                </button>
              ))}
            </span>
          </div>
          {link(href.setting("shortcuts"), "Keyboard shortcuts", Keyboard)}
          {link(DOCS, "Documentation", BookOpen, true)}
          {link("/", "Open the sessions app", MessagesSquare)}
          {extras === null && (
            <>
              <Line />
              <button type="button" role="menuitem" data-row="" data-label="Sign out" onClick={() => (close(), void store.signOut())} className={`${menuRow("center")} tap text-danger hover:bg-danger/10 focus-visible:bg-danger/10`}>
                <Lead icon={LogOut} />
                Sign out
              </button>
            </>
          )}
        </Floating>
      )}
    </>
  );
}
