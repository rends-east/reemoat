import { ArrowUp, Square } from "lucide-react";
import { useEffect, useImperativeHandle, useState, type ReactNode, type Ref } from "react";
import { ApiError, errorText } from "../../http";
import { IconButton } from "../../ui/bits";
import { useApp } from "../context";
import { MAX_COMMENT_FILES, sendable } from "../files";
import { AttachButton, FileList, UploadChips, useFileTarget, useUploads } from "../fileUi";
import { mayStart } from "../agents/model";
import { SuggestArea } from "../docs/SuggestArea";
import { composed, decomposed, insertMention, mentionAt, offered, type Mention } from "../talk";
import type { Agent, Run } from "../types";
import { useChats } from "./box";
import { EMPTY_INPUT, keyedSend, readInput, returned, type Chat, type Input } from "./model";

export interface ChatInputHandle {
  say(text: string): void;
}

const newKey = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export function ChatInput({ chat, agent, running, onSent, ref }: { chat: Chat; agent: Agent | undefined; running: Run | null; onSent: () => void; ref: Ref<ChatInputHandle> }): ReactNode {
  const { store, state } = useApp();
  const { drafts } = useChats(store.chat);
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
      write({ ...EMPTY_INPUT, text, picked, files: back.files, took: back.id });
    }
  }, [back?.id]);
  // Only once the text is in the input is the draft removed from the server.
  useEffect(() => {
    if (input.took !== null) void store.chat.dropDraft(input.took);
  }, [store, input.took]);

  const attached = input.files.length + files.ids.length;
  const empty = input.text.trim() === "" && attached === 0;
  const held = archived || barred || empty || busy || files.waiting || files.failed;

  const send = async (from: Input): Promise<void> => {
    const fileIds = [...from.files.map((one) => one.id), ...files.ids];
    if (archived || barred || busy || files.waiting || files.failed || (from.text.trim() === "" && fileIds.length === 0)) return;
    const next = keyedSend(from, fileIds, newKey);
    write(next);
    setBusy(true);
    setError(null);
    try {
      await store.chat.send(chat.id, { text: composed({ text: next.text, picked: next.picked ?? [] }).trim(), key: next.key, ...(fileIds.length > 0 && { fileIds }) });
      store.uploads.sent(slot, fileIds);
      write(EMPTY_INPUT);
      onSent();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };
  const skills = (state.skills ?? []).map((one): Mention => ({ type: "skill", id: one.id, name: one.name }));
  useImperativeHandle(ref, () => ({ say: (text) => void send({ ...input, text }) }));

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
      <div className={`${target.over ? "bg-raised" : "bg-surface"} rounded-2xl border border-edge-strong p-2 shadow-sm`}>
        {(input.files.length > 0 || uploads.length > 0) && (
          <div className="mb-1.5 flex max-h-[30dvh] flex-col gap-1.5 overflow-y-auto">
            <FileList files={input.files} onTakeOut={(file) => write({ ...input, files: input.files.filter((one) => one.id !== file.id) })} />
            <UploadChips slot={slot} items={uploads} />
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
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void send(input);
          }}
          aria-label="Message"
          placeholder={`Message ${agent?.name ?? "the agent"}…`}
          className="block max-h-40 w-full resize-none bg-transparent px-2 py-1 text-sm outline-none [field-sizing:content]"
        />
        <div className="mt-1 flex items-center">
          <AttachButton disabled={archived} onPick={(chosen) => store.uploads.add(slot, w, chosen, { limit: MAX_COMMENT_FILES, taken: input.files.length })} />
          <span className="flex-1" />
          {running !== null && empty ? (
            <IconButton icon={Square} label="Stop" size="send" shape="round" tone="primary" disabled={running.cancelling} onClick={() => void store.chat.change(chat.id, (workspace, api) => api.stop(workspace, chat.id))} />
          ) : (
            <IconButton icon={ArrowUp} label="Send" size="send" shape="round" tone="primary" disabled={held} onClick={() => void send(input)} />
          )}
        </div>
      </div>
    </div>
  );
}
