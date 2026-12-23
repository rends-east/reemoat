import { Check, ClipboardList, ListTodo, MessagesSquare, MoreVertical, Pencil, Pin, PinOff, Play, Puzzle, Square, Unlink } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type MutableRefObject, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { errorText } from "../http";
import { keyOf, type SessionRef } from "../ids";
import { entered } from "../keys";
import { store, type AppState } from "../store";
import { isParked, isResumable, isTerminal, parkedByOlderDaemon } from "../wire";
import { columnTitle, isFinal, taskOfSession } from "../board";
import { Icon, IconButton, MENU_HEADING, MENU_PANEL, menuRow, menuSpot, useListKeys } from "./bits";
import { attachSession, detachSession } from "./board/actions";
import { useBoard } from "./board/useBoard";
import { useDismissible } from "./overlay";
import { toast } from "./Toast";
import { pluginFailure, sessionActions } from "../plugins";

/** Resolves rather than rejects: a failure is toasted and the store re-synced. */
export function resumeSession(sessionRef: SessionRef): Promise<void> {
  const daemon = store.daemonFor(sessionRef.machineId);
  if (daemon === undefined) return Promise.resolve();
  return daemon
    .resumeSession(sessionRef.sessionId)
    .then((result) => {
      store.applySnapshot(sessionRef, result.session);
    })
    .catch((cause: unknown) => {
      toast("error", cause instanceof Error ? cause.message : String(cause));
      void store.resume("action-failed");
    });
}

export interface MenuPoint {
  x: number;
  y: number;
}

