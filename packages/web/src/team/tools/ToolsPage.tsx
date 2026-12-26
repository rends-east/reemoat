import { ChevronLeft, Plus, Terminal, Globe, Trash2 } from "lucide-react";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, DangerButton, Empty, Icon, IconButton, Skeleton, TwoStep } from "../../ui/bits";
import { useApp } from "../context";
import { PageBody } from "../parts";
import { Section } from "../people/TeamPage";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { KIND_WORDS, refusalWords, usedWords } from "./model";
import { ServerForm } from "./ServerForm";
import { ServerShown } from "./ServerShown";
import type { Server } from "./types";

const AppsPart = lazy(() => import("../apps/AppsPart").then((module) => ({ default: module.AppsPart })));

const writes = (role: string | undefined): boolean => role === "owner" || role === "admin";
const all = (): void => go(href.page("team", "tools"));
const add = (): void => go(href.page("team", "tools/new"));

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

export function ToolsPage(): ReactNode {
  const { state } = useApp();
  const { servers, failed, load } = useLibrary();
  const may = writes(state.workspace?.role);
  return (
    <>
      <PageHeader title="Tools">
        {may && (
          <Button size="sm" onClick={add}>
            <Icon as={Plus} size={13} />
            New
          </Button>
        )}
      </PageHeader>
      <PageBody>
        {!may && <p className="mb-3 text-xs text-muted">The workspace's owner and admins add and change these.</p>}
        {servers === null ? (
          failed === null ? <Skeleton rows={4} /> : <Empty failed action={<Button onClick={() => void load()}>Retry</Button>}>The tools did not load.</Empty>
        ) : servers.length === 0 ? (
          <Empty action={may ? <Button onClick={add}>New server</Button> : undefined}>A tool server gives an agent things it can do outside: a command on its machine, or a service at an address.</Empty>
        ) : (
          <ul className="divide-y divide-edge rounded-lg border border-edge">
            {servers.map((server) => (
              <li key={server.id}>
                <a href={href.tool(server.id)} className="tap flex items-start gap-3 px-3 py-2 hover:bg-raised">
                  <Icon as={server.kind === "command" ? Terminal : Globe} size={16} className="mt-0.5 shrink-0 text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium wrap-anywhere">{server.name}</span>
                    <span className="block text-xs text-muted">
                      {KIND_WORDS[server.kind]} · {usedWords(server.agents)}
                    </span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
        <Suspense fallback={<Skeleton rows={2} />}>
          <AppsPart />
        </Suspense>
      </PageBody>
    </>
  );
}

const back = <IconButton icon={ChevronLeft} label="All tools" size="nav" onClick={all} />;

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
          failed === null ? <Skeleton rows={4} /> : <Empty failed action={<Button onClick={() => void load()}>Retry</Button>}>{failed}</Empty>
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
                <Section title="Delete">
                  <p className="mb-2 text-xs text-muted">Every agent loses it.</p>
                  {error !== null && <p role="alert" className="mb-2 text-xs text-danger">{error}</p>}
                  <TwoStep
                    armed={armed}
                    onArm={setArmed}
                    question={`Delete ${server.name}? This cannot be undone.`}
                    act={{ label: "Delete", danger: true, icon: Trash2 }}
                    onAct={async () => {
                      try {
                        await store.client.tools.remove(w, id);
                        all();
                      } catch (cause) {
                        setError(refusalWords(cause));
                      }
                    }}
                    rest={<DangerButton icon={Trash2} size="sm" onClick={() => setArmed(true)}>Delete the server</DangerButton>}
                  />
                </Section>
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
