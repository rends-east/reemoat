import { ArrowUp, ChevronLeft, Square, Terminal } from "lucide-react";
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { errorText } from "../../http";
import { sessionId as asSessionId } from "../../ids";
import { exitSays } from "../../runs";
import { Button, COLUMN, Empty, Icon, IconButton, Spinner } from "../../ui/bits";
import { UserBubble } from "../../ui/Bubble";
import { VERBATIM_FIELD, sentText } from "../../ui/composing";
import { WorkingMark } from "../../ui/Mark";
import { Markdown } from "../../ui/Markdown";
import { useRunAccessOver } from "../../ui/runAccessCore";
import { MessageContext, RunContext, type MessageRun } from "../../ui/runContext";
import { buildTail, permissionDecisions, type TailNode, type TextNode } from "../../ui/tail";
import { TERMINAL_PANEL_GUTTER, TerminalPanel } from "../../ui/TerminalPanel";
import { toast } from "../../ui/Toast";
import { canCancelTurn, cancelInFlight, isTerminal, showsWorking, type SessionSnapshot, type StoredEvent } from "../../wire";
import { useChats } from "../chat/box";
import { useApp } from "../context";
import { runtimeName } from "../machine/model";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { Steps } from "../task/Steps";
import { aimedAt, splitAim } from "./aim";
import { PermissionAsk, QuestionAsk } from "./Asks";
import { SessionConnection, type SayResult } from "./connection";
import { holdingRun } from "./open";
import { runsOffWords } from "./runs";