export function SessionMenu({
  sessionRef,
  state,
  onRename,
  onOpenTasks,
  opener,
  size = "lg",
}: {
  sessionRef: SessionRef;
  state: AppState;
  onRename: () => void;
  /** Opens the background-tasks panel; absent on a list row (Q3.631). */
  onOpenTasks?: () => void;
  /** Filled in here so the row's right click opens this menu at the pointer (Q3.759). */
  opener?: MutableRefObject<((at: MenuPoint) => void) | null>;
  size?: "sm" | "lg";
}): ReactNode {
  const [open, setOpen] = useState(false);
  // The same panel, its rows swapped for this machine's tasks: a second pop-up would be a second layer for Escape to choose between.
  const [attaching, setAttaching] = useState(false);
  const [at, setAt] = useState<MenuPoint>({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const tasks = useBoard();
  // A session is attached on its own machine only, and only where that daemon keeps tasks.
  const attachable = tasks.supported.has(sessionRef.machineId);
  const attachedTo = taskOfSession(tasks.tasks, sessionRef);
  const openTasksHere = tasks.tasks.filter(
    (entry) => entry.machineId === sessionRef.machineId && !isFinal(tasks.board.board, entry.column) && entry !== attachedTo,
  );
  const { panelRef, onKeyDown } = useListKeys(open, boxRef);
  const row = state.rowsByKey.get(keyOf(sessionRef));
  const session = row?.snapshot;
  // A parked session gets no Resume, since a message is the way back, unless an older daemon parked it (Q2.224, Q7.103).
  const canResume =
    session !== undefined &&
    isTerminal(session.status) &&
    isResumable(session) &&
    (!isParked(session) || parkedByOlderDaemon(session));
  const pinned = session?.pinned === true;
  // Only where the daemon can turn it off and the machine allows it at all: under an off machine it would switch nothing (Q2.244).
  const machineAllows = state.machines.find((one) => one.id === sessionRef.machineId)?.agentMessaging === true;
  const peerMessages = machineAllows ? session?.peerMessages : undefined;

  // Pointerdown rather than blur, which fires before a menu button's click lands; Escape belongs to overlay.ts.
  useDismissible("menu", () => setOpen(false), open);

  const openAt = (point: MenuPoint): void => {
    setAt(point);
    setAttaching(false);
    setOpen(true);
  };
  useEffect(() => {
    if (opener === undefined) return;
    opener.current = openAt;
    return () => {
      opener.current = null;
    };
  });

  // Fixed and portaled, so it is placed against the window, never clipped by the rail's scroller.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!open || panel === null) return;
    const spot = menuSpot(at, panel.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight });
    panel.style.left = `${spot.left}px`;
    panel.style.top = `${spot.top}px`;
  }, [open, at, attaching, panelRef]);

  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null): boolean =>
      target instanceof Node && (boxRef.current?.contains(target) === true || panelRef.current?.contains(target) === true);
    const close = (event: Event): void => {
      if (!inside(event.target)) setOpen(false);
    };
    // A fixed panel would stay put while its row scrolls away; a transcript streaming beside it is not its row.
    const scrolled = (event: Event): void => {
      const box = boxRef.current;
      if (box !== null && event.target instanceof Node && event.target.contains(box)) setOpen(false);
    };
    const shut = (): void => setOpen(false);
    window.addEventListener("pointerdown", close);
    window.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", shut);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", shut);
    };
  }, [open, panelRef]);

  const run = (action: "stop" | "resume"): void => {
    if (busy) return;
    if (action === "resume") {
      setBusy(true);
      void resumeSession(sessionRef).finally(() => setBusy(false));
      return;
    }
    const daemon = store.daemonFor(sessionRef.machineId);
    if (daemon === undefined) return;
    setBusy(true);
    void daemon
      .stopSession(sessionRef.sessionId)
      .then((result) => store.applySnapshot(sessionRef, result.session))
      .catch((cause: unknown) => {
        toast("error", cause instanceof Error ? cause.message : String(cause));
        void store.resume("action-failed");
      })
      .finally(() => setBusy(false));
  };

  const setMeta = (
    patch: { pinned?: boolean; rank?: number | null; peerMessages?: boolean },
    whatDidNotHappen: string,
  ): void => {
    const issued = store.setSessionMeta(sessionRef, patch, (message) => toast("error", message));
    if (!issued) toast("error", `That machine is not reachable right now, ${whatDidNotHappen}`);
  };

  // Read from the store's copy: a fetch per row would be a request per session per poll.
  const offers = sessionActions(state.pluginsByMachine.get(sessionRef.machineId) ?? []);

  const press = (pluginId: string, actionId: string): void => {
    const daemon = store.daemonFor(sessionRef.machineId);
    if (daemon === undefined) {
      toast("error", "That machine is not reachable right now, so the action did not run.");
      return;
    }
    setBusy(true);
    void daemon
      .pluginAction(pluginId, actionId, { session: sessionRef.sessionId })
      .then((answer) => {
        // A toast either way, never a navigation: a plugin does not choose where somebody goes.
        toast(
          answer.result.kind === "toast" && answer.result.tone === "danger" ? "error" : "ok",
          answer.result.kind === "toast" ? answer.result.text : "Done",
        );
      })
      .catch((cause: unknown) => toast("error", pluginFailure(cause)))
      .finally(() => setBusy(false));
  };

  if (session === undefined) return null;

  return (
    <div ref={boxRef} className="relative shrink-0">
      <IconButton
        icon={MoreVertical}
        label="Session actions"
        size={size}
        disabled={busy}
        expanded={open}
        haspopup="menu"
        // Down and right of the kebab's corner, like a right click (Q3.759).
        onClick={() => {
          if (open) {
            setOpen(false);
            return;
          }
          const rect = boxRef.current?.getBoundingClientRect();
          openAt({ x: rect?.left ?? 0, y: (rect?.bottom ?? 0) + 4 });
        }}
      />
      {open &&
        createPortal(
        <div
          ref={panelRef}
          onKeyDown={onKeyDown}
          tabIndex={-1}
          role="menu"
          // `data-no-drag`: React bubbles a press here through the portal to the row, which would arm its drag.
          data-no-drag
          className={`fixed top-0 left-0 w-52 max-w-[calc(100vw-1rem)] ${MENU_PANEL}`}
        >
          {attaching && (
            <>
              <div className={MENU_HEADING}>Attach to task</div>
              {attachedTo !== null && (
                <MenuItem
                  icon={Unlink}
                  label="Detach"
                  note={attachedTo.task.title}
                  onClick={() => {
                    setOpen(false);
                    void detachSession(attachedTo, sessionRef);
                  }}
                />
              )}
              {openTasksHere.map((entry) => (
                <MenuItem
                  key={entry.task.id}
                  icon={ClipboardList}
                  label={entry.task.title}
                  note={columnTitle(tasks.board.board, entry.column)}
                  onClick={() => {
                    setOpen(false);
                    void attachSession(entry, sessionRef);
                  }}
                />
              ))}
              {openTasksHere.length === 0 && attachedTo === null && (
                <p className="px-2.5 py-1.5 text-xs text-muted">No open task on this machine.</p>
              )}
            </>
          )}
          {/* Close this menu first: both register on overlay.ts's LIFO stack, so Escape would close the wrong one. */}
          {!attaching && onOpenTasks !== undefined && (
            <MenuItem
              icon={ListTodo}
              label="Background tasks"
              haspopup="dialog"
              onClick={() => {
                setOpen(false);
                onOpenTasks();
              }}
            />
          )}
          {!attaching && (
            <>
          <MenuItem
            icon={Pencil}
            label="Rename"
            onClick={() => {
              setOpen(false);
              onRename();
            }}
          />
          <MenuItem
            icon={pinned ? PinOff : Pin}
            label={pinned ? "Unpin" : "Pin"}
            onClick={() => {
              setOpen(false);
              setMeta({ pinned: !pinned }, "so the pin was not changed.");
            }}
          />
          {/* Stays open: the panel's rows become this machine's tasks. Absent on a daemon that keeps none. */}
          {attachable && (
            <MenuItem icon={ClipboardList} label="Attach to task" note={attachedTo?.task.title} onClick={() => setAttaching(true)} />
          )}
          {/* The mark follows the daemon's snapshot, never the press: the store draws only a pin or a position early. */}
          {peerMessages !== undefined && (
            <MenuCheckItem
              icon={MessagesSquare}
              label="Agent messaging"
              checked={peerMessages}
              onClick={() => {
                setOpen(false);
                setMeta({ peerMessages: !peerMessages }, "so agent messaging was not changed.");
              }}
            />
          )}

          {/* Plugins sit above the separator so Stop stays the last row whatever is installed. */}
          {offers.length > 0 && <div className="my-1 border-t border-edge/60" />}
          {offers.map((offer) => (
            <MenuItem
              key={`${offer.plugin.id}:${offer.actionId}`}
              icon={Puzzle}
              label={offer.title}
              note={offer.plugin.name}
              onClick={() => {
                setOpen(false);
                press(offer.plugin.id, offer.actionId);
              }}
            />
          ))}

          {(canResume || !isTerminal(session.status) || isParked(session)) && (
            <div className="my-1 border-t border-edge/60" />
          )}

          {canResume && (
            <MenuItem
              icon={Play}
              label="Resume"
              onClick={() => {
                setOpen(false);
                run("resume");
              }}
            />
          )}
          {/* isParked keeps Stop on a parked session, which is terminal but can still be ended. */}
          {(!isTerminal(session.status) || isParked(session)) && (
            <MenuItem
              icon={Square}
              label="Stop"
              tone="danger"
              onClick={() => {
                setOpen(false);
                run("stop");
              }}
            />
          )}
            </>
          )}
        </div>,
          document.body,
        )}
    </div>
  );
}

