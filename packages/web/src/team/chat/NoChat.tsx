import { ArrowLeft, MessageSquarePlus } from "lucide-react";
import { Empty } from "@reemoat/ui";
import { useRef, useState, type ReactNode } from "react";
import { useApp } from "../context";
import { firstOf } from "../first";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { Scene } from "../scene/Scene";
import { usable } from "./fresh";
import type { Chat } from "./model";
import { askForAgent } from "./NeedAgent";
import { NewChat } from "./NewChat";

export function NoChat({ chats, missing, onNew }: { chats: readonly Chat[]; missing: boolean; onNew: (agentId: string) => void }): ReactNode {
  const { state } = useApp();
  const button = useRef<HTMLButtonElement | null>(null);
  const [adding, setAdding] = useState(false);
  const none = !chats.some((one) => one.status === "active");
  const usableNow = state.agents.filter(usable).length;
  const nobody = usableNow === 0;
  const fresh = !missing && none;
  const first = firstOf("chat", { writes: rightsOf(state.workspace?.role).write, agents: state.agents.length, usable: usableNow, tasks: state.tasks.length });
  const begin = (): void => (first.opens === "pick" ? setAdding(!adding) : askForAgent());
  const act = missing
    ? { icon: ArrowLeft, label: "Go to chats", fill: true, onPress: () => go(href.section("chat")) }
    : fresh && first.button !== null
      ? { icon: MessageSquarePlus, label: first.button, shortcut: "newChat", ref: button, haspopup: "dialog" as const, expanded: adding, onPress: begin }
      : undefined;
  return (
    <>
      <Empty page inset act={act} scene={fresh && first.film && <Scene name="chat" onPress={begin} />}>
        {missing ? "There is no such chat" : fresh && first.film ? "Ask your agents anything" : nobody && none ? "There is no agent to talk to yet" : none ? "There are no chats yet" : "Pick a conversation, or start a new one with +"}
      </Empty>
      {adding && <NewChat anchor={button} onPick={onNew} onClose={() => setAdding(false)} />}
    </>
  );
}
