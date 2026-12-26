import { Plus, Trash2, X } from "lucide-react";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Dropdown, Empty, Icon, Skeleton, TwoStep } from "../../ui/bits";
import { useApp } from "../context";
import { Modal } from "../parts";
import { href } from "../route";
import { waitsAcceptance } from "../skills/model";
import { KIND_WORDS, refusalWords, RUNS_HERE } from "../tools/model";
import { ServerForm } from "../tools/ServerForm";
import { ServerShown } from "../tools/ServerShown";
import type { Server, ServerLink } from "../tools/types";
import type { AgentDetail } from "../types";
import { Accept, LinkRow } from "./Links";
import { mayOf } from "./model";

const AgentApps = lazy(() => import("../apps/AgentApps").then((module) => ({ default: module.AgentApps })));

interface Read {
  links: ServerLink[];
  library: Server[];
  own: Server[];
}

export function ToolsTab({ agent }: { agent: AgentDetail }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const manages = mayOf(agent).edit && agent.archived !== true;
  const mine = agent.owner?.id === state.me?.id;
  const [read, setRead] = useState<Read | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [accepting, setAccepting] = useState<ServerLink | null>(null);
  /** The agent's own server being written; null server for a new one. */
  const [writing, setWriting] = useState<{ server: Server | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const sees = mine || mayOf(agent).edit;

  const failed = (cause: unknown): void => {
    if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
    else setError(refusalWords(cause));
  };
  const load = (): Promise<void> => {
    const api = store.client.tools;
    return Promise.all([api.links(w, agent.id), api.list(w), sees ? api.list(w, agent.id) : Promise.resolve([])]).then(([links, library, own]) => setRead({ links, library, own }), failed);
  };
  useEffect(() => void load(), [store, w, agent.id, state.extensionTick, state.serverTick]);

  const change = async (work: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (cause) {
      failed(cause);
    }
    await load();
    setBusy(false);
  };

  // An app's link is drawn with its account and level, below.
  const links = read?.links.filter((link) => link.scope === undefined) ?? null;
  const spare = read === null ? [] : [...read.library, ...read.own].filter((server) => read.links.every((link) => link.serverId !== server.id));

  return (
    <div>
      <p className="mb-3 text-xs text-muted">
        A tool server is used by this agent only once the owner of its machine has accepted what it runs or reaches. {mine ? "That is you." : "What you give or change waits for them."}
      </p>
      {error !== null && <p role="alert" className="mb-2 text-xs text-danger">{error}</p>}
      {links === null ? (
        error === null ? <Skeleton rows={3} /> : <Empty failed action={<Button size="sm" onClick={() => (setError(null), void load())}>Retry</Button>}>The tools did not load.</Empty>
      ) : links.length === 0 ? (
        <Empty>This agent is given no tool servers.</Empty>
      ) : (
        <ul className="divide-y divide-edge rounded-lg border border-edge">
          {links.map((link) => {
            const own = read!.own.find((one) => one.id === link.serverId);
            const shared = read!.library.find((one) => one.id === link.serverId);
            const server = own ?? shared;
            const kind = server === undefined ? "Its own" : `${shared === undefined ? "Its own" : "From the library"} · ${KIND_WORDS[server.kind]}`;
            return (
              <LinkRow
                key={link.serverId}
                name={link.name}
                to={shared === undefined ? undefined : href.tool(link.serverId)}
                state={link.state}
                mine={mine}
                note={kind}
                review={mine && waitsAcceptance(link) ? () => setAccepting(link) : undefined}
                toggle={manages ? { on: link.enabled, disabled: busy, change: () => void change(() => store.client.tools.put(w, agent.id, link.serverId, !link.enabled)) } : undefined}
              >
                {manages && own !== undefined && <Button size="sm" tone="ghost" ariaLabel={`Edit ${link.name}`} onClick={() => setWriting({ server: own })}>Edit</Button>}
                {manages && (
                  <TwoStep
                    armed={armed === link.serverId}
                    onArm={(next) => setArmed(next ? link.serverId : null)}
                    question={own === undefined ? "Take it off this agent?" : "Delete it? This cannot be undone."}
                    act={{ label: own === undefined ? "Take off" : "Delete", danger: true, icon: own === undefined ? X : Trash2 }}
                    onAct={() => void change(() => (own === undefined ? store.client.tools.take(w, agent.id, link.serverId) : store.client.tools.remove(w, link.serverId)))}
                    rest={
                      <Button size="sm" tone="ghost" ariaLabel={`${own === undefined ? "Take off" : "Delete"} ${link.name}`} onClick={() => setArmed(link.serverId)}>
                        {own === undefined ? "Take off" : "Delete"}
                      </Button>
                    }
                  />
                )}
              </LinkRow>
            );
          })}
        </ul>
      )}
      {manages && links !== null && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {spare.length > 0 && (
            <Dropdown
              variant="chip"
              label="Give a server"
              items={spare.map((one) => ({ value: one.id, label: one.name }))}
              value={null}
              onChange={(value) => void change(() => store.client.tools.put(w, agent.id, value))}
              trigger={<span className="text-xs font-medium">Give a server</span>}
            />
          )}
          <Button size="sm" onClick={() => setWriting({ server: null })}>
            <Icon as={Plus} size={13} />
            Add its own
          </Button>
          <a href={href.setting("mcp")} className="tap text-xs text-muted underline underline-offset-2">The library</a>
        </div>
      )}
      <Suspense fallback={null}>
        <AgentApps agent={agent} />
      </Suspense>
      {writing !== null && (
        <Modal title={writing.server === null ? "A server of its own" : `Edit ${writing.server.name}`} onClose={() => setWriting(null)}>
          {!mine && <p className="mb-3 text-xs text-muted">It waits for the machine's owner to accept it.</p>}
          {mine && writing.server === null && <p className="mb-3 text-xs text-muted">Adding it accepts it, as the machine is yours. {RUNS_HERE}</p>}
          <ServerForm server={writing.server} agentId={agent.id} onSaved={() => (setWriting(null), void load())} onCancel={() => setWriting(null)} />
        </Modal>
      )}
      {accepting !== null && <AcceptServer agent={agent} link={accepting} onClose={() => (setAccepting(null), void load())} />}
    </div>
  );
}

function AcceptServer({ agent, link, onClose }: { agent: AgentDetail; link: ServerLink; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const api = store.client.tools;
  return (
    <Accept<Server>
      name={link.name}
      read={async () => {
        const [library, own] = await Promise.all([api.list(w), api.list(w, agent.id)]);
        const server = [...own, ...library].find((one) => one.id === link.serverId);
        if (server === undefined) throw new ApiError(404, "not_found", "It is not there any more");
        return server;
      }}
      show={(server) => ({
        ok: server.kind === "command" ? server.command !== undefined : server.url != null,
        body: (
          <>
            <p className="mb-3 text-sm">
              {server.kind === "command" ? `This is run on your machine for ${agent.name}.` : `${agent.name}, on your machine, can use what is at this address.`}
            </p>
            <ServerShown server={server} />
          </>
        ),
      })}
      accept={(server) => api.accept(w, agent.id, link.serverId, server.content)}
      refusal={refusalWords}
      onClose={onClose}
    />
  );
}
