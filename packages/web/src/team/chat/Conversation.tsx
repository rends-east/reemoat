import { Badge, Button, CopyButton, Disclose, DownButton, Failed, Float, Fold, Happened, IconButton, Indented, Pill, PillLine, QuoteLine, RawText, SaidRow, SeekPill, Spoken, Stack, Text, Under, Bubble } from "@reemoat/ui";
import { Reply, RotateCcw, Square } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { COLUMN } from "../../ui/bits";
import { Markdown } from "../../ui/Markdown";
import { WorkingMark } from "../../ui/Mark";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { FileList } from "../fileUi";
import { useNow } from "../hooks";
import { channelNote, kindName } from "../messengers/model";
import { Delivery } from "../messengers/marks";
import { AgentAvatar, duration } from "../parts";
import { zoneOf } from "../prefs";
import { mayOnQuestion } from "../questions/asking";
import { QuestionCard, type QuestionCardProps } from "../questions/QuestionCard";
import { cardIn, useSeek } from "../questions/seek";
import { go, href } from "../route";
import { InRunsSession, InSession } from "../session/RunLink";
import { SkillChips } from "../skills/Chips";
import { foldRun } from "../steps";
import { decomposed } from "../talk";
import { RUN_WORD } from "../task/RunBlock";
import { Steps } from "../task/Steps";
import type { Agent, Run } from "../types";
import { failureWords, runErrorWords } from "../usage/model";
import { cutWords, droppedWords } from "../reasons";
import { TroubleLine, useTrouble } from "../task/trouble";
import { WaitingPlace } from "../usage/WaitingPlace";
import { ArchivedBox } from "./ArchivedBox";
import { useChats } from "./box";
import { ChatInput, type ChatInputHandle } from "./ChatInput";
import { SaidWords } from "./SaidWords";
import { getDock, setDock } from "./dock";
import { plain, quotable, quoteOf, type Chat, type ChatMessage } from "./model";
import { draftId } from "./fresh";
import { QueueList } from "./QueueList";
import { quietLine } from "./words";
import { asTyped } from "../plainLine";

const STARTERS = ["What is waiting for my review?", "Summarise what changed this week", "Which task should come next?"];

/** A message asked to be shown; `n` moves so that the same one can be asked for again. */
export interface Target {
  id: string;
  n: number;
}

const LIT_MS = 2_000;
/** Past either, a person's own message is folded. */
const LONG_CHARS = 600;
const LONG_LINES = 10;

const clock = (at: number): string => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: zoneOf() });

/** The conversation that writes an agent: its own first screen, and nothing to quote or run at a press. */
export interface BuilderTalk {
  empty: (say: (text: string) => void) => ReactNode;
}

