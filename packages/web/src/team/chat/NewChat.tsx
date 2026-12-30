import { Dot, Empty, Button, PanelBody, PanelNote, PanelRow, PanelSection, Popover, SearchInput, Stack } from "@reemoat/ui";
import { Pin, PinOff } from "lucide-react";
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { useApp } from "../context";
import { rightsOf } from "../roles";
import { AgentAvatar } from "../parts";
import { startBar } from "../agents/model";
import type { Agent } from "../types";
import { usable } from "./fresh";
import { chatErrorText } from "./words";

/** Whom to start a chat with, at the button that asked. */
export function NewChat({ anchor, onPick, onClose }: { anchor: RefObject<Element | null>; onPick: (agentId: string) => void; onClose: () => void }): ReactNode {
  const { store, state, ui } = useApp();
  const [needle, setNeedle] = useState("");
  const [pins, setPins] = useState<string[]>([]);
  const [refusal, setRefusal] = useState<string | null>(null);
  const w = state.workspace?.id ?? "";
  useEffect(() => {
    store.client.chat.pinnedAgents(w).then(setPins, () => setPins([]));
  }, [store, w]);
  const pinAgent = (agentId: string, on: boolean): void => {
    setRefusal(null);
    store.client.chat.pinAgent(w, agentId, on).then(setPins, (cause) => setRefusal(chatErrorText(cause)));
  };
  const all = state.agents.filter((one) => !one.archived);
  const found = all.filter((one) => one.name.toLowerCase().includes(needle.trim().toLowerCase()));
  const mine = (one: Agent): boolean => one.owner?.id === state.me?.id;
  const ordered = [...found].sort((a, b) => Number(usable(b)) - Number(usable(a)) || Number(pins.includes(b.id)) - Number(pins.includes(a.id)));
  const groups = [["My agents", ordered.filter(mine)], ["Others", ordered.filter((one) => !mine(one))]] as const;
  const pick = (agentId: string): void => {
    onClose();
    onPick(agentId);
  };
  return (
    <Popover anchor={anchor} label="New chat" width="18rem" onClose={onClose}>
      {all.length === 0 ? (
        <Empty
          action={
            rightsOf(state.workspace?.role).write ? (
              <Button
                size="sm"
                kind="primary"
                onClick={() => {
                  onClose();
                  ui.newAgent();
                }}
              >
                New agent
              </Button>
            ) : undefined
          }
        >
          There is no agent to talk to yet.
        </Empty>
      ) : (
        <Stack gap="s">
          <SearchInput label="Find an agent" placeholder="Find an agent" autoFocus value={needle} onChange={setNeedle} onKeyDown={(event) => {
            const first = groups.flatMap(([, list]) => list).find(usable);
            if (event.key === "Enter" && first !== undefined) pick(first.id);
          }} />
          <PanelBody>
            {groups.map(([heading, list]) =>
              list.length === 0 ? null : (
                <PanelSection key={heading} title={heading}>
                  {list.map((one) => (
                    <PanelRow
                      key={one.id}
                      slim
                      face={<AgentAvatar agent={one} size={20} />}
                      label={one.name}
                      faint={!usable(one)}
                      note={startBar(one) ?? undefined}
                      mark={one.online ? undefined : <span title="Offline"><span className="sr-only">offline</span><Dot tone="faint" /></span>}
                      onPress={() => usable(one) && pick(one.id)}
                      act={{ icon: pins.includes(one.id) ? PinOff : Pin, label: `${pins.includes(one.id) ? "Unpin" : "Pin"} ${one.name}`, onPress: () => pinAgent(one.id, !pins.includes(one.id)) }}
                    />
                  ))}
                </PanelSection>
              ),
            )}
          </PanelBody>
          {refusal !== null && <PanelNote role="alert">{refusal}</PanelNote>}
          {found.length === 0 && <PanelNote>No agent is called that.</PanelNote>}
        </Stack>
      )}
    </Popover>
  );
}
