import { ArrowUp, ChevronLeft, Square } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { errorText } from "../../http";
import { Button, COLUMN, Empty, IconButton, Spinner } from "../../ui/bits";
import { UserBubble } from "../../ui/Bubble";
import { VERBATIM_FIELD, sentText } from "../../ui/composing";
import { WorkingMark } from "../../ui/Mark";
import { buildTail, permissionDecisions, type TailNode } from "../../ui/tail";
import { toast } from "../../ui/Toast";
import { canCancelTurn, cancelInFlight, isTerminal, showsWorking, type SessionSnapshot, type StoredEvent } from "../../wire";
import { useChats } from "../chat/box";
import { useApp } from "../context";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { Steps } from "../task/Steps";
import { PermissionAsk, QuestionAsk } from "./Asks";
import { SessionConnection, type SayResult } from "./connection";
import { holdingRun } from "./open";

export function SessionPage({ machineId, sessionId }: { machineId: string; sessionId: string }): ReactNode {
  const { state } = useApp();
  const machine = state.machines.find((one) => one.id === machineId);
  if (machine?.mine !== true) return <NotHere />;
  return <Session key={`${machineId}/${sessionId}`} machineId={machineId} sessionId={sessionId} />;
}

function NotHere(): ReactNode {
  return (
    <>
      <PageHeader title="Session" />
      <Empty action={<Button onClick={() => go(href.board)}>Go to the board</Button>}>This is not here.</Empty>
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

function Session({ machineId, sessionId }: { machineId: string; sessionId: string }): ReactNode {
  const connection = useConnection(machineId, sessionId);
  return connection === null ? <Spinner /> : <Transcript connection={connection} machineId={machineId} sessionId={sessionId} />;
}

const STATUS_WORD: Record<SessionSnapshot["status"], string> = {
  starting: "Starting", idle: "Ready", running: "Working", blocked: "Waiting for you", stopping: "Stopping", exited: "Ended", failed: "Failed", interrupted: "Interrupted", parked: "Asleep",
};

function Transcript({ connection, machineId, sessionId }: { connection: SessionConnection; machineId: string; sessionId: string }): ReactNode {
  const { state } = useApp();
  const view = useSyncExternalStore(connection.subscribe, connection.get);
  const scroller = useRef<HTMLDivElement | null>(null);
  const following = useRef(true);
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

  if (view.phase === "gone") return <NotHere />;
  const session = view.session;
  const machine = state.machines.find((one) => one.id === machineId);
  const agent = machine?.harnesses.find((one) => one.id === session?.agent)?.name ?? session?.agent ?? "the agent";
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

  return (
    <>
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
          {session === null ? <Spinner /> : <Rows events={view.events} />}
          {session !== null && view.events.length === 0 && view.phase === "live" && <p className="py-8 text-center text-sm text-muted">Nothing has been said yet.</p>}
        </div>
      </div>
      {session !== null && <Foot connection={connection} session={session} events={view.events} agent={agent} sessionId={sessionId} down={down} />}
    </>
  );
}

function Rows({ events }: { events: readonly StoredEvent[] }): ReactNode {
  const parts = useMemo(() => {
    const rows = buildTail(events, [], 0, permissionDecisions(events)).rows;
    const out: ({ key: string; said: StoredEvent } | { key: string; steps: TailNode[] })[] = [];
    for (const row of rows) {
      if (row.kind === "event" && row.stored.event.type === "prompt") out.push({ key: row.key, said: row.stored });
      else {
        const last = out.at(-1);
        if (last !== undefined && "steps" in last) last.steps.push(row);
        else out.push({ key: row.key, steps: [row] });
      }
    }
    return out;
  }, [events]);
  return parts.map((part) => {
    if ("steps" in part) return <Steps key={part.key} rows={part.steps} />;
    const event = part.said.event;
    if (event.type !== "prompt") return null;
    return (
      <div key={part.key} className="mt-3">
        {event.from != null && <p className="mb-1 text-right text-2xs text-faint">from another agent</p>}
        <UserBubble text={event.text} attachments={event.attachments ?? []} mentions={event.mentions} />
      </div>
    );
  });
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
      <div className="shrink-0 rounded-2xl border border-edge-strong bg-surface p-2 shadow-sm">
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
          className="block max-h-40 w-full resize-none bg-transparent px-2 py-1 text-base outline-none [field-sizing:content] sm:text-sm"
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
