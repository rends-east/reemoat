import { useKept } from "../kept";
import { Empty, Button as KitButton, Confirm, FootActs, FormGroup, FormRow, List, ListRow, QuietPick, Stack, Text, useSettled } from "@reemoat/ui";
import { Plus, Terminal, Globe, ArrowLeft, RotateCw, Server as ServerGlyph } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Icon, Skeleton } from "../../ui/bits";
import { RowActions } from "../../ui/kit/RowActions";
import { toast } from "../../ui/Toast";
import { AgentName } from "../agents/AgentLink";
import { mayOf } from "../agents/model";
import { useApp } from "../context";
import { go, href } from "../route";
import { ConfirmAct, SettingsBody, SettingsGroup, ViewOnly } from "../settings/kit";
import { SubPage } from "../settings/SubPage";
import { KIND_WORDS, refusalWords, usedWords } from "./model";
import { ServerForm } from "./ServerForm";
import { ServerShown } from "./ServerShown";
import type { Server } from "./types";
import type { Agent } from "../types";

const lost = (agents: number): string => (agents === 0 ? "This cannot be undone." : `${agents === 1 ? "1 agent loses it" : `${agents} agents lose it`}. This cannot be undone.`);

const writes = (role: string | undefined): boolean => role === "owner" || role === "admin";
const all = (): void => go(href.setting("mcp"));
const add = (): void => go(href.setting("mcp", "new"));

function useLibrary(): { servers: Server[] | null; failed: string | null; load: () => Promise<void> } {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [held, setServers] = useKept<Server[]>(`tools ${w}`);
  const [failed, setFailed] = useState<string | null>(null);
  const load = async (): Promise<void> => {
    try {
      setServers(await store.client.tools.list(w));
      setFailed(null);
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setFailed(refusalWords(cause));
    }
  };
  useEffect(() => void load(), [store, w, state.serverTick, state.extensionTick]);
  const settled = useSettled(held !== null || failed !== null);
  return { servers: settled ? held : null, failed: settled ? failed : null, load };
}

export function ToolsSection(): ReactNode {
  const { store, state } = useApp();
  const { servers, failed, load } = useLibrary();
  const [deleting, setDeleting] = useState<Server | null>(null);
  const may = writes(state.workspace?.role);
  return (
    <SettingsBody
      title="Shared MCP tools"
      actions={
        may && servers?.length !== 0 && (
          <KitButton size="sm" kind="primary" icon={Plus} onClick={add}>Add server</KitButton>
        )
      }
    >
      {!may && <ViewOnly />}
      {servers === null ? (
        failed === null ? <Skeleton rows={4} /> : <Empty page act={{ icon: RotateCw, label: "Try again", onPress: () => void load(), fill: true }}>The tools did not load</Empty>
      ) : servers.length === 0 ? (
        <Empty page act={may ? { icon: ServerGlyph, label: "Add a server", onPress: add } : undefined}>There are no shared MCP servers yet</Empty>
      ) : (
        <SettingsGroup title="Shared servers">
          <List>
            {servers.map((server) => (
              <ListRow
                key={server.id}
                lead={<Icon as={server.kind === "command" ? Terminal : Globe} size={16} className="text-muted" />}
                title={<a href={href.tool(server.id)} className="after:absolute after:inset-0 wrap-anywhere">{server.name}</a>}
                note={`${KIND_WORDS[server.kind]} · ${usedWords(server.agents)}`}
                {...(may && { menu: <RowActions label={`Actions for ${server.name}`} items={[{ kind: "act", label: "Delete…", danger: true, onPick: () => setDeleting(server) }]} /> })}
              />
            ))}
          </List>
        </SettingsGroup>
      )}
      {deleting !== null && (
        <ConfirmAct
          title={`Delete ${deleting.name}?`}
          words={lost(deleting.agents)}
          act="Delete"
          onAct={() => void store.client.tools.remove(state.workspace?.id ?? "", deleting.id).then(load, (cause: unknown) => toast("error", refusalWords(cause)))}
          onClose={() => setDeleting(null)}
        />
      )}
    </SettingsBody>
  );
}

const library = { back: href.setting("mcp"), name: "Shared MCP tools" };

