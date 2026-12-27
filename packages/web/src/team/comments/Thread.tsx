import { Check, ChevronDown, Copy, CornerDownRight, Link2, ListPlus, Pencil, Pin, PinOff, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Confirm, MoreMenu } from "@reemoat/ui";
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
import { actorName, outcomeWords, shownText, systemWords, type Thread as Held } from "../talk";
import type { Comment, Task } from "../types";
import { Composer, dropEdit } from "./Composer";
import { InRunsSession } from "../session/RunLink";
import { useNames } from "./names";
import { QuestionCard } from "../questions/QuestionCard";
import { Reactions } from "../reactions/Reactions";
import { SubtaskFrom } from "./SubtaskFrom";

export function SystemLine({ comment }: { comment: Comment }): ReactNode {
  const { state } = useApp();
  const names = useNames();
  const run = [...state.runs.values()].flat().find((one) => one.id === comment.system?.runId);
  return (
    <p id={comment.id} className="flex items-start gap-2 px-1 text-xs text-muted">
      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-edge-strong" />
      <span className="min-w-0 flex-1 wrap-anywhere">
        {comment.system === null ? comment.text : systemWords(comment.system, run === undefined ? null : names.agent(run.agentId))}
      </span>
      <span className="shrink-0 text-faint">{ago(comment.createdAt)}</span>
    </p>
  );
}

/** Past this a comment is shown folded. */
export const isLong = (text: string): boolean => text.length > 1500 || text.split("\n").length > 20;

/** What is selected inside the element, so that a reply starts by quoting it. */
function selectedIn(element: HTMLElement | null): string {
  const selection = window.getSelection();
  if (element === null || selection === null || selection.anchorNode === null || !element.contains(selection.anchorNode)) return "";
  return selection.toString().trim();
}

