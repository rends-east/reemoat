import { ArrowDown, ChevronRight, Copy, Square } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, COLUMN, Icon, IconButton } from "../../ui/bits";
import { UserBubble } from "../../ui/Bubble";
import { copyText } from "../../ui/clipboard";
import { Markdown } from "../../ui/Markdown";
import { WorkingMark } from "../../ui/Mark";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { SkillChips } from "../skills/Chips";
import { decomposed } from "../talk";
import { FileList } from "../fileUi";
import { useNow } from "../hooks";
import { Delivery } from "../messengers/marks";
import { InRunsSession, InSession } from "../session/RunLink";
import { channelNote, kindName } from "../messengers/model";
import { AgentAvatar, duration } from "../parts";
import { foldRun } from "../steps";
import { Steps } from "../task/Steps";
import { RUN_WORD } from "../task/RunBlock";
import { runErrorWords } from "../usage/model";
import { WaitingPlace } from "../usage/WaitingPlace";
import { QuestionCard } from "../questions/QuestionCard";
import type { Agent, Run } from "../types";
import { ChatInput, type ChatInputHandle } from "./ChatInput";
import { useChats } from "./box";
import type { Chat, ChatMessage } from "./model";
import { QueueList } from "./QueueList";

const SUGGESTIONS = ["What is waiting for my review?", "Summarise what changed this week", "Which task should come next?"];

export function Conversation({ chat, agent }: { chat: Chat; agent: Agent | undefined }): ReactNode {
  const { store } = useApp();
  const { feeds, queues } = useChats(store.chat);
  const feed = feeds.get(chat.id);
  const queue = queues.get(chat.id);
  const scroller = useRef<HTMLDivElement | null>(null);
  const input = useRef<ChatInputHandle | null>(null);
  const following = useRef(true);
  /** Height before older messages were put above, to keep the reader's place. */
  const above = useRef<number | null>(null);
  const [away, setAway] = useState(false);
  const archived = chat.status === "archived";
  const group = chat.channel?.group === true;

  useEffect(() => {
    void store.chat.refresh(chat.id);
  }, [store, chat.id]);

  const bottom = (): void => {
    const box = scroller.current;
    if (box !== null) box.scrollTop = box.scrollHeight;
  };
  const first = feed?.messages[0]?.id;
  useLayoutEffect(() => {
    const box = scroller.current;
    if (above.current !== null && box !== null) box.scrollTop += box.scrollHeight - above.current;
    above.current = null;
  }, [first]);
  useLayoutEffect(() => {
    if (following.current) bottom();
  });

  return (
    <>
      <div
        ref={scroller}
        onScroll={(event) => {
          const box = event.currentTarget;
          following.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
          setAway(!following.current);
        }}
        className="relative min-h-0 flex-1 overflow-y-auto"
      >
        <div className={`${COLUMN} px-4 py-4`}>
          {feed !== undefined && feed.next !== null && (
            <div className="flex justify-center">
              <Button
                size="sm"
                tone="ghost"
                onClick={() => {
                  following.current = false;
                  above.current = scroller.current?.scrollHeight ?? null;
                  void store.chat.older(chat.id);
                }}
              >
                Show earlier messages
              </Button>
            </div>
          )}
          {feed !== undefined && feed.messages.length === 0 && (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <AgentAvatar agent={agent} size={48} />
              <h2 className="text-lg font-semibold">Hi, this is {agent?.name ?? "your agent"}</h2>
              <p className="max-w-sm text-sm text-muted">{agent?.description || "Ask about the work, or hand over something small."}</p>
              {!archived && !group && (
                <div className="flex flex-col items-center gap-2">
                  {(agent?.starters?.length ? agent.starters : SUGGESTIONS.map((one) => ({ label: one, text: one }))).map((one, at) => (
                    <Button key={at} size="sm" onClick={() => input.current?.say(one.text)}>{one.label}</Button>
                  ))}
                </div>
              )}
            </div>
          )}
          {feed?.messages.map((message) => (
            <Said
              key={message.id}
              message={message}
              channel={chat.channel?.kind}
              onAnswer={async (choices, text) => {
                await store.chat.change(chat.id, (w, api) => api.answer(w, chat.id, message.id, choices, text));
                await store.chat.refresh(chat.id);
              }}
            />
          ))}
          {queue?.head && <Live run={queue.head.run} agent={agent} />}
        </div>
      </div>
      <div className={`${COLUMN} pb-safe relative shrink-0 px-4`}>
        {away && (
          <IconButton
            icon={ArrowDown}
            label="Go to the latest"
            size="chip"
            tone="plain"
            className="absolute -top-10 left-1/2 -translate-x-1/2"
            onClick={() => {
              following.current = true;
              setAway(false);
              bottom();
            }}
          />
        )}
        <QueueList chat={chat} waiting={queue?.waiting ?? []} />
        {chat.channel != null && <p className="mb-1.5 text-xs text-muted">{channelNote(chat.channel)}</p>}
        {group ? (
          <GroupFoot chat={chat} running={queue?.head?.run ?? chat.run} />
        ) : (
          <ChatInput ref={input} chat={chat} agent={agent} running={queue?.head?.run ?? chat.run} onSent={() => (following.current = true)} />
        )}
      </div>
    </>
  );
}

