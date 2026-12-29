import { Button, Card, Inline, Text } from "@reemoat/ui";
import type { ReactNode } from "react";
import { useApp } from "../context";
import type { Chat } from "./model";

/** In the message box's place while the chat is archived. */
export function ArchivedBox({ chat }: { chat: Chat }): ReactNode {
  const { store } = useApp();
  return (
    <Card>
      <Inline justify="between" gap="s">
        <Text tone="muted">This chat is archived</Text>
        <Button size="sm" onClick={() => void store.chat.change(chat.id, (w, api) => api.patch(w, chat.id, { status: "active" }))}>Restore</Button>
      </Inline>
    </Card>
  );
}