export function Conversation({
  chat,
  agent,
  target,
  onJump,
  builder,
  onNewChat,
}: {
  chat: Chat;
  agent: Agent | undefined;
  target: Target | null;
  onJump: (messageId: string) => void;
  builder?: BuilderTalk;
  /** Opens an unsent chat with the same agent, where this conversation is held by something else than the page or the window. */
  onNewChat?: (agentId: string) => void;
}): ReactNode {
  const { store, state } = useApp();
  const { feeds, queues } = useChats(store.chat);
  const feed = feeds.get(chat.id);
  const queue = queues.get(chat.id);
  const scroller = useRef<HTMLDivElement | null>(null);
  const input = useRef<ChatInputHandle | null>(null);
  const following = useRef(true);
  /** Height before older messages were put above, to keep the reader's place. */
  const above = useRef<number | null>(null);
  const [away, setAway] = useState(false);
  const [fresh, setFresh] = useState(false);
  const archived = chat.status === "archived";
  const group = chat.channel?.group === true;
  const running = queue?.head?.run ?? chat.run;

  useEffect(() => {
    void store.chat.refresh(chat.id);
  }, [store, chat.id]);

  const open = feed?.messages.filter((one) => one.question?.state === "open" && mayOnQuestion(state, one.question.agentId).answer).at(-1)?.id;
  const sought = useSeek(scroller, open);
  const pill = sought === null ? undefined : (
    <SeekPill
      label="Question"
      up={sought.up}
      onPress={() => {
        const card = scroller.current === null ? null : cardIn(scroller.current, sought.id);
        following.current = false;
        card?.scrollIntoView({ block: "center" });
        card?.focus({ preventScroll: true });
      }}
    />
  );

  const empty = feed !== undefined && feed.messages.length === 0 && !queue?.head && (queue?.waiting.length ?? 0) === 0;

  const bottom = (): void => {
    const box = scroller.current;
    if (box !== null) box.scrollTop = box.scrollHeight;
  };
  const first = feed?.messages[0]?.id;
  const last = feed?.messages.at(-1)?.id;
  const [lit, setLit] = useState<string | null>(null);
  const reached = useRef(0);
  useEffect(() => {
    if (target === null || feed === undefined || reached.current === target.n) return;
    following.current = false;
    setAway(true);
    const found = scroller.current?.querySelector(`[data-message="${CSS.escape(target.id)}"]`);
    if (found == null) {
      // Older pages are read until it is met or there are no more.
      if (feed.next !== null) return void store.chat.older(chat.id);
      reached.current = target.n;
      return toast("error", "That message is no longer in this chat.");
    }
    reached.current = target.n;
    found.scrollIntoView({ block: "center" });
    setLit(target.id);
    window.setTimeout(() => setLit(null), LIT_MS);
  }, [store, chat.id, target, feed === undefined, first]);
  useLayoutEffect(() => {
    const box = scroller.current;
    if (above.current !== null && box !== null) box.scrollTop += box.scrollHeight - above.current;
    above.current = null;
  }, [first]);
  useEffect(() => {
    if (!following.current) setFresh(true);
  }, [last]);
  useLayoutEffect(() => {
    // A first screen taller than its pane is read from its top.
    if (following.current && !empty) bottom();
  });

  const newChat = (): void => {
    if (onNewChat !== undefined) return onNewChat(chat.agentId);
    const w = state.workspace?.id ?? "";
    const dock = getDock(w);
    if (dock.open && dock.chat === chat.id) setDock(w, { chat: draftId(chat.agentId) });
    else go(href.chat(draftId(chat.agentId)));
  };
  const toProject = async (projectId: string | null): Promise<void> => {
    // Words already said stay with their project: another one is another chat.
    const elsewhere = projectId !== null && (feed?.messages.length ?? 0) > 0;
    const id = elsewhere ? draftId(chat.agentId) : chat.id;
    if ((await store.chat.change(id, (w, api) => api.patch(w, id, { projectId }))) && elsewhere) newChat();
  };
  // A turn is what a person said and what came back: it stands closer together than two turns do.
  const turns: ChatMessage[][] = [];
  for (const message of feed?.messages ?? []) {
    const turn = turns.at(-1);
    if (turn === undefined || (message.by === "person" && turn.at(-1)?.by !== "person")) turns.push([message]);
    else turn.push(message);
  }
  const writes = !archived && !group && builder === undefined;

  return (
    <div
      ref={scroller}
      onScroll={(event) => {
        const box = event.currentTarget;
        following.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
        setAway(!following.current);
        if (following.current) setFresh(false);
      }}
      className="relative min-h-0 flex-1 overflow-y-auto"
    >
      {/* At least the pane's height, so that the box stands at its foot in a short chat too. */}
      <div className="flex min-h-full flex-col">
        <div className={`${COLUMN} flex flex-1 flex-col px-bar-4 py-4`}>
          {empty && (
            <div className="flex flex-1 flex-col items-center justify-center">
              {builder !== undefined && builder.empty((text) => input.current?.say(text))}
              {builder === undefined && (
                <Stack gap="s" align="center">
                  <AgentAvatar agent={agent} size={48} />
                  <Stack gap="2xs" align="center">
                    <Text role="title" as="h2">{`Hi, this is ${agent?.name ?? "your agent"}`}</Text>
                    <div className="max-w-sm text-center">
                      <Text tone="muted">{agent?.description || "Ask about the work, or hand over something small."}</Text>
                    </div>
                  </Stack>
                  {!archived && !group && (
                    <Stack gap="xs" align="center">
                      {(agent?.starters?.length ? agent.starters : STARTERS.map((one) => ({ label: one, text: one }))).map((one, at) => (
                        <Pill key={at} onClick={() => input.current?.say(one.text)}>{one.label}</Pill>
                      ))}
                    </Stack>
                  )}
                </Stack>
              )}
            </div>
          )}
          <Stack gap="l">
            {feed !== undefined && feed.next !== null && (
              <div className="flex justify-center">
                <Button
                  size="sm"
                  kind="quiet"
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
            {turns.map((turn, index) => (
              <Stack key={turn[0]?.id} gap="s">
                {turn.map((message) => {
                  const newest = message.id === last && !running;
                  return (
                    <Said
                      key={message.id}
                      message={message}
                      lit={lit === message.id}
                      agent={agent}
                      channel={chat.channel?.kind}
                      onJump={onJump}
                      {...(writes && quotable(message) && { onQuote: () => input.current?.quote(quoteOf(message)) })}
                      {...(writes && newest && message.kind === "error" && { onRetry: () => void store.chat.change(chat.id, (w, api) => api.retry(w, chat.id, message.id)) })}
                      {...(writes && chat.lead == null && { onNewChat: newChat })}
                      settings={builder === undefined && agent !== undefined ? href.agent(agent.id) : undefined}
                      asking={{
                        onAnswer: (body) => store.chat.change(chat.id, (w, api) => api.answer(w, chat.id, message.id, body)),
                        onDismiss: () => store.chat.change(chat.id, (w, api) => api.dismiss(w, chat.id, message.id)),
                        onLost: (note) => input.current?.keep(note),
                      }}
                    />
                  );
                })}
                {index === turns.length - 1 && queue?.head && <Live run={queue.head.run} chatId={chat.id} agent={agent} />}
              </Stack>
            ))}
            {turns.length === 0 && queue?.head && <Live run={queue.head.run} chatId={chat.id} agent={agent} />}
            <QueueList chat={chat} waiting={queue?.waiting ?? []} running={queue?.head?.run.status === "running"} />
          </Stack>
        </div>
        <Float>
          <div data-foot="" className={`${COLUMN} relative px-bar-4`}>
            {!away && pill !== undefined && <PillLine>{pill}</PillLine>}
            {away && (
              <DownButton
                lead={pill}
                fresh={fresh}
                onPress={() => {
                  following.current = true;
                  setAway(false);
                  setFresh(false);
                  bottom();
                }}
              />
            )}
            <Stack gap="2xs">
              {chat.channel != null && <Text role="small" tone="muted" as="p">{channelNote(chat.channel)}</Text>}
              {archived ? (
                <ArchivedBox chat={chat} />
              ) : group ? (
                <GroupFoot chat={chat} running={running} />
              ) : (
                <ChatInput ref={input} chat={chat} agent={agent} running={running} onSent={() => (following.current = true)} onProject={(id) => void toProject(id)} builder={builder !== undefined} />
              )}
            </Stack>
          </div>
        </Float>
      </div>
    </div>
  );
}

/** A group's chat is written to in its messenger; a turn under way can still be stopped here. */
function GroupFoot({ chat, running }: { chat: Chat; running: Run | null }): ReactNode {
  const { store } = useApp();
  if (running === null) return null;
  return (
    <div className="flex justify-end">
      <Button size="sm" icon={Square} disabled={running.cancelling} onClick={() => void store.chat.change(chat.id, (w, api) => api.stop(w, chat.id))}>Stop</Button>
    </div>
  );
}

interface SaidProps {
  message: ChatMessage;
  lit: boolean;
  agent: Agent | undefined;
  channel: string | undefined;
  /** Where the agent's settings are, for a failure that asks for them. */
  settings: string | undefined;
  asking: Pick<QuestionCardProps, "onAnswer" | "onDismiss" | "onLost">;
  onJump: (messageId: string) => void;
  onQuote?: () => void;
  onRetry?: () => void;
  onNewChat?: () => void;
}

function Said({ message, lit, agent, channel, settings, asking, onJump, onQuote, onRetry, onNewChat }: SaidProps): ReactNode {
  const line = quietLine(message);
  if (line !== null) return <Spoken id={message.id} lit={lit}><Happened>{line}</Happened></Spoken>;
  const quote = message.quote;
  const mine = message.by === "person";
  const quoted = quote === undefined ? null : quote.gone ? (
    <QuoteLine end={mine}>The quoted message is gone</QuoteLine>
  ) : (
    <QuoteLine end={mine} onPress={() => onJump(quote.id)}>{plain(quote.excerpt ?? "") || "A quoted message"}</QuoteLine>
  );
  const copy = message.text === "" ? null : <CopyButton value={mine && message.via === undefined ? asTyped(decomposed(message.text).text) : decomposed(message.text).text} label={mine ? "message" : "answer"} />;
  const quoteIt = onQuote === undefined ? null : <IconButton icon={Reply} label="Quote" size="compact" onClick={onQuote} />;
  if (mine) {
    const text = decomposed(message.text).text;
    const files = message.files.length > 0 && <FileList files={message.files} readOnly />;
    const acts = (
      <>
        <span>{clock(message.at)}</span>
        {copy}
        {quoteIt}
      </>
    );
    return (
      <Spoken id={message.id} lit={lit}>
        {message.sender !== undefined && (
          <Under end>
            <span>{`${message.sender.name || "Somebody"}${message.via === undefined ? "" : ` · from ${kindName(message.via)}`}`}</span>
          </Under>
        )}
        {quoted}
        {text !== "" ? (
          <SaidRow acts={acts}>
            <Bubble>
              <Fold long={text.length > LONG_CHARS || text.split("\n").length > LONG_LINES}><SaidWords text={text} /></Fold>
            </Bubble>
          </SaidRow>
        ) : (
          <SaidRow acts={acts}>{files}</SaidRow>
        )}
        <SkillChips text={message.text} className="justify-end" />
        {text !== "" && files !== false && <div className="flex justify-end">{files}</div>}
        {(message.editedAt !== null || message.sending || message.into !== undefined) && (
          <Under end>
            {message.editedAt !== null && <span>edited</span>}
            {message.sending && <span>sending…</span>}
            {message.into !== undefined && <span>taken into the running turn</span>}
          </Under>
        )}
      </Spoken>
    );
  }
  return (
    <Spoken id={message.id} lit={lit}>
      {quoted}
      {message.kind === "no_response" && <Text tone="muted" as="p">No reply: the agent finished without saying anything.</Text>}
      {message.kind === "stopped" && <Text tone="muted" as="p">{droppedWords(message.error?.code, agent?.name ?? "The agent") ?? "Stopped before the answer was finished."}</Text>}
      {message.kind === "error" && <Failure error={message.error ?? null} settings={settings} {...(onRetry !== undefined && { onRetry })} {...(onNewChat !== undefined && { onNewChat })} />}
      {message.question !== undefined && <QuestionCard id={message.id} asked={message.question} {...asking} />}
      {message.kind === "message" && message.question === undefined && message.text !== "" && (
        <div className="text-base wrap-anywhere">
          <InRunsSession runId={message.runId}>
            <Markdown text={message.text} finished breaks />
          </InRunsSession>
        </div>
      )}
      {message.files.length > 0 && <FileList files={message.files} readOnly />}
      {message.delivery !== undefined && <Delivery delivery={message.delivery} via={channel} />}
      <Worked message={message} acts={<>{message.kind === "message" && message.question === undefined && copy}{quoteIt}<span>{clock(message.at)}</span></>} />
    </Spoken>
  );
}

/** What happened in one sentence, the program's own words shut, and the one act that helps. */
function Failure({ error, settings, onRetry, onNewChat }: { error: ChatMessage["error"] | null; settings: string | undefined; onRetry?: () => void; onNewChat?: () => void }): ReactNode {
  const said = error == null ? undefined : error.code === "daily_limit" ? runErrorWords(error) : cutWords(error.code) ?? failureWords(error.code);
  const help = error?.help ?? "retry";
  return (
    <Failed>
      <Text weight={600} as="p">{said ?? "The agent could not answer."}</Text>
      {error != null && error.message !== "" && error.code !== "daily_limit" && cutWords(error.code) === null && <RawText label="Details">{`${error.code}: ${error.message}`}</RawText>}
      {help === "settings" && settings !== undefined && <Button size="sm" flush="start" href={settings}>Agent settings</Button>}
      {help === "new_chat" && onNewChat !== undefined && <Button size="sm" flush="start" onClick={onNewChat}>New chat</Button>}
      {help === "retry" && onRetry !== undefined && <Button size="sm" flush="start" icon={RotateCcw} onClick={onRetry}>Try again</Button>}
    </Failed>
  );
}

/** The line under an answer: its acts, its time, and how long the turn worked, which opens what it did. */
function Worked({ message, acts }: { message: ChatMessage; acts: ReactNode }): ReactNode {
  const { store, state } = useApp();
  const [open, setOpen] = useState(false);
  const runId = message.runId;
  const events = runId === null ? undefined : state.events.get(runId);
  const folded = useMemo(() => foldRun(events ?? [], true), [events]);
  const steps = message.steps ?? folded.steps;
  useEffect(() => {
    if (open && runId !== null) void store.loadEvents(runId);
  }, [store, open, runId]);
  const words = [message.took === undefined ? null : `Worked for ${duration(message.took)}`, steps === 0 ? null : `${steps} ${steps === 1 ? "step" : "steps"}`].filter((one) => one !== null).join(" · ");
  return (
    <>
      <Under>
        {acts}
        {words !== "" && (steps === 0 ? <span>{words}</span> : <Disclose open={open} onPress={() => setOpen(!open)}>{words}</Disclose>)}
      </Under>
      {open && (
        <Indented>
          {events === undefined ? <Text role="small" tone="muted">Reading…</Text> : folded.rows.length === 0 ? <Text role="small" tone="muted">The steps are no longer kept.</Text> : <Steps rows={folded.rows} />}
        </Indented>
      )}
    </>
  );
}

function Live({ run, chatId, agent }: { run: Run; chatId: string; agent: Agent | undefined }): ReactNode {
  const { store, state } = useApp();
  const [all, setAll] = useState(false);
  const running = run.status === "running";
  const now = useNow(running);
  const trouble = useTrouble()(run);
  const events = state.events.get(run.id);
  const rows = useMemo(() => foldRun(events ?? [], false).rows, [events]);
  const hidden = all ? 0 : Math.max(0, rows.length - 3);

  useEffect(() => {
    void store.loadEvents(run.id);
  }, [store, run.id, run.lastEvent]);

  return (
    <Stack gap="xs" align="start">
      <div role="status" className="flex">
        {trouble !== null ? (
          <TroubleLine trouble={trouble} agent={agent} onStop={() => void store.chat.change(chatId, (w, api) => api.stop(w, chatId))} />
        ) : running ? (
          <Badge tone="live">
            <span className="inline-flex items-center gap-1">
              <WorkingMark />
              {run.cancelling ? "Stopping" : RUN_WORD[run.status]}
              {run.startedAt !== null && ` · ${duration(now - run.startedAt)}`}
            </span>
          </Badge>
        ) : (
          <Text role="small" tone="muted" weight={500}>
            {RUN_WORD[run.status]}
            {run.status === "queued" && agent?.online === false && ", waiting for its machine"}
            {run.status === "waiting_folder" && run.waiting != null && `: ${run.waiting.folder ?? "its folder"}`}
          </Text>
        )}
      </div>
      {trouble === null && run.status === "queued" && agent?.online !== false && <WaitingPlace className="text-xs text-muted" />}
      {rows.length > 0 && (
        <Indented>
          {hidden > 0 && <Button size="sm" kind="quiet" flush="start" onClick={() => setAll(true)}>{`Show ${hidden} more`}</Button>}
          <InSession machineId={run.machineId} sessionId={run.sessionId}>
            <Steps rows={rows.slice(hidden)} />
          </InSession>
        </Indented>
      )}
    </Stack>
  );
}