function Said({ task, comment, onReply }: { task: Task; comment: Comment; onReply: (quote: string) => void }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const [editing, setEditing] = useState(false);
  const [armed, setArmed] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const [whole, setWhole] = useState(false);
  const prefs = usePrefs();
  const body = useRef<HTMLDivElement>(null);
  const focused = state.focus?.commentId === comment.id;
  useEffect(() => {
    if (focused) setWhole(true);
  }, [focused]);
  if (comment.kind === "system") return <SystemLine comment={comment} />;
  if (comment.deleted) return <p id={comment.id} className="text-xs text-faint italic">This comment was deleted.</p>;
  const rights = rightsOf(state.workspace?.role);
  const mine = comment.author.type === "person" && comment.author.id === state.me?.id;
  const author = actorName(comment.author, names);
  const outcomes = state.outcomes.get(comment.id) ?? [];
  const long = prefs.foldLong && isLong(comment.text);
  const reactions = <Reactions reactions={comment.reactions ?? []} onReact={(emoji, given) => void store.react(task.id, comment.id, emoji, given)} />;
  return (
    <div id={comment.id} className="flex gap-2.5">
      {comment.author.type === "agent" ? <AgentAvatar agent={state.agents.find((one) => one.id === comment.author.id)} /> : <PersonAvatar name={author} />}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          {comment.author.type === "agent" ? <AgentName agent={state.agents.find((one) => one.id === comment.author.id)} fallback={author} className="font-semibold" /> : <span className="font-semibold">{author}</span>}
          <span className="text-2xs text-faint">{ago(comment.createdAt)}</span>
          {comment.editedAt !== null && <span className="text-2xs text-faint">edited</span>}
          {comment.via !== undefined && <span className="text-2xs text-faint">via {comment.via.client}</span>}
          {comment.kind === "progress_update" && <Badge>Progress</Badge>}
        </p>
        {editing ? (
          <div className="mt-1">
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
          <QuestionCard asked={comment.question} onAnswer={(choices, text) => store.answerQuestion(task.id, comment.id, choices, text)} />
        ) : (
          <div ref={body} className="text-sm wrap-anywhere">
            <div className={long && !whole ? "max-h-60 overflow-hidden" : undefined}>
              <InRunsSession runId={comment.runId}>
                <Markdown text={shownText(comment.text)} finished />
              </InRunsSession>
            </div>
            {long && (
              <button type="button" aria-expanded={whole} onClick={() => setWhole(!whole)} className="tap mt-1 text-xs text-muted underline underline-offset-2">
                {whole ? "Show less" : "Show all"}
              </button>
            )}
          </div>
        )}
        {!editing && <SkillChips text={comment.text} className="mt-1" />}
        {!editing && (
          <div className="mt-1 empty:hidden">
            <FileList files={readFiles(comment.files)} full={prefs.images === "full"} />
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
        {!editing && (comment.reactions?.length ?? 0) > 0 && <div className="mt-1">{reactions}</div>}
        {outcomes.length > 0 && (
          <ul className="mt-1 flex flex-col gap-0.5">
            {outcomes.map((one) => (
              <li key={one.id} className={`text-2xs ${one.status === "blocked" ? "text-danger" : "text-muted"}`}>
                {outcomeWords(one, names.agent(one.id))}
              </li>
            ))}
          </ul>
        )}
        {!editing && (
          <div className="-ml-1.5 flex flex-wrap items-center">
            {(comment.reactions?.length ?? 0) === 0 && reactions}
            <IconButton icon={CornerDownRight} label={`Reply to ${author}`} size="sm" onClick={() => onReply(selectedIn(body.current))} />
            <MoreMenu
              label={`More for ${author}'s comment`}
              items={() => [
                { kind: "act", label: "Copy text", icon: Copy, onPick: () => copy(comment.text, "Text") },
                { kind: "act", label: "Copy link", icon: Link2, onPick: () => copy(shareable(`${href.task(task.id)}/${comment.id}`), "Link") },
                ...(rights.write ? [{ kind: "act" as const, label: "Make a subtask", icon: ListPlus, onPick: () => setSplitting(true) }] : []),
                ...(rights.write ? [{ kind: "act" as const, label: comment.pinned ? "Unpin comment" : "Pin comment", icon: comment.pinned ? PinOff : Pin, onPick: () => void pin(store, task.id, comment) }] : []),
                ...(mine ? [{ kind: "act" as const, label: "Edit comment", icon: Pencil, onPick: () => setEditing(true) }] : []),
                ...(mine || rights.people ? [{ kind: "line" as const }, { kind: "act" as const, label: "Delete…", icon: Trash2, danger: true, onPick: () => setArmed(true) }] : []),
              ]}
            />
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
          </div>
        )}
        {splitting && <SubtaskFrom comment={comment} onClose={() => setSplitting(false)} />}
      </div>
    </div>
  );
}

async function pin(store: TeamStore, taskId: string, comment: Comment): Promise<void> {
  await store.act(async (w) => {
    await store.client.pinComment(w, comment.id, comment.pinned == null);
    await store.loadTalk(taskId);
  });
}

/** The task's pinned comments, above the discussion and in its order. */
export function PinnedComments({ task, comments }: { task: Task; comments: readonly Comment[] }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const pinned = comments.filter((one) => one.pinned != null && !one.deleted).sort((a, b) => a.createdAt - b.createdAt);
  if (pinned.length === 0) return null;
  return (
    <section aria-label="Pinned comments" className="mb-3 flex flex-col gap-2">
      {pinned.map((comment) => (
        <div key={comment.id} className="flex items-start gap-2 rounded-lg bg-sunken p-2">
          <Icon as={Pin} size={13} className="mt-1 shrink-0 text-muted" />
          <div className="min-w-0 flex-1">
            <button type="button" className="tap text-xs font-semibold" onClick={() => document.getElementById(comment.id)?.scrollIntoView({ block: "center" })}>
              {actorName(comment.author, names)}
            </button>
            <div className="max-h-32 overflow-y-auto text-sm wrap-anywhere">
              <Markdown text={shownText(comment.text)} finished />
            </div>
            <SkillChips text={comment.text} />
          </div>
          {rightsOf(state.workspace?.role).write && <IconButton icon={PinOff} label="Unpin comment" size="sm" onClick={() => void pin(store, task.id, comment)} />}
        </div>
      ))}
    </section>
  );
}

export function Thread({ task, thread, folded }: { task: Task; thread: Held; folded: boolean }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const [replying, setReplying] = useState<{ id: string; quote: string } | null>(null);
  const [opened, setOpened] = useState(false);
  const { root, replies } = thread;
  const rights = rightsOf(state.workspace?.role);
  const all = [root, ...replies];
  const wanted = all.some((one) => one.id === state.focus?.commentId);
  useEffect(() => {
    if (wanted) setOpened(true);
  }, [wanted]);
  // A thread has one resolution, the newest; it may sit on a reply.
  const resolved = all.filter((one) => one.resolved !== null).sort((a, b) => b.resolved!.at - a.resolved!.at)[0];

  const resolve = (comment: Comment, on: boolean): void =>
    void store.act(async (w) => {
      await store.client.resolveComment(w, comment.id, on);
      await store.loadTalk(task.id);
    });

  if (root.kind === "system" && replies.length === 0) return <SystemLine comment={root} />;
  if (resolved !== undefined && !opened) {
    const authors = [...new Set(all.filter((one) => !one.deleted && one.kind !== "system").map((one) => actorName(one.author, names)))];
    return (
      <button type="button" onClick={() => setOpened(true)} className="tap flex min-h-9 w-full items-center gap-2 rounded-lg px-3 text-left text-xs text-muted hover:bg-raised bg-fill">
        <Icon as={Check} size={13} />
        <span className="min-w-0 flex-1 truncate">
          Resolved · {all.length} {all.length === 1 ? "comment" : "comments"} · {authors.join(", ")}
        </span>
        <Icon as={ChevronDown} size={13} />
      </button>
    );
  }
  const shut = folded && !opened && replies.length > 0;
  const target = all.find((one) => one.id === replying?.id);
  return (
    <article className="rounded-sheet bg-surface p-4 [--field:var(--color-fill)]">
      <Said task={task} comment={root} onReply={(quote) => setReplying({ id: root.id, quote })} />
      {shut ? (
        <button type="button" onClick={() => setOpened(true)} className="tap ml-8 flex min-h-8 items-center gap-1 text-xs text-muted hover:text-fg">
          <Icon as={ChevronDown} size={13} />
          {replies.length} {replies.length === 1 ? "reply" : "replies"}
        </button>
      ) : (
        replies.length > 0 && (
          <div className="mt-3 flex flex-col gap-3 border-t border-edge pt-3">
            {replies.map((reply) => (
              <Said key={reply.id} task={task} comment={reply} onReply={(quote) => setReplying({ id: reply.id, quote })} />
            ))}
          </div>
        )
      )}
      {rights.write && !root.deleted && (
        <div className="mt-1">
          {resolved === undefined ? (
            <Button size="sm" tone="ghost" onClick={() => resolve(root, true)}>
              <Icon as={Check} size={13} />
              Resolve thread
            </Button>
          ) : (
            <Button size="sm" tone="ghost" onClick={() => resolve(resolved, false)}>
              <Icon as={RotateCcw} size={13} />
              Reopen thread
            </Button>
          )}
        </div>
      )}
      {target !== undefined && (
        <div className="mt-2 ml-8">
          <Composer key={`${target.id}:${replying!.quote}`} seed={replying!.quote} task={task} parentId={target.id} placeholder="Write a reply…" onDone={() => setReplying(null)} autoFocus />
          <Button size="sm" tone="ghost" onClick={() => setReplying(null)}>Close</Button>
        </div>
      )}
    </article>
  );
}