export function NewTool(): ReactNode {
  const { state } = useApp();
  return (
    <SubPage title="New tool server" {...library}>
        {writes(state.workspace?.role) ? (
          <ServerForm server={null} onSaved={(saved) => go(href.tool(saved.id))} />
        ) : (
          <Empty page>Only the workspace's owner and admins add tool servers to the library</Empty>
        )}
    </SubPage>
  );
}

export function ToolPage({ id }: { id: string }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const { servers, failed, load } = useLibrary();
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const server = servers?.find((one) => one.id === id);
  const may = writes(state.workspace?.role);
  const [given, setGiven] = useState<string[]>([]);
  const readGiven = async (): Promise<void> => {
    if (server === undefined || server.agentId !== null) return;
    try {
      setGiven(await store.client.tools.agents(w, id));
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else toast("error", refusalWords(cause));
    }
  };
  useEffect(() => void readGiven(), [store, w, id, server?.agents, server?.agentId, state.extensionTick]);
  const holders = state.agents.filter((one) => given.includes(one.id));
  const foreign = holders.some((one) => one.owner?.id !== state.me?.id);

  return (
    <SubPage title={server?.name ?? "Tool server"} {...library}>
        {servers === null ? (
          failed === null ? <Skeleton rows={4} /> : <Empty page act={{ icon: RotateCw, label: "Try again", onPress: () => void load(), fill: true }}>{failed}</Empty>
        ) : server === undefined ? (
          <Empty page act={{ icon: ArrowLeft, label: "Go to shared MCP tools", onPress: () => go(href.setting("mcp")), fill: true }}>There is no such server. It may have been deleted</Empty>
        ) : (
          <>
            <p className="text-xs text-muted">
              {KIND_WORDS[server.kind]} · {usedWords(server.agents)}
            </p>
            {server.agentId === null && <Holders server={server} holders={holders} may={may} onChange={() => (void readGiven(), void load())} />}
            {may ? (
              <>
                <ServerForm key={server.id} server={server} onSaved={() => (toast("ok", "Saved"), void load())} />
                {foreign && <Text role="small" tone="muted" as="p">Its owner accepts a change again.</Text>}
                {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
                <FootActs danger={{ label: "Delete the server", onPress: () => setArmed(true) }} />
                {armed && (
                  <Confirm
                    title={`Delete ${server.name}?`}
                    confirm="Delete"
                    danger
                    onClose={() => setArmed(false)}
                    onConfirm={async () => {
                      setArmed(false);
                      try {
                        await store.client.tools.remove(w, id);
                        all();
                      } catch (cause) {
                        setError(refusalWords(cause));
                      }
                    }}
                  >
                    <Text as="p">{lost(server.agents)}</Text>
                  </Confirm>
                )}
              </>
            ) : server.command !== undefined || server.url !== undefined ? (
              <ServerShown server={server} />
            ) : (
              <p className="text-sm text-muted">What it runs or reaches is shown to who may change it, and to a machine's owner who is asked to accept it.</p>
            )}
          </>
        )}
    </SubPage>
  );
}

function Holders({ server, holders, may, onChange }: { server: Server; holders: Agent[]; may: boolean; onChange: () => void }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const held = new Set(holders.map((one) => one.id));
  const spare = state.agents.filter((one) => !one.archived && !held.has(one.id) && mayOf(one).edit);
  const act = (work: () => Promise<unknown>): void =>
    void work().then(onChange, (cause: unknown) => (ApiError.isApiError(cause) && cause.status === 401 ? store.signedOut() : toast("error", refusalWords(cause))));
  if (holders.length === 0 && (!may || spare.length === 0)) return null;
  return (
    <Stack gap="xs">
      <FormGroup title="Agents">
        {holders.map((agent) => (
          <FormRow key={agent.id} label={<AgentName agent={agent} className="truncate" />}>
            {may && mayOf(agent).edit && <KitButton kind="secondary" size="sm" flush="end" onClick={() => act(() => store.client.tools.take(w, agent.id, server.id))}>Take off</KitButton>}
          </FormRow>
        ))}
        {may && spare.length > 0 && (
          <FormRow label="Give to an agent">
            <QuietPick look="words" align="right" label="Give to an agent" several items={spare.map((one) => ({ value: one.id, label: one.name }))} value={null} onChange={(value) => act(() => store.client.tools.put(w, value, server.id))} trigger={<span>Choose</span>} />
          </FormRow>
        )}
      </FormGroup>
    </Stack>
  );
}
