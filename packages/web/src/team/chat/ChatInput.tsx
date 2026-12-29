import { ActionMenu, Carried, Chip, ComposerBox, FilesInput, IconButton, SendWord, Stack, Text, type MenuItem } from "@reemoat/ui";
import { ArrowUp, ChevronDown, FolderKanban, Image, Plus, Square, X } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState, type DragEvent, type ReactNode, type Ref } from "react";
import { ApiError } from "../../http";
import { mayStart } from "../agents/model";
import { useApp } from "../context";
import { SuggestArea } from "../docs/SuggestArea";
import { MAX_COMMENT_FILES, sendable } from "../files";
import { FileList, UploadChips, useFileTarget, useUploads } from "../fileUi";
import { usePrefs } from "../prefs";
import { useIsAsking } from "../questions/asking";
import { composed, decomposed, insertMention, mentionAt, offered, type Mention } from "../talk";
import type { Agent, Run } from "../types";
import { useChats } from "./box";
import { EMPTY_INPUT, keyedSend, plain, readInput, returned, type Chat, type Input, type Quote } from "./model";
import { chatErrorText, NEXT_NOTE } from "./words";

export interface ChatInputHandle {
  say(text: string): void;
  /** Into the box, to be read over before it goes. */
  quote(quote: Quote): void;
}

const newKey = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

// A file let go where none is taken would otherwise open in place of the page.
const NO_DROP = {
  onDragOver: (event: DragEvent): void => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "none";
  },
  onDrop: (event: DragEvent): void => event.preventDefault(),
};

export function ChatInput({
  chat,
  agent,
  running,
  onSent,
  onProject,
  builder = false,
  ref,
}: {
  chat: Chat;
  agent: Agent | undefined;
  running: Run | null;
  onSent: () => void;
  onProject: (projectId: string | null) => void;
  /** The agent builder's: Send steps down under the form's button, and no files, which its helper cannot open. */
  builder?: boolean;
  ref: Ref<ChatInputHandle>;
}): ReactNode {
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
  const [adding, setAdding] = useState(false);
  const [other, setOther] = useState(false);
  const plus = useRef<HTMLButtonElement | null>(null);
  const arrow = useRef<HTMLButtonElement | null>(null);
  const chooser = useRef<HTMLInputElement | null>(null);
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
  const take = (chosen: File[]): void => store.uploads.add(slot, w, chosen, { limit: MAX_COMMENT_FILES, taken: input.files.length });
  const target = useFileTarget(archived || builder ? null : take);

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

  const intoRun = usePrefs().reply === "now";
  const empty = input.text.trim() === "" && input.files.length + files.ids.length === 0;
  const held = archived || barred || empty || busy || files.waiting || files.failed;
  const quiet = asking || builder;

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

  const project = state.projects.find((one) => one.id === chat.projectId);
  const fixed = chat.lead != null || chat.channel != null;
  const named = (one: { icon: string | null; name: string }): string => (one.icon === null ? one.name : `${one.icon} ${one.name}`);
  const additions = (): MenuItem[] => [
    { kind: "act", label: "Images or files", icon: Image, onPick: () => chooser.current?.click() },
    ...(fixed || state.projects.length === 0
      ? []
      : [{
          kind: "sub" as const,
          label: "Project",
          icon: FolderKanban,
          search: state.projects.length > 8,
          items: state.projects.map((one): MenuItem => ({ kind: "pick", label: named(one), checked: one.id === chat.projectId, onPick: () => one.id !== chat.projectId && onProject(one.id) })),
        }]),
  ];
  const otherWay: MenuItem[] = [{ kind: "act", label: intoRun ? "Queue" : "Send now", disabled: held, onPick: () => void send(input, !intoRun) }];

  const notes = [
    agent?.online === false ? `${agent.name} is offline. You can write, it is delivered later.` : null,
    barred ? (agent?.archived === true ? "This agent is archived, so the chat is read only." : "You may no longer start this agent, so the chat is read only.") : null,
    drafts.some((one) => one.chatId === chat.id) && !busy && back === null ? "A returned message is waiting. It comes here once the input is empty." : null,
    note && running !== null ? NEXT_NOTE : null,
  ].filter((one) => one !== null);
  const chip = !builder && project !== undefined;
  const top = chip || input.files.length > 0 || uploads.length > 0 || input.quote !== undefined;
  const unquote = (): void => {
    const { quote: _gone, ...rest } = input;
    write(rest);
    setError(null);
  };

  return (
    <Stack gap="2xs">
      {notes.map((one) => (
        <Text key={one} role="small" tone="muted" as="p">{one}</Text>
      ))}
      {error !== null && <div role="alert"><Text role="small" tone="danger">{error}</Text></div>}
      <ComposerBox
        over={target.over}
        handlers={builder ? NO_DROP : target.handlers}
        top={
          top ? (
            <Carried>
              {(chip || input.quote !== undefined) && (
                <span className="flex min-w-0 flex-wrap items-center gap-1">
                  {chip && <Chip acts={fixed || archived ? undefined : <IconButton icon={X} label="Take the project off" size="xs" onClick={() => onProject(null)} />}>{named(project)}</Chip>}
                  {input.quote !== undefined && <Chip acts={<IconButton icon={X} label="Remove the quote" size="xs" onClick={unquote} />}>{`“${input.quote.excerpt || "A quoted message"}”`}</Chip>}
                </span>
              )}
              {input.files.length > 0 && <FileList files={input.files} onTakeOut={(file) => write({ ...input, files: input.files.filter((one) => one.id !== file.id) })} />}
              {uploads.length > 0 && <UploadChips slot={slot} items={uploads} />}
            </Carried>
          ) : undefined
        }
        foot={
          <>
            {!builder && <IconButton ref={plus} icon={Plus} label="Add" size="compact" haspopup="menu" expanded={adding} disabled={archived || barred} onClick={() => setAdding(!adding)} />}
            <span className="flex-1" />
            {running !== null && !empty && (
              <>
                <IconButton ref={arrow} icon={ChevronDown} label="Other ways to send" size="compact" haspopup="menu" expanded={other} onClick={() => setOther(!other)} />
                <SendWord word={intoRun ? "Send now" : "Queue"} label={intoRun ? "Send now, into the running turn" : "Queue after this run"} quiet={quiet} disabled={held} onPress={() => void send(input, intoRun)} />
              </>
            )}
            {running !== null && empty && (
              <IconButton icon={Square} label="Stop" size="compact" kind={quiet ? "secondary" : "primary"} disabled={running.cancelling} onClick={() => void store.chat.change(chat.id, (workspace, api) => api.stop(workspace, chat.id))} />
            )}
            {running === null && <IconButton icon={ArrowUp} label="Send" size="compact" kind={quiet ? "secondary" : "primary"} disabled={held} onClick={() => void send(input)} />}
          </>
        }
      >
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
        />
        <FilesInput ref={chooser} onPick={take} />
      </ComposerBox>
      {adding && <ActionMenu anchor={plus} label="Add" items={additions()} onClose={() => setAdding(false)} />}
      {other && <ActionMenu anchor={arrow} label="Other ways to send" items={otherWay} onClose={() => setOther(false)} />}
    </Stack>
  );
}
