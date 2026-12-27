import { useIsAsking } from "../questions/asking";
import { ArrowUp, Clock, Square, X, Zap } from "lucide-react";
import { useEffect, useImperativeHandle, useState, type ReactNode, type Ref } from "react";
import { ApiError } from "../../http";
import { IconButton } from "../../ui/bits";
import { useApp } from "../context";
import { MAX_COMMENT_FILES, sendable } from "../files";
import { AttachButton, FileList, UploadChips, useFileTarget, useUploads } from "../fileUi";
import { mayStart } from "../agents/model";
import { usePrefs } from "../prefs";
import { SuggestArea } from "../docs/SuggestArea";
import { composed, decomposed, insertMention, mentionAt, offered, type Mention } from "../talk";
import type { Agent, Run } from "../types";
import { useChats } from "./box";
import { EMPTY_INPUT, keyedSend, readInput, returned, type Chat, type Input, type Quote, plain } from "./model";
import { QuickMenu } from "./QuickMenu";
import { chatErrorText, NEXT_NOTE } from "./words";

export interface ChatInputHandle {
  say(text: string): void;
  quote(quote: Quote): void;
}

const newKey = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export function ChatInput({ chat, agent, running, onSent, ref }: { chat: Chat; agent: Agent | undefined; running: Run | null; onSent: () => void; ref: Ref<ChatInputHandle> }): ReactNode {
  const asking = useIsAsking();
  const { store, state } = useApp();
  const { drafts, feeds } = useChats(store.chat);
  const w = state.workspace?.id ?? "";
  const slot = `reemoat.team.chat.${chat.id}`;
  const [input, setInput] = useState<Input>(() => {
    try {
      return readInput(window.localStorage.getItem(slot));
    } catch {
      return EMPTY_INPUT;
    }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState(false);
  const uploads = useUploads(slot);
  const files = sendable(uploads);
  const archived = chat.status === "archived";
  const barred = agent !== undefined && (agent.archived === true || !mayStart(agent));

  const write = (next: Input): void => {
    setInput(next);
    try {
      if (next.text === "" && next.files.length === 0) window.localStorage.removeItem(slot);
      else window.localStorage.setItem(slot, JSON.stringify(next));
    } catch {
      // What is written lasts as long as the page does.
    }
  };
  const target = useFileTarget(archived ? null : (chosen) => store.uploads.add(slot, w, chosen, { limit: MAX_COMMENT_FILES, taken: input.files.length }));

  const back = busy ? null : returned(drafts, chat.id, input, uploads.length);
  useEffect(() => {
    if (back !== null) {
      const { text, picked } = decomposed(back.text);
      const said = back.quoteId === undefined ? undefined : feeds.get(chat.id)?.messages.find((one) => one.id === back.quoteId);
      const quote = back.quoteId === undefined ? {} : { quote: { id: back.quoteId, ...(said !== undefined && { excerpt: plain(said.text).slice(0, 200) }) } };
      write({ ...EMPTY_INPUT, text, picked, files: back.files, took: back.id, ...quote });
    }
  }, [back?.id]);
  // Only once the text is in the input is the draft removed from the server.
  useEffect(() => {
    if (input.took !== null) void store.chat.dropDraft(input.took);
  }, [store, input.took]);

  const attached = input.files.length + files.ids.length;
  const reply = usePrefs().reply;
  const intoRun = reply === "now";
  const empty = input.text.trim() === "" && attached === 0;
  const held = archived || barred || empty || busy || files.waiting || files.failed;

  const send = async (from: Input, now = false): Promise<void> => {
    const fileIds = [...from.files.map((one) => one.id), ...files.ids];
    if (archived || barred || busy || files.waiting || files.failed || (from.text.trim() === "" && fileIds.length === 0)) return;
    const next = keyedSend(from, fileIds, newKey);
    write(next);
    setBusy(true);
    setError(null);
    setNote(false);
    try {
      const sent = { text: composed({ text: next.text, picked: next.picked ?? [] }).trim(), key: next.key, ...(fileIds.length > 0 && { fileIds }), ...(next.quote !== undefined && { quoteId: next.quote.id }), ...(now && { now }) };
      const answer = await store.chat.send(chat.id, sent);
      setNote(answer?.passed === false);
      store.uploads.sent(slot, fileIds);
      write(EMPTY_INPUT);
      onSent();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(chatErrorText(cause));
    } finally {
      setBusy(false);
    }
  };
  const skills = (state.skills ?? []).map((one): Mention => ({ type: "skill", id: one.id, name: one.name }));
  useImperativeHandle(ref, () => ({ say: (text) => void send({ ...input, text }), quote: (quote) => write({ ...input, quote }) }));

  return (
    <div {...target.handlers}>
      {agent?.online === false && <p className="mb-1.5 text-xs text-muted">{agent.name} is offline. You can write, it is delivered later.</p>}
      {chat.machineOwner != null && chat.machineOwner !== state.me?.id && (
        <p className="mb-1.5 text-xs text-muted">
          This agent runs on a machine of {state.members.find((one) => one.userId === chat.machineOwner)?.name || "somebody else"}. The owner of that machine can read this conversation.
        </p>
      )}
      {archived && <p className="mb-1.5 text-xs text-muted">This chat is archived. Restore it to write.</p>}
      {barred && <p className="mb-1.5 text-xs text-muted">{agent?.archived === true ? "This agent is archived, so the chat is read only." : "You may no longer start this agent, so the chat is read only."}</p>}
      {drafts.some((one) => one.chatId === chat.id) && !busy && back === null && <p className="mb-1.5 text-xs text-muted">A returned message is waiting. It comes here once the input is empty.</p>}
      {error !== null && <p role="alert" className="mb-1.5 text-xs text-danger">{error}</p>}
      {note && running !== null && <p role="status" className="mb-1.5 text-xs text-muted">{NEXT_NOTE}</p>}
      <div className={`${target.over ? "bg-raised" : "bg-surface"} rounded-sheet p-2 [&:has(textarea:focus-visible)]:outline-2 [&:has(textarea:focus-visible)]:outline-offset-2 [&:has(textarea:focus-visible)]:outline-focus`}>
        {(input.files.length > 0 || uploads.length > 0) && (
          <div className="mb-1.5 flex max-h-[30dvh] flex-col gap-1.5 overflow-y-auto">
            <FileList files={input.files} onTakeOut={(file) => write({ ...input, files: input.files.filter((one) => one.id !== file.id) })} />
            <UploadChips slot={slot} items={uploads} />
          </div>
        )}
        {input.quote !== undefined && (
          <div className="mb-1 flex items-center gap-1 pl-2">
            <p className="min-w-0 flex-1 truncate border-l-2 border-edge-strong pl-2 text-xs text-muted">{input.quote.excerpt || "A quoted message"}</p>
            <IconButton
              icon={X}
              label="Remove the quote"
              size="sm"
              onClick={() => {
                const { quote: _gone, ...rest } = input;
                write(rest);
                setError(null);
              }}
            />
          </div>
        )}
        <SuggestArea
          value={input.text}
          disabled={archived}
          readOnly={busy}
          trigger={(text, caret) => {
            const found = busy ? null : mentionAt(text, caret);
            return found === null ? null : { ...found, sign: "@" };
          }}
          options={(at) => offered(skills, at.query).map((one) => ({ key: one.id, name: one.name, hint: "Skill", mention: one }))}
          onText={(text) => write({ ...input, text })}
          onPick={(option, at) => {
            const next = insertMention({ text: input.text, picked: input.picked ?? [], key: null, keyFor: null }, at, option.mention);
            write({ ...input, text: next.draft.text, picked: next.draft.picked });
            return next.caret;
          }}
          onKeys={(event) => {
            // Shift takes the other way of the two.
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void send(input, running !== null && event.shiftKey !== intoRun);
          }}
          aria-label="Message"
          placeholder={`Message ${agent?.name ?? "the agent"}…`}
          className="no-focus-ring block max-h-40 w-full resize-none bg-transparent px-2 py-1 text-sm outline-none [field-sizing:content]"
        />
        <div className="mt-1 flex items-center">
          <AttachButton disabled={archived} onPick={(chosen) => store.uploads.add(slot, w, chosen, { limit: MAX_COMMENT_FILES, taken: input.files.length })} />
          {!archived && !barred && (
            <QuickMenu disabled={busy} onRun={(action) => void store.chat.change(chat.id, (workspace, api) => api.quickInChat(workspace, chat.id, action.id)).then(onSent)} />
          )}
          <span className="flex-1" />
          {running !== null && !empty && !intoRun && <IconButton icon={Zap} label="Send now" title="Send now, into the running turn" size="send" shape="round" disabled={held} onClick={() => void send(input, true)} />}
          {running !== null && !empty && intoRun && <IconButton icon={Clock} label="Send after this run" size="send" shape="round" disabled={held} onClick={() => void send(input)} />}
          {running !== null && empty ? (
            <IconButton icon={Square} label="Stop" size="send" shape="round" tone={asking ? "plain" : "primary"} disabled={running.cancelling} onClick={() => void store.chat.change(chat.id, (workspace, api) => api.stop(workspace, chat.id))} />
          ) : (
            <IconButton icon={ArrowUp} label="Send" size="send" shape="round" tone={asking ? "plain" : "primary"} disabled={held} onClick={() => void send(input, running !== null && intoRun)} />
          )}
        </div>
      </div>
    </div>
  );
}