/** A group's chat is written to in its messenger; a turn under way can still be stopped here. */
function GroupFoot({ chat, running }: { chat: Chat; running: Run | null }): ReactNode {
  const { store } = useApp();
  if (running === null) return <div className="pb-2" />;
  return (
    <div className="mb-2 flex justify-end">
      <Button disabled={running.cancelling} onClick={() => void store.chat.change(chat.id, (w, api) => api.stop(w, chat.id))}>
        <Icon as={Square} size={13} />
        Stop
      </Button>
    </div>
  );
}

function Said({ message, channel, onAnswer }: { message: ChatMessage; channel: string | undefined; onAnswer: (choices: string[], text: string) => Promise<unknown> }): ReactNode {
  if (message.by === "person") {
    return (
      <>
        {message.sender !== undefined && (
          <p className="mt-4 -mb-5 text-right text-2xs text-muted">
            {message.sender.name || "Somebody"}
            {message.via !== undefined && ` · from ${kindName(message.via)}`}
          </p>
        )}
        <UserBubble text={decomposed(message.text).text} />
        <SkillChips text={message.text} className="-mt-4 mb-3 justify-end" />
        {message.files.length > 0 && (
          <div className="mb-3 flex justify-end">
            <FileList files={message.files} readOnly />
          </div>
        )}
        {message.editedAt !== null && <p className="-mt-2 mb-3 text-right text-2xs text-faint">edited</p>}
      </>
    );
  }
  const error = message.error;
  return (
    <div className="my-4">
      {message.runId !== null && <PastSteps runId={message.runId} />}
      {message.kind === "no_response" && <p className="text-sm text-muted">No reply: the agent finished without saying anything.</p>}
      {message.kind === "stopped" && <p className="text-sm text-muted">Stopped before the answer was finished.</p>}
      {message.kind === "error" && (
        <p role="alert" className="rounded-md bg-del px-3 py-2 text-sm text-fg wrap-anywhere">
          <strong className="text-del-ink">The agent could not answer</strong>
          {error ? (error.code === "daily_limit" ? `. ${runErrorWords(error)}` : `: ${runErrorWords(error)} (${error.code.replaceAll("_", " ")})`) : ""}
        </p>
      )}
      {message.question !== undefined && <QuestionCard asked={message.question} onAnswer={onAnswer} />}
      {message.kind === "message" && message.question === undefined && message.text !== "" && (
        <>
          <div className="text-base wrap-anywhere">
            <InRunsSession runId={message.runId}>
              <Markdown text={message.text} finished />
            </InRunsSession>
          </div>
          <IconButton icon={Copy} label="Copy answer" size="chip" className="mt-1 -ml-2" onClick={() => void copyText(message.text).then((done) => toast(done ? "ok" : "error", done ? "Copied" : "Copying failed"))} />
        </>
      )}
      {message.files.length > 0 && <FileList files={message.files} readOnly />}
      {message.delivery !== undefined && <Delivery delivery={message.delivery} via={channel} />}
    </div>
  );
}

/** The steps of a turn watched as it ran; the server gives them for the turn under way alone. */
function PastSteps({ runId }: { runId: string }): ReactNode {
  const { state } = useApp();
  const [open, setOpen] = useState(false);
  const events = state.events.get(runId);
  const folded = useMemo(() => foldRun(events ?? [], true), [events]);
  if (folded.steps === 0) return null;
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="tap mb-2 flex min-h-8 items-center gap-1.5 text-xs text-muted hover:text-fg">
        <Icon as={ChevronRight} size={13} className={`text-faint transition-transform ${open ? "rotate-90" : ""}`} />
        {folded.steps} {folded.steps === 1 ? "step" : "steps"}
      </button>
      {open && (
        <div className="mb-3 border-l border-edge pl-3">
          <Steps rows={folded.rows} />
        </div>
      )}
    </>
  );
}

function Live({ run, agent }: { run: Run; agent: Agent | undefined }): ReactNode {
  const { store, state } = useApp();
  const [all, setAll] = useState(false);
  const running = run.status === "running";
  const now = useNow(running);
  const events = state.events.get(run.id);
  const rows = useMemo(() => foldRun(events ?? [], false).rows, [events]);
  const hidden = all ? 0 : Math.max(0, rows.length - 3);

  useEffect(() => {
    void store.loadEvents(run.id);
  }, [store, run.id, run.lastEvent]);

  return (
    <div className="my-4">
      <p role="status" className={`mb-2 flex items-center gap-2 text-xs font-medium ${running ? "text-brand" : "text-muted"}`}>
        {running && <WorkingMark />}
        {run.cancelling ? "Stopping" : RUN_WORD[run.status]}
        {running && run.startedAt !== null && ` · ${duration(now - run.startedAt)}`}
        {run.status === "queued" && agent?.online === false && ", waiting for its machine"}
        {run.status === "waiting_folder" && run.waiting != null && `: ${run.waiting.folder}`}
      </p>
      {run.status === "queued" && agent?.online !== false && <WaitingPlace className="mb-2 text-xs text-muted" />}
      {rows.length > 0 && (
        <div className="border-l border-edge pl-3">
          {hidden > 0 && (
            <button type="button" onClick={() => setAll(true)} className="tap mb-1 text-xs text-muted underline underline-offset-2">
              Show {hidden} more
            </button>
          )}
          <InSession machineId={run.machineId} sessionId={run.sessionId}>
            <Steps rows={rows.slice(hidden)} />
          </InSession>
        </div>
      )}
    </div>
  );
}
