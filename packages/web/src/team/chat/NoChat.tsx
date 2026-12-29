import { Button, Icon, Stack, Text } from "@reemoat/ui";
import { MessageSquare } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { useApp } from "../context";
import { rightsOf } from "../roles";
import { usable } from "./fresh";
import type { Chat } from "./model";
import { NewChat } from "./NewChat";

/** The chat page's place for a conversation when none stands there: centred, with the one act that fills it. */
export function NoChat({ chats, missing, onNew }: { chats: readonly Chat[]; missing: boolean; onNew: (agentId: string) => void }): ReactNode {
  const { state, ui } = useApp();
  const button = useRef<HTMLButtonElement | null>(null);
  const [adding, setAdding] = useState(false);
  const none = !chats.some((one) => one.status === "active");
  const nobody = !state.agents.some(usable);
  const words = missing ? "There is no such chat." : nobody && none ? "There is no agent to talk to yet." : none ? "No chats yet." : "Pick a conversation, or start a new one with +.";
  return (
    <div className="flex flex-1 flex-col items-center justify-center text-center">
      <Stack gap="s" align="center">
        <Text tone="faint">
          <Icon as={MessageSquare} size={20} />
        </Text>
        <Text tone="muted" as="p">{words}</Text>
        {!missing && none && !nobody && (
          <Button ref={button} size="sm" kind="primary" haspopup="dialog" expanded={adding} onClick={() => setAdding(!adding)}>
            New chat
          </Button>
        )}
        {!missing && none && nobody && rightsOf(state.workspace?.role).write && (
          <Button size="sm" kind="primary" onClick={ui.newAgent}>
            New agent
          </Button>
        )}
      </Stack>
      {adding && <NewChat anchor={button} onPick={onNew} onClose={() => setAdding(false)} />}
    </div>
  );
}
