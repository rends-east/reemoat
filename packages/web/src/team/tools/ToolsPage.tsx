import { Confirm, FootActs, List, ListRow, Text } from "@reemoat/ui";
import { ChevronLeft, Plus, Terminal, Globe } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Empty, Icon, IconButton, Skeleton } from "../../ui/bits";
import { RowActions } from "../../ui/kit/RowActions";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { PageBody } from "../parts";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { ConfirmAct, SettingsBody, SettingsGroup, ViewOnly } from "../settings/kit";
import { KIND_WORDS, refusalWords, usedWords } from "./model";
import { ServerForm } from "./ServerForm";
import { ServerShown } from "./ServerShown";
import type { Server } from "./types";

const writes = (role: string | undefined): boolean => role === "owner" || role === "admin";
const all = (): void => go(href.setting("mcp"));
const add = (): void => go(href.setting("mcp", "new"));

function useLibrary(): { servers: Server[] | null; failed: string | null; load: () => Promise<void> } {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [servers, setServers] = useState<Server[] | null>(null);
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
  return { servers, failed, load };
}

export function ToolsSection(): ReactNode {
  const { store, state } = useApp();
  const { servers, failed, load } = useLibrary();
  const [deleting, setDeleting] = useState<Server | null>(null);
  const may = writes(state.workspace?.role);
  return (
    <SettingsBody
      title="Shared MCP tools"
      note="After adding a server, assign it from an agent's Tools tab."
      actions={
        may && (
          <Button size="sm" tone="primary" onClick={add}>
            <Icon as={Plus} size={14} />
            Add server
          </Button>
        )
      }
    >
      {!may && <ViewOnly />}
      {servers === null ? (
        failed === null ? <Skeleton rows={4} /> : <Empty failed action={<Button size="sm" onClick={() => void load()}>Retry</Button>}>The tools did not load.</Empty>
      ) : servers.length === 0 ? (
        <Empty>No shared MCP servers</Empty>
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
          words="Every agent loses it. This cannot be undone."
          act="Delete"
          onAct={() => void store.client.tools.remove(state.workspace?.id ?? "", deleting.id).then(load, (cause: unknown) => toast("error", refusalWords(cause)))}
          onClose={() => setDeleting(null)}
        />
      )}
    </SettingsBody>
  );
}

const back = <IconButton icon={ChevronLeft} label="All tool servers" size="nav" onClick={all} />;

export function NewTool(): ReactNode {
  const { state } = useApp();
  return (
    <>
      <PageHeader title="New tool server" back={back} />
      <PageBody>
        {writes(state.workspace?.role) ? (
          <ServerForm server={null} onSaved={(saved) => go(href.tool(saved.id))} onCancel={all} />
        ) : (
          <Empty>Only the workspace's owner and admins add tool servers to the library.</Empty>
        )}
      </PageBody>
    </>
  );
}

export function ToolPage({ id }: { id: string }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const { servers, failed, load } = useLibrary();
  const [armed, setArmed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const server = servers?.find((one) => one.id === id);
  const may = writes(state.workspace?.role);

  return (
    <>
      <PageHeader title={<span className="truncate">{server?.name ?? "Tool server"}</span>} back={back} />
      <PageBody>
        {servers === null ? (
          failed === null ? <Skeleton rows={4} /> : <Empty failed action={<Button size="sm" onClick={() => void load()}>Retry</Button>}>{failed}</Empty>
        ) : server === undefined ? (
          <Empty>There is no such server. It may have been deleted.</Empty>
        ) : (
          <>
            <h1 className="text-xl font-semibold wrap-anywhere">{server.name}</h1>
            <p className="mb-4 text-xs text-muted">
              {KIND_WORDS[server.kind]} · {usedWords(server.agents)}
            </p>
            {saved && <p role="status" className="mb-3 text-sm">Saved.</p>}
            {may ? (
              <>
                <ServerForm key={server.id} server={server} onSaved={() => (setSaved(true), void load())} />
                <p className="mt-2 text-xs text-muted">A change of what runs or is reached waits for each machine's owner to accept it again. A new name does not.</p>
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
                    <Text as="p">Every agent loses it. This cannot be undone.</Text>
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
      </PageBody>
    </>
  );
}
