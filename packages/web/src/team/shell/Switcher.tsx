import { UnreadCount } from "@reemoat/ui";
import { countFigure, navCounts } from "./counts";
import { Check, Link2, Mail, Pin, PinOff, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { Icon, IconButton, Menu, menuRow } from "../../ui/bits";
import { useApp } from "../context";
import { copy, SMALL_HEADING } from "../parts";
import { rightsOf } from "../roles";
import { go, href, shareable } from "../route";
import { WorkspaceMark } from "./WorkspaceMark";

/** The workspaces, pinned first as the server orders them, with what waits for this person. */
export function Switcher(): ReactNode {
  const { store, ui, state } = useApp();
  const current = state.workspace;
  const waiting = state.invitations.length;
  const unreadIn = (id: string): boolean => id !== current?.id && (state.elsewhere.get(id) ?? 0) > 0;
  const counts = navCounts(state, 0);
  return (
    <Menu
      panelClassName="w-72"
      trigger={(open, toggle) => (
        <button
          type="button"
          onClick={() => {
            if (!open) void store.loadInvitations();
            toggle();
          }}
          aria-expanded={open}
          aria-label={`Workspace: ${current?.name ?? "none"}${counts.workspaces > 0 ? `, ${counts.workspaces} waiting` : ""}`}
          className="tap press relative mb-1 rounded-md"
        >
          <WorkspaceMark workspace={current} />
          {counts.workspaces > 0 && (
            <span role="img" aria-label={`${counts.workspaces} waiting in the workspaces`} className="absolute top-0 right-0 translate-x-1/2 -translate-y-1/2">
              <UnreadCount tone="nav">{countFigure(counts.workspaces)}</UnreadCount>
            </span>
          )}
        </button>
      )}
    >
      {(close) => (
        <>
          <p className={`${SMALL_HEADING} px-2.5 py-1.5`}>Workspaces</p>
          {state.workspaces.map((workspace) => (
            <div key={workspace.id} className="flex items-center">
              <button
                type="button"
                onClick={() => {
                  close();
                  if (workspace.id !== current?.id) go(href.workspace(workspace.slug));
                }}
                className={`${menuRow("center")} min-w-0 flex-1 hover:bg-raised`}
              >
                <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
                {unreadIn(workspace.id) && (
                  <span role="img" aria-label={`${state.elsewhere.get(workspace.id) ?? 0} unread`} className="shrink-0">
                    <UnreadCount tone="nav">{countFigure(state.elsewhere.get(workspace.id) ?? 0)}</UnreadCount>
                  </span>
                )}
                {workspace.id === current?.id && <Icon as={Check} size={14} />}
              </button>
              {rightsOf(workspace.role).pin && (
                <IconButton
                  icon={workspace.pinned ? PinOff : Pin}
                  label={`${workspace.pinned ? "Unpin" : "Pin"} ${workspace.name}`}
                  size="sm"
                  active={workspace.pinned}
                  onClick={() => void store.pin(workspace.id, !workspace.pinned)}
                />
              )}
            </div>
          ))}
          {waiting > 0 && <p className={`${SMALL_HEADING} px-2.5 py-1.5`}>Invitations</p>}
          {state.invitations.map((invitation) => (
            <button
              key={invitation.id}
              type="button"
              onClick={() => {
                close();
                go(href.invite(invitation.id));
              }}
              className={`${menuRow("center")} hover:bg-raised`}
            >
              <Icon as={Mail} size={14} />
              <span className="min-w-0 flex-1 truncate">{invitation.workspace.name}</span>
              <span className="text-2xs hover:underline underline-offset-3">View</span>
            </button>
          ))}
          <div className="my-1 h-px bg-edge" />
          {state.mayCreate && (
            <button
              type="button"
              onClick={() => {
                close();
                ui.newWorkspace();
              }}
              className={`${menuRow("center")} hover:bg-raised`}
            >
              <Icon as={Plus} size={14} />
              New workspace
            </button>
          )}
          {current !== null && (
            <button
              type="button"
              onClick={() => {
                close();
                copy(shareable(href.workspace(current.slug)), "Link");
              }}
              className={`${menuRow("center")} hover:bg-raised`}
            >
              <Icon as={Link2} size={14} />
              Copy workspace link
            </button>
          )}
        </>
      )}
    </Menu>
  );
}
