import { Archive, Copy as CopyGlyph, Hash, Link2, MessageSquare, MoreHorizontal, MoveRight, PanelRight, Settings } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { IconButton } from "../../../ui/bits";
import { ActionMenu, type MenuItem } from "../../../ui/kit/ActionMenu";
import { useApp } from "../../context";
import { rightsOf } from "../../roles";
import { go, href, shareable } from "../../route";
import type { Agent, AgentDetail } from "../../types";
import { mayOf } from "../model";
import { copyText, toast, Trail } from "@reemoat/ui";
import { ArchiveDialog, moveToAnotherMachine } from "./acts";
import { Assign } from "./Assign";

/** "Agents ›" and the agent's name, which is the heading below it until the page is scrolled. */
export function Crumbs({ name, to }: { name: string | null; to?: string }): ReactNode {
  return (
    <Trail parent="Agents" to={href.section("team")}>
      {name !== null && (to === undefined ? name : <a href={to} className="hover:underline">{name}</a>)}
    </Trail>
  );
}

export function HeaderActions({
  agent,
  detail,
  docked,
  wide,
  onPanel,
  onSaved,
}: {
  agent: Agent;
  detail: AgentDetail | null;
  docked: boolean;
  wide: boolean;
  onPanel: () => void;
  onSaved: (agent: AgentDetail) => void;
}): ReactNode {
  const { state } = useApp();
  const rights = rightsOf(state.workspace?.role);
  const may = mayOf(agent);
  const archived = agent.archived === true;
  const [menu, setMenu] = useState(false);
  const [asking, setAsking] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const starts = may.start && !archived;

  const items: MenuItem[] = [];
  if (detail !== null && rights.write) items.push({ kind: "act", label: "Duplicate", icon: CopyGlyph, onPick: () => go(href.newAgent({ copy: agent.id })) });
  if (detail !== null) {
    items.push({ kind: "act", label: "Copy link", icon: Link2, onPick: () => copy(shareable(href.agent(agent.id)), "Link copied") });
    items.push({ kind: "act", label: "Copy ID", icon: Hash, onPick: () => copy(agent.id, "ID copied") });
  }
  if (detail !== null && may.secrets && !archived) {
    items.push({
      kind: "act",
      label: "Move to another machine…",
      icon: MoveRight,
      onPick: () => moveToAnotherMachine(agent.id),
    });
  }
  if (detail !== null) items.push({ kind: "act", label: "All settings", icon: Settings, onPick: () => go(href.agentSection(agent.id, "settings")) });
  if (may.edit && !archived) items.push({ kind: "line" }, { kind: "act", label: "Archive…", icon: Archive, danger: true, onPick: () => setAsking(true) });

  const copy = (text: string, done: string): void => void copyText(text).then((ok) => toast(ok ? "ok" : "error", ok ? done : "Copying failed"));

  return (
    <>
      {starts && rights.chat && <IconButton icon={MessageSquare} label={`Chat with ${agent.name}`} size="nav" onClick={() => go(href.newChat(agent.id))} />}
      {starts && rights.write && <Assign agent={agent} />}
      {items.length > 0 && (
        <>
          <IconButton ref={button} icon={MoreHorizontal} label="Agent actions" size="nav" haspopup="menu" expanded={menu} onClick={() => setMenu(!menu)} />
          {menu && <ActionMenu anchor={button} label="Agent actions" items={items} onClose={() => setMenu(false)} />}
        </>
      )}
      {wide && <IconButton icon={PanelRight} label="Properties" size="nav" active={docked} onClick={onPanel} />}
      {asking && <ArchiveDialog agent={agent} onSaved={onSaved} onClose={() => setAsking(false)} />}
    </>
  );
}
