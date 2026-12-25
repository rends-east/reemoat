import { ChevronDown, CornerDownRight, Send } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, Icon, IconButton, tabPill } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Markdown } from "../../ui/Markdown";
import { useApp } from "../context";
import { ago, AgentAvatar, PersonAvatar } from "../parts";
import type { Comment, Run, Task } from "../types";
import { RunBlock } from "./RunBlock";

type Filter = "all" | "comments" | "events";

type Item =
  | { at: number; kind: "event"; key: string; text: string }
  | { at: number; kind: "thread"; key: string; root: Comment; replies: Comment[] }
  | { at: number; kind: "run"; key: string; run: Run };

export function Activity({ task, runs }: { task: Task; runs: Run[] }): ReactNode {
  const { extras } = useApp();
  const [filter, setFilter] = useState<Filter>("all");
  const [subscribed, setSubscribed] = useState(true);
  const [folded, setFolded] = useState(false);
  const comments = extras?.comments(task.id) ?? [];
  const history = extras?.history(task.id) ?? [{ id: "created", at: task.createdAt, text: "Task created" }];
  const items: Item[] = [
    ...history.map((one): Item => ({ at: one.at, kind: "event", key: one.id, text: one.text })),
    ...comments.filter((one) => one.parentId === null).map((root): Item => ({ at: root.at, kind: "thread", key: root.id, root, replies: comments.filter((one) => one.parentId === root.id) })),
    ...runs.map((run): Item => ({ at: run.queuedAt, kind: "run", key: run.id, run })),
  ]
    .filter((item) => filter === "all" || (filter === "comments" ? item.kind === "thread" : item.kind !== "thread"))
    .sort((a, b) => a.at - b.at);

  return (
    <section aria-label="Activity" className="mt-6 border-t border-edge pt-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-1 text-base font-semibold">Activity</h2>
        {extras !== null && (
          <>
            {(["all", "comments", "events"] as const).map((one) => (
              <button key={one} type="button" aria-pressed={filter === one} onClick={() => setFilter(one)} className={tabPill(filter === one)}>
                {one === "all" ? "All" : one === "comments" ? "Comments" : "Events"}
              </button>
            ))}
            <span className="flex-1" />
            <Button size="sm" tone="ghost" onClick={() => setFolded(!folded)}>{folded ? "Expand threads" : "Collapse threads"}</Button>
            <Button size="sm" tone="ghost" onClick={() => setSubscribed(!subscribed)}>{subscribed ? "Unsubscribe" : "Subscribe"}</Button>
          </>
        )}
      </div>
      <div className="flex flex-col gap-3">
        {items.map((item) =>
          item.kind === "event" ? (
            <p key={item.key} className="flex items-center gap-2 px-1 text-xs text-muted">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-edge-strong" />
              <span className="min-w-0 flex-1">{item.text}</span>
              <span className="shrink-0 text-faint">{ago(item.at)}</span>
            </p>
          ) : item.kind === "run" ? (
            <RunBlock key={item.key} run={item.run} />
          ) : (
            <Thread key={item.key} task={task} root={item.root} replies={item.replies} folded={folded} />
          ),
        )}
        {items.length === 0 && <p className="px-1 text-sm text-muted">Nothing here yet.</p>}
      </div>
    </section>
  );
}

function Said({ comment, children }: { comment: Comment; children?: ReactNode }): ReactNode {
  const { state } = useApp();
  return (
    <div className="flex gap-2.5">
      {comment.agentId === null ? (
        <PersonAvatar name={comment.author} />
      ) : (
        <AgentAvatar agent={state.agents.find((one) => one.id === comment.agentId)} />
      )}
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-2 text-sm">
          <span className="font-semibold">{comment.author}</span>
          <span className="text-2xs text-faint">{ago(comment.at)}</span>
        </p>
        <div className="text-sm wrap-anywhere">
          <Markdown text={comment.body} finished />
        </div>
        {children}
      </div>
    </div>
  );
}

function Thread({ task, root, replies, folded }: { task: Task; root: Comment; replies: Comment[]; folded: boolean }): ReactNode {
  const [replying, setReplying] = useState(false);
  const [opened, setOpened] = useState(false);
  const shut = folded && !opened && replies.length > 0;
  return (
    <article className="rounded-lg border border-edge bg-surface p-3">
      <Said comment={root}>
        <Button size="sm" tone="ghost" onClick={() => setReplying(!replying)} className="mt-1 -ml-2.5">
          <Icon as={CornerDownRight} size={13} />
          Reply
        </Button>
      </Said>
      {shut ? (
        <button type="button" onClick={() => setOpened(true)} className="tap ml-8 flex min-h-8 items-center gap-1 text-xs text-muted hover:text-fg">
          <Icon as={ChevronDown} size={13} />
          {replies.length} {replies.length === 1 ? "reply" : "replies"}
        </button>
      ) : (
        replies.length > 0 && (
          <div className="mt-2 ml-3 flex flex-col gap-3 border-l border-edge pl-4">
            {replies.map((reply) => (
              <Said key={reply.id} comment={reply} />
            ))}
          </div>
        )
      )}
      {replying && (
        <div className="mt-2 ml-8">
          <Composer task={task} parentId={root.id} placeholder="Write a reply…" onSent={() => setReplying(false)} autoFocus />
        </div>
      )}
    </article>
  );
}

export function Composer({
  task,
  parentId = null,
  placeholder = "Leave a comment…",
  onSent,
  autoFocus = false,
}: {
  task: Task;
  parentId?: string | null;
  placeholder?: string;
  onSent?: () => void;
  autoFocus?: boolean;
}): ReactNode {
  const { extras } = useApp();
  const key = `reemoat.team.comment.${task.id}.${parentId ?? ""}`;
  const [body, setBody] = useState(() => window.sessionStorage.getItem(key) ?? "");
  const write = (next: string): void => {
    setBody(next);
    window.sessionStorage.setItem(key, next);
  };
  const send = (): void => {
    if (body.trim() === "") return;
    extras?.addComment(task.id, parentId, body.trim());
    write("");
    onSent?.();
  };
  return (
    <div className="flex items-end gap-2 rounded-lg border border-edge-strong bg-surface p-1.5">
      <textarea
        {...VERBATIM_FIELD}
        autoFocus={autoFocus}
        rows={1}
        value={body}
        onChange={(event) => write(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) send();
        }}
        aria-label={placeholder}
        placeholder={placeholder}
        className="max-h-40 min-h-8 min-w-0 flex-1 resize-none bg-transparent px-2 py-1 text-sm outline-none [field-sizing:content]"
      />
      <IconButton icon={Send} label="Send" size="chip" tone="primary" disabled={body.trim() === ""} onClick={send} />
    </div>
  );
}
