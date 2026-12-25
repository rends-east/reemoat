import { ArrowDown, ArrowUp, ChevronRight, Copy, FilePen, FileSearch, FileText, Paperclip, Square, TerminalSquare } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, COLUMN, Icon, IconButton } from "../../ui/bits";
import { UserBubble } from "../../ui/Bubble";
import { copyText } from "../../ui/clipboard";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Markdown } from "../../ui/Markdown";
import { WorkingMark } from "../../ui/Mark";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { useNow } from "../hooks";
import { AgentAvatar, duration } from "../parts";
import type { Agent, Chat, ChatMessage, Step } from "../types";

const VERBS = { read: [FileText, "read"], edit: [FilePen, "edited"], run: [TerminalSquare, "ran"], search: [FileSearch, "searched"] } as const;

const SUGGESTIONS = ["What is waiting for my review?", "Summarise what changed this week", "Which task should come next?"];

export function Conversation({ chat, agent }: { chat: Chat; agent: Agent | undefined }): ReactNode {
  const { extras } = useApp();
  const scroller = useRef<HTMLDivElement | null>(null);
  const following = useRef(true);
  const [away, setAway] = useState(false);
  const key = `reemoat.team.chat.${chat.id}`;
  const [text, setText] = useState(() => window.sessionStorage.getItem(key) ?? "");
  const last = chat.messages[chat.messages.length - 1];
  const answering = last?.role === "agent" && last.working;

  const bottom = (): void => {
    const box = scroller.current;
    if (box !== null) box.scrollTop = box.scrollHeight;
  };
  useLayoutEffect(() => {
    if (following.current) bottom();
  });
  useEffect(() => {
    window.sessionStorage.setItem(key, text);
  }, [key, text]);

  const send = (words: string): void => {
    if (words.trim() === "" || answering) return;
    following.current = true;
    extras?.send(chat.id, words.trim());
    setText("");
  };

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
          {chat.messages.length === 0 && (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <AgentAvatar agent={agent} size={48} />
              <h2 className="text-lg font-semibold">Hi, this is {agent?.name ?? "your agent"}</h2>
              <p className="max-w-sm text-sm text-muted">{agent?.instructions || "Ask about the work, or hand over something small."}</p>
              <div className="flex flex-col items-center gap-2">
                {SUGGESTIONS.map((one) => (
                  <Button key={one} size="sm" onClick={() => send(one)}>{one}</Button>
                ))}
              </div>
            </div>
          )}
          {chat.messages.map((message) =>
            message.role === "you" ? <UserBubble key={message.id} text={message.text} /> : <Answer key={message.id} message={message} />,
          )}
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
        {agent?.online === false && <p className="mb-1.5 text-xs text-muted">{agent.name} is offline. You can write, it is delivered later.</p>}
        <div className="rounded-2xl border border-edge-strong bg-surface p-2 shadow-sm">
          <textarea
            {...VERBATIM_FIELD}
            rows={1}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) send(text);
            }}
            aria-label="Message"
            placeholder={`Message ${agent?.name ?? "the agent"}…`}
            className="block max-h-40 w-full resize-none bg-transparent px-2 py-1 text-sm outline-none [field-sizing:content]"
          />
          <div className="mt-1 flex items-center">
            <IconButton icon={Paperclip} label="Attach" size="chip" onClick={() => toast("error", "Attachments are not built yet")} />
            <span className="flex-1" />
            {answering && text === "" ? (
              <IconButton icon={Square} label="Stop" size="send" shape="round" tone="primary" onClick={() => extras?.stop(chat.id)} />
            ) : (
              <IconButton icon={ArrowUp} label="Send" size="send" shape="round" tone="primary" disabled={text.trim() === "" || answering} onClick={() => send(text)} />
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function Answer({ message }: { message: Extract<ChatMessage, { role: "agent" }> }): ReactNode {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const now = useNow(message.working);
  const shown = message.working || open;
  const hidden = message.working && !all ? Math.max(0, message.steps.length - 3) : 0;
  return (
    <div className="my-4">
      {message.working ? (
        <p role="status" className="mb-2 flex items-center gap-2 text-xs font-medium text-brand">
          <WorkingMark />
          Working · {duration(now - message.at)}
        </p>
      ) : (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="tap mb-2 flex min-h-8 items-center gap-1.5 text-xs text-muted hover:text-fg">
          <Icon as={ChevronRight} size={13} className={`text-faint transition-transform ${open ? "rotate-90" : ""}`} />
          Worked {duration(message.workedMs)} · {message.steps.length} {message.steps.length === 1 ? "step" : "steps"}
        </button>
      )}
      {shown && message.steps.length > 0 && (
        <div className="mb-3 border-l border-edge pl-3">
          {hidden > 0 && (
            <button type="button" onClick={() => setAll(true)} className="tap mb-1 text-xs text-muted underline underline-offset-2">
              Show {hidden} more
            </button>
          )}
          <ol className="flex flex-col gap-1">
            {message.steps.slice(hidden).map((step) => (
              <ToolStep key={step.id} step={step} />
            ))}
          </ol>
        </div>
      )}
      {message.text !== "" && (
        <>
          <div className="text-base wrap-anywhere">
            <Markdown text={message.text} finished />
          </div>
          <IconButton icon={Copy} label="Copy answer" size="chip" className="mt-1 -ml-2" onClick={() => void copyText(message.text).then((done) => toast(done ? "ok" : "error", done ? "Copied" : "Copying failed"))} />
        </>
      )}
    </div>
  );
}

function ToolStep({ step }: { step: Step }): ReactNode {
  const [open, setOpen] = useState(false);
  const [icon, verb] = VERBS[step.verb];
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="tap flex min-h-6 w-full min-w-0 items-center gap-2 text-left text-xs text-muted hover:text-fg">
        <Icon as={icon} size={13} className="text-faint" />
        <span className="truncate">{step.title}</span>
        <span className="sr-only">{verb}</span>
      </button>
      {open && <p className="pl-5 text-2xs text-faint">{step.detail}</p>}
    </li>
  );
}
