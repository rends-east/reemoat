import { PanelBody, PanelDetail, PanelRow, PanelSection, Popover, UnreadCount } from "@reemoat/ui";
import { Square } from "lucide-react";
import type { ReactNode, RefObject } from "react";
import { useApp } from "../context";
import { AgentAvatar } from "../parts";
import { go, href } from "../route";
import { NEED_AGENT } from "../first";
import { rightsOf } from "../roles";
import { useChats } from "./box";
import { markForChat } from "./forChat";
import { rowState } from "./fresh";
import { titleOf, type Chat } from "./model";
import { assistantName, useWaiting, WAITING, waitingAgent, waitingOwner, waitingTitle } from "./waiting";

const LISTED = 20;

export function WindowList({ anchor, open, onPick, onStop, onClose }: { anchor: RefObject<Element | null>; open: string | null; onPick: (chatId: string) => void; onStop: (chat: Chat) => void; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const { chats, feeds } = useChats(store.chat);
  const stored = useWaiting(waitingOwner(state.me?.id ?? "", state.workspace?.id ?? ""));
  const pending = stored !== null && stored.done === undefined ? stored : null;
  const name = assistantName(state.agents);
  const recent = (chats ?? []).filter((one) => one.status === "active").sort((a, b) => b.lastAt - a.lastAt).slice(0, LISTED);
  const leave = (act: () => void): void => {
    onClose();
    act();
  };
  return (
    <Popover anchor={anchor} label="Chats" width="20rem" holds="rows" onClose={onClose}>
      <PanelBody>
        <PanelSection label="Chats">
          {pending !== null && (
            <PanelRow
              slim
              face={<AgentAvatar agent={waitingAgent(pending, name)} size={20} />}
              label={waitingTitle(pending)}
              active={open === WAITING}
              detail={<PanelDetail>{`${name} · ${pending.messages.length > 0 ? "Waiting for its machine" : "No messages yet"}`}</PanelDetail>}
              onPress={() => leave(() => onPick(WAITING))}
            />
          )}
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
          {rightsOf(state.workspace?.role).write && (
            <PanelRow
              label={NEED_AGENT.custom}
              onPress={() =>
                leave(() => {
                  markForChat(state.workspace?.id ?? "");
                  go(href.newAgent());
                })
              }
            />
          )}
        </PanelSection>
      </PanelBody>
    </Popover>
  );
}
