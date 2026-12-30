import { Check, ChevronDown, ChevronRight, Circle, Copy, CornerDownRight, Link2, ListPlus, Pencil, Pin, PinOff, RotateCcw, ScrollText, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { COARSE, Confirm, EventLine, FoldedPost, FootLine, ReplyRest, ReplyRow, Inline, Line, Lines, MoreMenu, Post, PostCard, Text, type MenuItem, Cut } from "@reemoat/ui";
import { Badge, Button, Icon, IconButton } from "../../ui/bits";
import { Markdown } from "../../ui/Markdown";
import { useApp } from "../context";
import { usePrefs } from "../prefs";
import { ago, AgentAvatar, copy, PersonAvatar } from "../parts";
import { FileList } from "../fileUi";
import { readFiles } from "../files";
import { rightsOf } from "../roles";
import { href, shareable } from "../route";
import type { TeamStore } from "../store";
import { AgentName } from "../agents/AgentLink";
import { SkillChips } from "../skills/Chips";
import { actorName, answeredByComment, linkTasks, outcomeWords, shownText, systemWords, type Thread as Held } from "../talk";
import type { Comment, Run, Task } from "../types";
import { LogWindow } from "../task/LogWindow";
import { stamp, type ThreadRun } from "../task/feed";
import { RunBlock } from "../task/RunBlock";
import { hasLog, plainWords } from "../task/model";
import { useCollapsed, useFoldRound } from "./collapsed";
import { Composer, dropEdit, heldReply, keepReply } from "./Composer";
import { InRunsSession } from "../session/RunLink";
import { asTyped } from "../plainLine";
import { useNames } from "./names";
import { QuestionCard } from "../questions/QuestionCard";
import { askedLine } from "../questions/words";
import { Reactions } from "../reactions/Reactions";
import { SubtaskFrom } from "./SubtaskFrom";

/** A server's line in words, naming the run's agent, or the task's where nothing ran. */
function useSystemWords(): (comment: Comment) => string {
  const { state } = useApp();
  const names = useNames();
  return (comment) => {
    const system = comment.system;
    if (system === null) return comment.text;
    const run = [...state.runs.values()].flat().find((one) => one.id === system.runId);
    const agentId = run?.agentId ?? (system.code === "not_started" ? state.tasks.find((one) => one.id === comment.taskId)?.agentId : undefined);
    return systemWords(system, agentId == null ? null : names.agent(agentId), names);
  };
}

export function SystemLine({ comment }: { comment: Comment }): ReactNode {
  const { state } = useApp();
  const run = [...state.runs.values()].flat().find((one) => one.id === comment.system?.runId);
  const agent = run === undefined ? undefined : state.agents.find((one) => one.id === run.agentId);
  const words = useSystemWords()(comment);
  return (
    <EventLine id={comment.id} mark={agent === undefined ? <Icon as={Circle} size={12} /> : <AgentAvatar agent={agent} size={16} />} at={<Age at={comment.createdAt} />} title={words}>
      {words}
    </EventLine>
  );
}

/** After "Show less": the comment's head, where the fold left it above the window. */
function headBack(from: HTMLElement, id: string): void {
  let scroller = from.parentElement;
  while (scroller !== null && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
  requestAnimationFrame(() => {
    const post = document.getElementById(id);
    if (post !== null && scroller !== null && post.getBoundingClientRect().top < scroller.getBoundingClientRect().top) post.scrollIntoView({ block: "start" });
  });
}

const Age = ({ at }: { at: number }): ReactNode => <span title={stamp(at)}>{ago(at)}</span>;

/** Past this a comment is shown folded. */
export const isLong = (text: string): boolean => text.length > 1500 || text.split("\n").length > 20;

/** What is selected inside the element, so that a reply starts by quoting it. */
function selectedIn(element: HTMLElement | null): string {
  const selection = window.getSelection();
  if (element === null || selection === null || selection.anchorNode === null || !element.contains(selection.anchorNode)) return "";
  return selection.toString().trim();
}

function Said({ task, comment, onReply, onLost, thread, onFold }: { task: Task; comment: Comment; onReply: (quote: string) => void; /** A note that was not sent, for the reply box under it. */ onLost: (note: string) => void; thread?: MenuItem; /** Of the comment that heads a thread. */ onFold?: () => void }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const [editing, setEditing] = useState(false);
  const [armed, setArmed] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const [log, setLog] = useState<Run | null>(null);
  const [whole, setWhole] = useState(false);
  const prefs = usePrefs();
  const body = useRef<HTMLDivElement>(null);
  // Pressing "…" may drop the selection, so it is read as the press begins.
  const picked = useRef("");
  const said = useSystemWords();
  const focused = state.focus?.commentId === comment.id;
  useEffect(() => {
    if (focused) setWhole(true);
  }, [focused]);
  const fold = onFold === undefined ? undefined : <IconButton icon={ChevronDown} label="Collapse thread" size="sm" onClick={onFold} />;
  if (comment.kind === "system") return <Post id={comment.id} face={<Icon as={Circle} size={12} />} head={<Text role="small" tone="muted" truncate>{said(comment)}</Text>} />;
  if (comment.deleted) return <Post id={comment.id} face={<Icon as={Trash2} size={14} />} head={<Text role="small" tone="faint">This comment was deleted.</Text>} acts={fold} />;
  const rights = rightsOf(state.workspace?.role);
  const mine = comment.author.type === "person" && comment.author.id === state.me?.id;
  const author = actorName(comment.author, names);
  const agent = comment.author.type === "agent" ? state.agents.find((one) => one.id === comment.author.id) : undefined;
  const outcomes = state.outcomes.get(comment.id) ?? [];
  const long = prefs.foldLong && isLong(comment.text);
  const run = comment.author.type === "agent" && rights.runDetails ? (state.runs.get(task.id) ?? []).find((one) => one.id === comment.runId && hasLog(one)) : undefined;
  const keys = new Map(state.tasks.map((one) => [one.key, `mention://task/${one.id}`]));
  const react = (emoji: string, given: boolean): void => void store.react(task.id, comment.id, emoji, given);
  const items = (): MenuItem[] => [
    ...(rights.write ? [{ kind: "act" as const, label: "Reply", icon: CornerDownRight, onPick: () => onReply(picked.current || selectedIn(body.current)) }] : []),
    { kind: "act", label: "Copy text", icon: Copy, onPick: () => copy(comment.author.type === "person" ? asTyped(comment.text) : comment.text, "Text") },
    { kind: "act", label: "Copy link", icon: Link2, onPick: () => copy(shareable(`${href.task(task.id)}/${comment.id}`), "Link") },
    ...(rights.write ? [{ kind: "act" as const, label: "Make a subtask", icon: ListPlus, onPick: () => setSplitting(true) }] : []),
    ...(rights.write ? [{ kind: "act" as const, label: comment.pinned ? "Unpin" : "Pin", icon: comment.pinned ? PinOff : Pin, onPick: () => void pin(store, task.id, comment) }] : []),
    ...(mine ? [{ kind: "act" as const, label: "Edit", icon: Pencil, onPick: () => setEditing(true) }] : []),
    ...(thread === undefined ? [] : [thread]),
    ...(mine || rights.people ? [{ kind: "line" as const }, { kind: "act" as const, label: "Delete…", icon: Trash2, danger: true, onPick: () => setArmed(true) }] : []),
  ];
  return (
    <Post
      id={comment.id}
      face={comment.author.type === "agent" ? <AgentAvatar agent={agent} size={20} /> : <PersonAvatar name={author} size={20} />}
      head={
        <>
          {comment.author.type === "agent" ? <AgentName agent={agent} fallback={author} reach className="max-w-40 min-w-0 font-semibold" /> : <span className="max-w-40 min-w-0 truncate font-semibold" title={author}>{author}</span>}
          <span className="shrink-0 text-2xs text-faint">
            <span title={[stamp(comment.createdAt), ...(comment.kind === "progress_update" ? ["Progress"] : []), ...(comment.via === undefined ? [] : [`via ${comment.via.client}`])].join(" · ")}>{ago(comment.createdAt)}</span>
          </span>
          {comment.editedAt !== null && <span className="shrink-0 text-2xs text-faint">edited</span>}
          {comment.via !== undefined && <span className="hidden shrink-0 text-2xs text-faint sm:inline">via {comment.via.client}</span>}
          {comment.kind === "progress_update" && (
            <span className="hidden shrink-0 sm:inline">
              <Badge>Progress</Badge>
            </span>
          )}
        </>
      }
      mark={run === undefined ? undefined : <IconButton icon={ScrollText} label="Full log" size="sm" onClick={() => setLog(run)} />}
      acts={
        <Inline gap="2xs" controls="sm">
          <Reactions only="add" reactions={comment.reactions ?? []} onReact={react} />
          <span onPointerDownCapture={() => void (picked.current = selectedIn(body.current))}>
            <MoreMenu label={`More for ${author}'s comment`} items={items} />
          </span>
          {fold}
        </Inline>
      }
    >
      {editing ? (
        <div>
          <Composer task={task} parentId={comment.parentId} editing={comment} placeholder="Edit the comment" onDone={() => setEditing(false)} autoFocus />
          <Button
            size="sm"
            tone="ghost"
            onClick={() => {
              dropEdit(store, state.workspace?.id ?? "", task.id, comment.id);
              setEditing(false);
            }}
          >
            Cancel edit
          </Button>
        </div>
      ) : comment.question !== undefined ? (
        <QuestionCard
          id={comment.id}
          asked={comment.question}
          onAnswer={(body) => store.answerQuestion(task.id, comment.id, body)}
          onDismiss={() => store.dismissQuestion(task.id, comment.id)}
          onLost={(note) => onLost(note)}
        />
      ) : (
        <div ref={body} className="text-sm wrap-anywhere">
          <Cut on={long && !whole}>
            <InRunsSession runId={comment.runId}>
              <Markdown text={linkTasks(shownText(comment.text), (key) => keys.get(key) ?? null)} finished breaks />
            </InRunsSession>
          </Cut>
          {long && (
            <button type="button" aria-expanded={whole} onClick={(event) => { setWhole(!whole); if (whole) headBack(event.currentTarget, comment.id); }} className="tap mt-1 text-xs text-muted underline underline-offset-2">
              {whole ? "Show less" : "Show all"}
            </button>
          )}
        </div>
      )}
      {!editing && <SkillChips text={comment.text} className="mt-1" />}
      {!editing && (
        <div className="mt-1 empty:hidden">
          <FileList files={readFiles(comment.files)} full={prefs.images === "full"} readOnly />
        </div>
      )}
      {(comment.subtaskIds?.length ?? 0) > 0 && (
        <ul className="mt-1 flex flex-col">
          {state.tasks
            .filter((one) => comment.subtaskIds?.includes(one.id))
            .map((one) => (
              <li key={one.id} className="text-xs text-muted wrap-anywhere">
                Subtask made:{" "}
                <a href={href.task(one.id)} className="underline underline-offset-2 hover:text-fg">
                  {one.key} {one.title}
                </a>
              </li>
            ))}
        </ul>
      )}
      {!editing && (comment.reactions?.length ?? 0) > 0 && (
        <div className="mt-1">
          <Reactions only="chips" reactions={comment.reactions ?? []} onReact={react} />
        </div>
      )}
      {outcomes.length > 0 && (
        <ul className="mt-1 flex flex-col gap-0.5">
          {outcomes.map((one) => (
            <li key={one.id} className={`text-2xs ${one.status === "blocked" ? "text-danger" : "text-muted"}`}>
              {outcomeWords(one, names.agent(one.id))}
            </li>
          ))}
        </ul>
      )}
      {armed && (
        <Confirm
          title="Delete this comment?"
          confirm="Delete"
          danger
          onClose={() => setArmed(false)}
          onConfirm={() => {
            setArmed(false);
            void store.act((w) => store.client.deleteComment(w, comment.id)).then((done) => {
              if (done) void store.loadTalk(task.id);
            });
          }}
        >
          Runs it started are withdrawn.
        </Confirm>
      )}
      {splitting && <SubtaskFrom comment={comment} onClose={() => setSplitting(false)} />}
      {log !== null && <LogWindow run={log} onClose={() => setLog(null)} />}
    </Post>
  );
}

async function pin(store: TeamStore, taskId: string, comment: Comment): Promise<void> {
  await store.act(async (w) => {
    await store.client.pinComment(w, comment.id, comment.pinned == null);
    await store.loadTalk(taskId);
  });
}

/** A comment's words on one line. */
function lineOf(comment: Comment): string {
  if (comment.deleted) return "This comment was deleted.";
  if (comment.system !== null) return systemWords(comment.system, null);
  return plainWords(shownText((comment.question === undefined ? "" : askedLine(comment.question)) || comment.text).replace(/\*\*(@[^*]+)\*\*/g, "$1"));
}

const face = (comment: Comment, name: string, agents: readonly { id: string }[]): ReactNode =>
  comment.author.type === "agent" ? <AgentAvatar agent={agents.find((one) => one.id === comment.author.id) as Parameters<typeof AgentAvatar>[0]["agent"]} size={20} /> : <PersonAvatar name={name} size={20} />;

/** The task's pinned comments, above the discussion and in its order. */
export function PinnedComments({ task, comments }: { task: Task; comments: readonly Comment[] }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const pinned = comments.filter((one) => one.pinned != null && !one.deleted).sort((a, b) => a.createdAt - b.createdAt);
  if (pinned.length === 0) return null;
  const writes = rightsOf(state.workspace?.role).write;
  return (
    <section aria-label="Pinned comments">
      <Lines>
        {pinned.map((comment) => {
          const name = actorName(comment.author, names);
          const words = lineOf(comment);
          return (
            <Line
              key={comment.id}
              lead={<Icon as={Pin} size={14} className="text-muted" />}
              onPress={() => store.box.point(task.id, { commentId: comment.id })}
              title={
                <>
                  <span className="flex shrink-0 items-center">{face(comment, name, state.agents)}</span>
                  <span className="max-w-[35%] shrink-0 truncate font-semibold" title={name}>{name}</span>
                  <span className="min-w-0 flex-1 truncate text-muted" title={words}>{words}</span>
                </>
              }
              {...(writes && { more: <IconButton icon={PinOff} label="Unpin comment" size="sm" onClick={() => void pin(store, task.id, comment)} /> })}
              end={
                <span className="text-2xs text-faint">
                  <Age at={comment.createdAt} />
                </span>
              }
            />
          );
        })}
      </Lines>
    </section>
  );
}

export function Thread({ task, thread, runs }: { task: Task; thread: Held; runs: ThreadRun[] }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const collapsed = useCollapsed(task.id);
  const round = useFoldRound();
  const { root, replies } = thread;
  const rights = rightsOf(state.workspace?.role);
  const all = [root, ...replies];
  // A thread has one resolution, the newest; it may sit on a reply.
  const resolved = all.filter((one) => one.resolved !== null).sort((a, b) => b.resolved!.at - a.resolved!.at)[0];
  const [replying, setReplying] = useState<{ id: string; quote: string; focus: boolean; again?: number; tick?: number } | null>(() => {
    const held = rights.write && resolved === undefined ? all.find((one) => !one.deleted && heldReply(task.id, one.id)) : undefined;
    return held === undefined ? null : { id: held.id, quote: "", focus: false };
  });
  // What a link pointed into, or a press opened: for this visit, until threads are collapsed again.
  const [peek, setPeek] = useState<number | null>(null);
  const [unsettled, setUnsettled] = useState<number | null>(null);
  const entries = state.talk.get(task.id) ?? [];
  const { commentId, runId } = state.focus ?? {};
  // A failed run's line is not drawn beside its run, so pointing at it points at the run.
  const behind = entries.flatMap((one) => (one.type === "comment" && one.comment.id === commentId ? [one.comment.system?.runId] : []))[0];
  const wanted = all.some((one) => one.id === commentId) || runs.some(({ run }) => run.id === runId || run.id === commentId || run.id === behind);
  useEffect(() => {
    if (!wanted) return;
    setPeek(round);
    setUnsettled(round);
  }, [wanted]);

  const resolve = (comment: Comment, on: boolean): void =>
    void store.act(async (w) => {
      await store.client.resolveComment(w, comment.id, on);
      setUnsettled(null);
      await store.loadTalk(task.id);
    });

  if (root.kind === "system" && replies.length === 0 && runs.length === 0) return <SystemLine comment={root} />;
  const shut = collapsed.has(root.id) && peek !== round;
  const open = resolved !== undefined && unsettled === round;
  if (resolved !== undefined && !open) {
    const said = all.filter((one) => !one.deleted && one.kind !== "system");
    const authors = [...new Set(said.map((one) => actorName(one.author, names)))];
    const words = `${said.length} resolved ${said.length === 1 ? "comment" : "comments"} from ${authors.join(", ")}`;
    return (
      <PostCard>
        <FootLine expanded={false} lead={<Icon as={Check} size={14} />} words={<span title={words}>{words}</span>} trail={<Icon as={ChevronRight} size={14} />} onPress={() => {
          collapsed.set(root.id, false);
          setUnsettled(round);
        }} />
      </PostCard>
    );
  }
  if (shut) {
    const name = root.deleted ? "Deleted" : actorName(root.author, names);
    return (
      <PostCard>
        <FoldedPost
          id={root.id}
          face={root.deleted ? <Icon as={Trash2} size={14} /> : face(root, name, state.agents)}
          name={name}
          at={<Age at={root.createdAt} />}
          words={lineOf(root)}
          {...(replies.length > 0 && { note: `${replies.length} ${replies.length === 1 ? "reply" : "replies"}` })}
          onPress={() => {
            collapsed.set(root.id, false);
            setPeek(null);
          }}
        />
      </PostCard>
    );
  }
  // The head's field, or the one of the reply that was chosen.
  const field = all.find((one) => one.id === replying?.id && !one.deleted) ?? (root.deleted ? undefined : root);
  const resolution: MenuItem | undefined =
    rights.write && !root.deleted
      ? resolved === undefined
        ? { kind: "act", label: "Resolve thread", icon: Check, onPick: () => resolve(root, true) }
        : { kind: "act", label: "Reopen thread", icon: RotateCcw, onPick: () => resolve(resolved, false) }
      : undefined;
  const fold = (): void => {
    setPeek(null);
    collapsed.set(root.id, true);
  };
  // A quote makes the field again, to be read into it; without one the field already there takes the caret.
  const reply = (id: string) => (quote: string): void =>
    setReplying((was) => (quote === "" && (was?.id ?? root.id) === id ? { id, quote: was?.quote ?? "", focus: true, ...(was?.again !== undefined && { again: was.again }), tick: Date.now() } : { id, quote, focus: true, again: Date.now() }));
  // The box is made again, so that it reads what was kept for it.
  const lost = (id: string) => (note: string): void => {
    if (keepReply(task.id, id, note)) setReplying({ id, quote: "", focus: false, again: Date.now() });
  };
  const runsUnder = (id: string): ReactNode[] =>
    runs
      .filter((one) => one.after === id)
      .map(({ run, stoppedBy }) => <RunBlock key={run.id} inside run={run} answered={answeredByComment(run, entries)} stoppedBy={stoppedBy === null ? null : actorName(stoppedBy, names)} />);
  return (
    <PostCard>
      {resolved !== undefined && <FootLine expanded lead={<Icon as={Check} size={14} />} words="Resolved" trail={<span className="text-xs font-semibold text-fg">Collapse</span>} onPress={() => setUnsettled(null)} />}
      {/* One flat list, so a run that moves under a later reply stays as it was opened. */}
      {[root, ...replies].flatMap((one, index) => [
        <Said key={one.id} task={task} comment={one} onReply={reply(one.id)} onLost={lost(one.id)} {...(index === 0 && { thread: resolution, onFold: fold })} />,
        ...runsUnder(one.id),
      ])}
      {rights.write && resolved === undefined && field !== undefined && (
        <ReplyFoot
          task={task}
          target={field}
          head={field.id === root.id}
          replying={replying}
          onHead={(focus) => setReplying({ id: root.id, quote: "", focus, again: Date.now() })}
        />
      )}
    </PostCard>
  );
}

/** Whether this has come within 600px of the window of what scrolls it; once it has, it stays so. */
function useNear(eager: boolean): [RefObject<HTMLDivElement | null>, boolean, () => void] {
  const here = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(eager);
  useEffect(() => {
    const element = here.current;
    if (near || element === null) return;
    let root = element.parentElement;
    while (root !== null && !/(auto|scroll)/.test(getComputedStyle(root).overflowY)) root = root.parentElement;
    const watch = new IntersectionObserver((seen) => seen.some((one) => one.isIntersecting) && setNear(true), { root, rootMargin: "600px 0px" });
    watch.observe(element);
    return () => watch.disconnect();
  }, [near]);
  if (eager && !near) setNear(true);
  return [here, near || eager, () => setNear(true)];
}

/** A thread's foot: the field, whose editor is made when the foot comes near. */
function ReplyFoot({ task, target, head, replying, onHead }: { task: Task; target: Comment; head: boolean; replying: { quote: string; focus: boolean; again?: number; tick?: number } | null; onHead: (focus: boolean) => void }): ReactNode {
  const { state } = useApp();
  const names = useNames();
  const [here, near, make] = useNear(replying !== null);
  const [pressed, setPressed] = useState(false);
  const face = <PersonAvatar name={state.me?.name ?? "You"} size={20} />;
  const words = head ? "Leave a reply…" : `Reply to ${actorName(target.author, names)}…`;
  const rest = (): void => {
    setPressed(true);
    make();
  };
  return (
    <div ref={here} className="rounded-b-[inherit]">
      {near ? (
        <Composer
          key={`${target.id}:${replying?.again ?? 0}`}
          task={task}
          parentId={target.id}
          seed={replying?.quote ?? ""}
          placeholder={words}
          autoFocus={pressed || (replying?.focus ?? false)}
          {...(!head && { onDone: () => onHead(!window.matchMedia(COARSE).matches) })}
          row={{ face, ...(!head && { back: () => onHead(true) }), ...(replying?.tick !== undefined && { focusAt: replying.tick }) }}
        />
      ) : (
        <ReplyRow face={face} field={<ReplyRest words={words} onFocus={rest} />} acts={<span className="h-8 w-18" />} onPress={rest} />
      )}
    </div>
  );
}