const AIM_PAGES = 10;
const SHELL_FENCE = /(```|~~~)[ \t]*(bash|sh|zsh|shell|console)\b/i;

export function SessionPage({ machineId, sessionId: part }: { machineId: string; sessionId: string }): ReactNode {
  const { sessionId, at } = splitAim(part);
  const { state } = useApp();
  const machine = state.machines.find((one) => one.id === machineId);
  if (machine?.mine !== true) return <NotHere />;
  return <Session key={`${machineId}/${part}`} machineId={machineId} sessionId={sessionId} at={at} />;
}

function NotHere(): ReactNode {
  return (
    <>
      <PageHeader title="Session" />
      <Empty action={<Button size="sm" onClick={() => go(href.board)}>Go to the board</Button>}>This is not here.</Empty>
    </>
  );
}

/** One connection for as long as the page is shown; leaving closes the socket. */
function useConnection(machineId: string, sessionId: string): SessionConnection | null {
  const { store, state } = useApp();
  const [connection, setConnection] = useState<SessionConnection | null>(null);
  useEffect(() => {
    const made = SessionConnection.start(machineId, sessionId, store.client.sessions);
    setConnection(made);
    const wake = (): void => {
      if (document.visibilityState === "visible") made.wake();
    };
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
      made.close();
    };
  }, [store, machineId, sessionId]);
  const online = state.machines.find((one) => one.id === machineId)?.online;
  useEffect(() => {
    if (online === true && connection?.get().phase === "waiting") connection.wake();
  }, [connection, online]);
  return connection;
}

function Session({ machineId, sessionId, at }: { machineId: string; sessionId: string; at: string | null }): ReactNode {
  const connection = useConnection(machineId, sessionId);
  return connection === null ? <Spinner /> : <Transcript connection={connection} machineId={machineId} sessionId={sessionId} at={at} />;
}

const STATUS_WORD: Record<SessionSnapshot["status"], string> = {
  starting: "Starting", idle: "Ready", running: "Working", blocked: "Waiting for you", stopping: "Stopping", exited: "Ended", failed: "Failed", interrupted: "Interrupted", parked: "Asleep",
};

function Transcript({ connection, machineId, sessionId, at }: { connection: SessionConnection; machineId: string; sessionId: string; at: string | null }): ReactNode {
  const { state } = useApp();
  const view = useSyncExternalStore(connection.subscribe, connection.get);
  const scroller = useRef<HTMLDivElement | null>(null);
  const following = useRef(at === null);
  const above = useRef<number | null>(null);
  const [paging, setPaging] = useState(false);
  const first = view.events[0]?.seq;
  useLayoutEffect(() => {
    const box = scroller.current;
    if (above.current !== null && box !== null) box.scrollTop += box.scrollHeight - above.current;
    above.current = null;
  }, [first]);
  useLayoutEffect(() => {
    const box = scroller.current;
    if (following.current && box !== null) box.scrollTop = box.scrollHeight;
  });

  const session = view.session;
  const working = session?.status === "running" || session?.status === "blocked";

  const [terminal, setTerminal] = useState<string | null>(null);
  const daemon = useMemo(() => connection.runDaemon(), [connection]);
  const daemonFor = useCallback(() => daemon, [daemon]);
  const access = useRunAccessOver({
    machineId,
    sessionId: asSessionId(sessionId),
    daemonFor,
    available: view.runs?.available === true,
    events: view.events,
    admin: true,
    terminal,
    onOpenTerminal: setTerminal,
  });
  const live = view.phase === "live";
  // Asked again after a minute, as the switch can move under a page left open.
  useEffect(() => {
    if (!live) return;
    void connection.askRuns();
    const timer = window.setInterval(() => void connection.askRuns(), 60_000);
    return () => window.clearInterval(timer);
  }, [connection, live]);

  const parts = useParts(view.events);
  const [aimed, setAimed] = useState<string | null>(null);
  const [missed, setMissed] = useState(false);
  const pages = useRef(0);
  useEffect(() => {
    if (at === null || aimed !== null || missed || !live || view.events.length === 0) return;
    const key = aimedAt(parts.flatMap((one) => ("text" in one ? [{ key: one.key, text: one.text.text }] : [])), at);
    if (key !== null) return setAimed(key);
    if (view.older && pages.current < AIM_PAGES) {
      pages.current += 1;
      // A page that does not come is asked for again on the next look.
      void connection.older().catch(() => {});
      return;
    }
    // Events still on their way are not a miss.
    if (view.events.at(-1)!.seq < (view.session?.lastSeq ?? 0)) return;
    following.current = true;
    setMissed(true);
  }, [at, aimed, missed, live, parts, view, connection]);
  useLayoutEffect(() => {
    if (aimed !== null) scroller.current?.querySelector(`[data-row="${aimed}"]`)?.scrollIntoView({ block: "start" });
  }, [aimed, view.runs !== null]);

  if (view.phase === "gone") return <NotHere />;
  const machine = state.machines.find((one) => one.id === machineId);
  const agent = session?.agent === undefined ? "the agent" : runtimeName(session.agent, machine === undefined ? state.machines : [machine, ...state.machines]);
  const older = (): void => {
    following.current = false;
    above.current = scroller.current?.scrollHeight ?? null;
    setPaging(true);
    void connection
      .older()
      .catch((error: unknown) => toast("error", errorText(error)))
      .finally(() => setPaging(false));
  };
  const down = view.phase !== "live" || view.offline;
  const off = view.runs !== null && parts.some((one) => "text" in one && SHELL_FENCE.test(one.text.text)) ? runsOffWords(view.runs) : null;

  return (
    <RunContext.Provider value={access}>
    <div className={`flex min-h-0 flex-1 flex-col ${terminal === null ? "" : TERMINAL_PANEL_GUTTER}`}>
      <PageHeader
        back={<IconButton icon={ChevronLeft} label="Back" size="bar" onClick={() => (window.history.length > 1 ? window.history.back() : go(href.board))} />}
        title={<h1 className="truncate text-sm">{session?.title || (session?.nickname ? `@${session.nickname}` : "Session")}</h1>}
      >
        {session !== null && (
          <span className="flex items-center gap-1.5 text-xs text-muted">
            {showsWorking(session) && <WorkingMark />}
            {STATUS_WORD[session.status]}
            <span className="hidden sm:inline">· {agent} on {machine?.name}</span>
          </span>
        )}
      </PageHeader>
      {down && (
        <p role="status" className="shrink-0 border-b border-edge bg-raised px-4 py-2 text-center text-xs">
          {view.phase === "opening" ? "Opening the session…" : `${view.trouble ?? "Reconnecting."} Trying again.`}{" "}
          {view.phase !== "opening" && (
            <button type="button" className="tap underline underline-offset-2" onClick={() => connection.wake()}>Now</button>
          )}
        </p>
      )}
      <div
        ref={scroller}
        tabIndex={0}
        aria-label="Conversation"
        onScroll={(event) => {
          const box = event.currentTarget;
          following.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
        }}
        className="relative min-h-0 flex-1 overflow-y-auto"
      >
        <div className={`${COLUMN} min-w-0 px-4 py-4`}>
          {view.older && (
            <div className="mb-3 flex justify-center">
              <Button size="sm" tone="ghost" disabled={paging} onClick={older}>Show earlier</Button>
            </div>
          )}
          {view.lost && <p className="mb-3 text-center text-xs text-faint">The machine no longer holds some of the earlier part.</p>}
          {off !== null && <p role="status" className="mb-3 text-center text-xs text-muted">{off}</p>}
          {missed && <p role="status" className="mb-3 text-center text-xs text-faint">That message is not in what could be read of this session.</p>}
          {session === null ? <Spinner /> : <Rows parts={parts} working={working} aimed={aimed} />}
          {session !== null && view.events.length === 0 && view.phase === "live" && <p className="py-8 text-center text-sm text-muted">Nothing has been said yet.</p>}
        </div>
      </div>
      {session !== null && <Foot connection={connection} session={session} events={view.events} agent={agent} sessionId={sessionId} down={down} />}
    </div>
    <TerminalPanel runId={terminal} onClose={() => setTerminal(null)} />
    </RunContext.Provider>
  );
}

type Part = { key: string; said: StoredEvent } | { key: string; text: TextNode } | { key: string; steps: TailNode[] };

/** What was said to the agent, what it said, and the steps between. */
function useParts(events: readonly StoredEvent[]): Part[] {
  return useMemo(() => {
    const out: Part[] = [];
    for (const row of buildTail(events, [], 0, permissionDecisions(events)).rows) {
      if (row.kind === "event" && row.stored.event.type === "prompt") out.push({ key: row.key, said: row.stored });
      else if (row.kind === "text" && row.role === "agent") out.push({ key: row.key, text: row });
      else {
        const last = out.at(-1);
        if (last !== undefined && "steps" in last) last.steps.push(row);
        else out.push({ key: row.key, steps: [row] });
      }
    }
    return out;
  }, [events]);
}

function Rows({ parts, working, aimed }: { parts: readonly Part[]; working: boolean; aimed: string | null }): ReactNode {
  return parts.map((part, index) => {
    if ("steps" in part) return <Steps key={part.key} rows={part.steps} />;
    // Only the last row of a working turn can still grow, as the daemon sees it too.
    if ("text" in part) return <AgentText key={part.key} row={part.key} node={part.text} finished={!working || index < parts.length - 1} aimed={aimed === part.key} />;
    const event = part.said.event;
    if (event.type !== "prompt") return null;
    if (event.run !== undefined) return <OutputSent key={part.key} runId={event.run} />;
    return (
      <div key={part.key} className="mt-3">
        {event.from != null && <p className="mb-1 text-right text-2xs text-faint">from another agent</p>}
        <UserBubble text={event.text} attachments={event.attachments ?? []} />
      </div>
    );
  });
}

function AgentText({ row, node, finished, aimed }: { row: string; node: TextNode; finished: boolean; aimed: boolean }): ReactNode {
  const message = useMemo<MessageRun>(() => ({ fromSeq: node.seq, finished }), [node.seq, finished]);
  return (
    <div data-row={row} className={`py-1 text-sm wrap-anywhere ${aimed ? "-mx-2 rounded-lg px-2 ring-1 ring-edge-strong" : ""}`}>
      <MessageContext.Provider value={message}>
        <Markdown text={node.text} finished={finished} />
      </MessageContext.Provider>
    </div>
  );
}

/** The daemon hands the agent a finished run's output itself; its words are one line here, never the person's. */
function OutputSent({ runId }: { runId: string }): ReactNode {
  const record = useContext(RunContext)?.record(runId) ?? null;
  const end = record?.exit ?? null;
  return (
    <p className="my-2 flex min-w-0 items-center justify-end gap-1.5 text-2xs text-faint">
      <Icon as={Terminal} size={11} />
      {record === null ? (
        <span>A command's output went to the agent</span>
      ) : (
        <>
          <span className="shrink-0">Sent the agent the output of</span>
          <code className="min-w-0 truncate font-mono">{record.command.split("\n")[0]}</code>
          {end !== null && <span className="shrink-0">· {exitSays(end)}</span>}
        </>
      )}
    </p>
  );
}

function Foot({ connection, session, events, agent, sessionId, down }: {
  connection: SessionConnection;
  session: SessionSnapshot;
  events: readonly StoredEvent[];
  agent: string;
  sessionId: string;
  down: boolean;
}): ReactNode {
  const { store, state } = useApp();
  const chats = useChats(store.chat);
  useEffect(() => {
    void store.chat.load();
  }, [store]);
  const run = holdingRun(sessionId, state.tasks, state.runs, [...(chats.chats ?? []).map((chat) => chat.run), ...[...chats.queues.values()].map((queue) => queue.head?.run ?? null)]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SayResult | null>(null);
  const [stopping, setStopping] = useState(false);
  /** The words and their key, so sending the same words again is the same message to the machine. */
  const sending = useRef<{ text: string; key: string } | null>(null);
  const ended = isTerminal(session.status);
  const off =
    run !== null
      ? "A run holds this session. Say it on the run's task, so it reaches the run."
      : ended && session.agentSessionId === null
        ? "This session ended and cannot be taken up again."
        : null;
  const words = sentText(text);
  const held = off !== null || down || busy || words === "";

  const send = async (): Promise<void> => {
    if (held) return;
    if (sending.current?.text !== words) sending.current = { text: words, key: crypto.randomUUID() };
    setBusy(true);
    setResult(null);
    const answer = await connection.say(words, sending.current.key);
    setBusy(false);
    setResult(answer);
    if (answer.kind === "sent") setText("");
    if (answer.kind !== "unsure") sending.current = null;
  };
  const stop = (): void => {
    setStopping(true);
    void connection
      .stop()
      .catch((error: unknown) => toast("error", errorText(error)))
      .finally(() => setStopping(false));
  };
  const queued = session.queuedPrompts ?? [];
  const questions = session.pendingElicitations ?? [];

  return (
    <div className={`${COLUMN} pb-safe flex max-h-[75dvh] min-h-0 shrink-0 flex-col gap-2 px-4 pt-1 pb-2`}>
      {(session.pendingPermissions.length > 0 || questions.length > 0) && (
        <div className="flex min-h-0 shrink flex-col gap-2 overflow-y-auto">
          {session.pendingPermissions.map((pending) => (
            <div key={pending.permissionId} className="shrink-0">
              <PermissionAsk connection={connection} pending={pending} events={events} agent={agent} />
            </div>
          ))}
          {questions.map((pending) => (
            <div key={pending.elicitationId} className="shrink-0">
              <QuestionAsk connection={connection} pending={pending} agent={agent} />
            </div>
          ))}
        </div>
      )}
      {queued.length > 0 && <p className="text-xs text-muted">{queued.length} {queued.length === 1 ? "message waits" : "messages wait"} for this turn to end.</p>}
      {off !== null && (
        <p className="text-xs text-muted">
          {off}{" "}
          {run !== null && run.taskId && state.tasks.some((task) => task.id === run.taskId) && <a className="underline underline-offset-2" href={href.task(run.taskId)}>Open the task</a>}
        </p>
      )}
      {off === null && ended && <p className="text-xs text-muted">This session ended. Saying something takes it up again.</p>}
      {result?.kind === "sent" && result.note !== null && <p role="status" className="text-xs text-muted">{result.note}</p>}
      {result !== null && result.kind !== "sent" && <p role="alert" className="text-xs text-danger">{result.message}</p>}
      <div className="shrink-0 rounded-2xl border border-edge-strong bg-surface p-2 shadow-sm [&:has(textarea:focus-visible)]:outline-2 [&:has(textarea:focus-visible)]:outline-offset-2 [&:has(textarea:focus-visible)]:outline-fg">
        <textarea
          {...VERBATIM_FIELD}
          rows={1}
          value={text}
          disabled={off !== null}
          readOnly={busy}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void send();
          }}
          aria-label="Message"
          aria-keyshortcuts="Meta+Enter Control+Enter"
          placeholder={`Message ${agent}…`}
          className="no-focus-ring block max-h-40 w-full resize-none bg-transparent px-2 py-1 text-base outline-none [field-sizing:content] sm:text-sm"
        />
        <div className="mt-1 flex items-center justify-end gap-1.5">
          {canCancelTurn(session) && (
            <IconButton icon={Square} label="Stop the turn" size="send" shape="round" disabled={down || stopping || cancelInFlight(session)} onClick={stop} />
          )}
          <IconButton icon={ArrowUp} label="Send" size="send" shape="round" tone="primary" disabled={held} onClick={() => void send()} />
        </div>
      </div>
    </div>
  );
}
