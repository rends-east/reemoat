import { PanelBody, PanelDetail, PanelRow, PanelSection, Popover, UnreadCount } from "@reemoat/ui";
import { Square } from "lucide-react";
import type { ReactNode, RefObject } from "react";
import { useApp } from "../context";
import { AgentAvatar } from "../parts";
import { go, href } from "../route";
import { useChats } from "./box";
import { rowState } from "./fresh";
import { titleOf, type Chat } from "./model";

const LISTED = 20;

/** The chats under the window's title: a press opens one here, a working one can be stopped. */
export function WindowList({ anchor, open, onPick, onStop, onClose }: { anchor: RefObject<Element | null>; open: string | null; onPick: (chatId: string) => void; onStop: (chat: Chat) => void; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const { chats, feeds } = useChats(store.chat);
  const recent = (chats ?? []).filter((one) => one.status === "active").sort((a, b) => b.lastAt - a.lastAt).slice(0, LISTED);
  const leave = (act: () => void): void => {
    onClose();
    act();
  };
  return (
    <Popover anchor={anchor} label="Chats" width="20rem" holds="rows" onClose={onClose}>
      <PanelBody>
        <PanelSection label="Chats">
          {recent.map((one) => {
            const agent = state.agents.find((each) => each.id === one.agentId);
            const machine = agent?.online === false ? (state.machines.find((each) => each.id === agent.machineId)?.name ?? "") : null;
            return (
              <PanelRow
                key={one.id}
                slim
                face={<AgentAvatar agent={agent} size={20} />}
                label={titleOf(one, feeds.get(one.id))}
                active={one.id === open}
                strong={one.unread > 0}
                detail={<PanelDetail>{`${agent?.name ?? "Unknown agent"} · ${rowState(one, machine)}`}</PanelDetail>}
                mark={one.unread > 0 ? <UnreadCount>{one.unread}</UnreadCount> : undefined}
                onPress={() => leave(() => onPick(one.id))}
                act={one.run === null ? undefined : { icon: Square, label: "Stop", onPress: () => leave(() => onStop(one)) }}
              />
            );
          })}
          <PanelRow label="All chats" onPress={() => leave(() => go(href.section("chat")))} />
        </PanelSection>
      </PanelBody>
    </Popover>
  );
}