function MenuItem({
  icon,
  label,
  note,
  onClick,
  tone = "plain",
  disabled = false,
  haspopup,
}: {
  icon: ComponentType<{ size?: number | string; className?: string }>;
  label: string;
  /** Whose row this is; a separate element so the plugin's name truncates before the verb. */
  note?: string;
  onClick: () => void;
  tone?: "plain" | "danger";
  disabled?: boolean;
  haspopup?: "dialog";
}): ReactNode {
  return (
    <button
      role="menuitem"
      aria-haspopup={haspopup}
      onClick={onClick}
      disabled={disabled}
      title={note === undefined ? label : `${label} · ${note}`}
      className={`${menuRow("center")} disabled:pointer-events-none disabled:text-faint ${
        tone === "danger" ? "text-danger hover:bg-danger/10" : "text-fg hover:bg-raised"
      }`}
    >
      <Icon as={icon} size={13} className="shrink-0" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {note !== undefined && (
        <span className="min-w-0 max-w-[45%] shrink-0 truncate text-2xs text-muted">{note}</span>
      )}
    </button>
  );
}

/** A setting of this session rather than an act on it; `checked` is what the daemon last said. Q3.675. */
function MenuCheckItem({
  icon,
  label,
  checked,
  onClick,
}: {
  icon: ComponentType<{ size?: number | string; className?: string }>;
  label: string;
  checked: boolean;
  onClick: () => void;
}): ReactNode {
  return (
    <button
      role="menuitemcheckbox"
      aria-checked={checked}
      onClick={onClick}
      title={label}
      className={`${menuRow("center")} text-fg hover:bg-raised`}
    >
      <Icon as={icon} size={13} className="shrink-0" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="inline-flex w-4 shrink-0 justify-center">{checked && <Icon as={Check} size={13} />}</span>
    </button>
  );
}

