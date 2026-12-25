import { Check, Link2, Mail, Pin, PinOff, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { Icon, IconButton, Menu, menuRow, MENU_HEADING, Monogram } from "../../ui/bits";
import { useApp } from "../context";
import { copy } from "../parts";
import { rightsOf } from "../roles";
import { go, href, shareable } from "../route";

/** The workspaces, pinned first as the server orders them, with what waits for this person. */
export function Switcher(): ReactNode {
  const { store, ui, state } = useApp();
  const current = state.workspace;
  const waiting = state.invitations.length;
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
          aria-label={`Workspace: ${current?.name ?? "none"}${waiting > 0 ? ", an invitation waits" : ""}`}
          className="tap press relative mb-1 rounded-md"
        >
          <Monogram name={current?.name ?? "?"} size="rail" className="bg-fg text-ink" />
          {waiting > 0 && <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-ink bg-brand" />}
        </button>
      )}
    >
      {(close) => (
        <>
          <p className={MENU_HEADING}>Workspaces</p>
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
          {waiting > 0 && <p className={MENU_HEADING}>Invitations</p>}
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
              <span className="text-2xs text-brand">View</span>
            </button>
          ))}
          <div className="my-1 h-px bg-edge" />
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
