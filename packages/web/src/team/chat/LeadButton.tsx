import { MessageSquare } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { FormRow } from "@reemoat/ui";
import { Button, Icon } from "../../ui/bits";
import { useApp } from "../context";
import { go, href } from "../route";

/** Opens the lead's chat, which is one person's: to anybody else it says so. */
export function LeadButton({ projectId, leadId, row = false }: { projectId: string; leadId: string; row?: boolean }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [owner, setOwner] = useState<string | null>(null);
  useEffect(() => {
    store.client.chat.leadChat(w, projectId).then((view) => setOwner(view.ownerId), () => setOwner(null));
  }, [store, w, projectId, leadId]);
  if (owner !== null && owner !== state.me?.id) {
    if (row) return <FormRow label={`The lead's chat is with ${state.members.find((one) => one.userId === owner)?.name || "somebody else"}.`} />;
    return <p className="my-3 text-xs text-muted">The lead's chat is with {state.members.find((one) => one.userId === owner)?.name || "somebody else"}.</p>;
  }
  const open = (): void =>
    void store.act(async (workspace) => {
      const chat = await store.client.chat.openLeadChat(workspace, projectId);
      await store.chat.load();
      go(href.chat(chat.id));
    });
  if (row) return <FormRow kind="act" label="Chat with the lead" onPress={open} />;
  return (
    <Button size="sm" className="my-3" onClick={open}>
      <Icon as={MessageSquare} size={13} />
      Chat with the lead
    </Button>
  );
}
