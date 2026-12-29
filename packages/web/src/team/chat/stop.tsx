import { Confirm, Text } from "@reemoat/ui";
import { useEffect, type ReactNode } from "react";
import { useApp } from "../context";
import type { Chat } from "./model";

/** Stopping from a list asks once, as deleting does. */
export function StopAsk({ chat, title, onClose }: { chat: Chat; title: string; onClose: () => void }): ReactNode {
  const { store } = useApp();
  const run = chat.run;
  useEffect(() => {
    if (run === null) onClose();
  }, [run === null]);
  if (run === null) return null;
  return (
    <Confirm
      title="Stop run"
      confirm="Stop"
      danger
      onClose={onClose}
      onConfirm={() => {
        onClose();
        void store.chat.change(chat.id, (w, api) => api.stop(w, chat.id));
      }}
    >
      <Text>Stop the agent at work in “{title}”?</Text>
    </Confirm>
  );
}