/** The longest title the daemon accepts; it answers 400 above this. */
export const MAX_TITLE_CHARS = 120;

/** Shared inline rename: only Enter saves, a press elsewhere cancels like Escape (Q3.761); empty commits as null, and the daemon's snapshot is folded back. */
export function RenameField({
  sessionRef,
  current,
  placeholder,
  onDone,
  className = "",
}: {
  sessionRef: SessionRef;
  current: string | null;
  placeholder: string;
  onDone: () => void;
  /** Where the box sits against the name it replaces; the text itself never moves (Q3.665). */
  className?: string;
}): ReactNode {
  const [value, setValue] = useState(current ?? "");

  const commit = (raw: string): void => {
    onDone();
    const next = raw.trim();
    if (next === (current ?? "").trim()) return;
    const daemon = store.daemonFor(sessionRef.machineId);
    if (daemon === undefined) {
      toast("error", "That machine is not reachable right now, so the new name was not saved.");
      return;
    }
    void daemon
      .setSessionMeta(sessionRef.sessionId, { title: next.length === 0 ? null : next })
      .then((result) => store.applySnapshot(sessionRef, result.session))
      .catch((cause: unknown) => toast("error", errorText(cause)));
  };

  // The hidden copy sizes the grid cell, so the box hugs what is typed and is one text line tall.
  return (
    <span className={`inline-grid min-w-0 max-w-full ${className}`}>
      <span aria-hidden={true} className="invisible col-start-1 row-start-1 overflow-hidden px-1 text-sm whitespace-pre">
        {`${value.length > 0 ? value : placeholder}\u00a0`}
      </span>
      <input
        value={value}
        autoFocus
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setValue(event.target.value)}
        onBlur={onDone}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (entered(event)) {
            event.preventDefault();
            commit(event.currentTarget.value);
          }
          if (event.key === "Escape") onDone();
        }}
        maxLength={MAX_TITLE_CHARS}
        enterKeyHint="done"
        placeholder={placeholder}
        aria-label="Session name"
        className="no-focus-ring col-start-1 row-start-1 h-[var(--text-sm--line-height)] w-full min-w-0 rounded-sm border-0 bg-transparent px-1 py-0 text-sm outline-none ring-1 ring-edge-strong"
      />
    </span>
  );
}
