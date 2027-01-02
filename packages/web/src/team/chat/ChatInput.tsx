import { closedWords } from "../reasons";
import { Button, ActionMenu, Carried, Chip, ComposerBox, FilesInput, IconButton, SendWord, Stack, Text, type MenuItem } from "@reemoat/ui";
import { ArrowUp, ChevronDown, FolderKanban, Image, Plus, Square, X } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState, type DragEvent, type ReactNode, type Ref } from "react";
import { ApiError } from "../../http";
import { keeperOf, mayOf, startBar } from "../agents/model";
import { moveToAnotherMachine } from "../agents/overview/acts";
import { useApp } from "../context";
import { TextEditor, type EditorHandle } from "../editor/TextEditor";
import { newKey, sends } from "../sends";
import { MAX_COMMENT_FILES, sendable } from "../files";
import { FileList, UploadChips, useFileTarget, useUploads } from "../fileUi";
import { usePrefs } from "../prefs";
import { useIsAsking } from "../questions/asking";
import { composed } from "../talk";
import type { Agent, Run } from "../types";
import { useChats } from "./box";
import { EMPTY_INPUT, keyedSend, plain, readInput, returned, type Chat, type Input, type Quote } from "./model";
import { chatErrorText, NEXT_NOTE } from "./words";

export interface ChatInputHandle {
  say(text: string): void;
  quote(quote: Quote): void;
  keep(text: string): void;
}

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
  onSending,
  onProject,
  builder = false,
  textOnly = false,
  ref,
}: {
  chat: Chat;
  agent: Agent | undefined;
  running: Run | null;
  onSent: () => void;
  onSending?: ((sending: boolean) => void) | undefined;
  onProject: (projectId: string | null) => void;
  builder?: boolean;
  textOnly?: boolean;
  ref: Ref<ChatInputHandle>;
}): ReactNode {
  const asking = useIsAsking();
  const { store, state } = useApp();
  const { drafts, feeds } = useChats(store.chat);
  const w = state.workspace?.id ?? "";
  const slot = `reemoat.team.chat.${chat.id}`;
  const [input, setInput] = useState<Input>(() => {
    try {
      const held = readInput(window.localStorage.getItem(slot));
      return { ...held, text: composed({ text: held.text, picked: held.picked ?? [] }), picked: [] };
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
  const editor = useRef<EditorHandle | null>(null);
  const arrow = useRef<HTMLButtonElement | null>(null);
  const chooser = useRef<HTMLInputElement | null>(null);
  const uploads = useUploads(slot);
  const files = sendable(uploads);
  const latest = useRef(input);
  latest.current = input;
  const archived = chat.status === "archived";
  const barred = agent !== undefined && (agent.archived === true || startBar(agent) !== null);

  const write = (next: Input): void => {
    setInput(next);
    try {
      if (next.text === "" && next.files.length === 0) window.localStorage.removeItem(slot);
      else window.localStorage.setItem(slot, JSON.stringify(next));
    } catch {}
  };
  const take = (chosen: File[]): void => store.uploads.add(slot, w, chosen, { limit: MAX_COMMENT_FILES, taken: input.files.length });
  const target = useFileTarget(archived || builder || textOnly ? null : take);

  const back = busy ? null : returned(drafts, chat.id, input, uploads.length);
  useEffect(() => {
    if (back !== null) {
      const said = back.quoteId === undefined ? undefined : feeds.get(chat.id)?.messages.find((one) => one.id === back.quoteId);
      const quote = back.quoteId === undefined ? {} : { quote: { id: back.quoteId, ...(said !== undefined && { excerpt: plain(said.text).slice(0, 200) }) } };
      write({ ...EMPTY_INPUT, text: back.text, files: back.files, took: back.id, ...quote });
    }
  }, [back?.id]);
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
    onSending?.(true);
    try {
      const sent = { text: next.text.trim(), key: next.key, ...(fileIds.length > 0 && { fileIds }), ...(next.quote !== undefined && { quoteId: next.quote.id }), ...(now && { now }) };
      const answer = await store.chat.send(chat.id, sent);
      setNote(answer?.passed === false);
      store.uploads.sent(slot, fileIds);
      write(EMPTY_INPUT);
      onSent();
    } catch (cause) {
      onSending?.(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(chatErrorText(cause));
    } finally {
      setBusy(false);
    }
  };
  useImperativeHandle(ref, () => ({ say: (text) => void send({ ...input, text }), quote: (quote) => (write({ ...input, quote }), editor.current?.focus("end")), keep: (text) => input.text.trim() === "" && write({ ...input, text }) }));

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
    agent?.online === false && !barred ? `${agent.name} is offline. You can write, it is delivered later.` : null,
    barred ? (agent?.archived === true ? "This agent is archived, so the chat is read only." : agent?.whyNot === "machine_removed" ? "This agent’s machine was removed, so the chat is read only." : agent?.whyNot === "machine_closed" ? `${closedWords(keeperOf(agent, state))}. The chat is read only.` : "You may no longer start this agent, so the chat is read only.") : null,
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
      {agent?.whyNot === "machine_closed" && agent.archived !== true && mayOf(agent).secrets && (
        <div>
          <Button size="sm" kind="quiet" flush="start" onClick={() => moveToAnotherMachine(agent.id)}>Change machine</Button>
        </div>
      )}
      {error !== null && <div role="alert"><Text role="small" tone="danger">{error}</Text></div>}
      <ComposerBox
        off={archived || barred}
        over={target.over}
        handlers={builder || textOnly ? NO_DROP : target.handlers}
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
            {!builder && !textOnly && <IconButton ref={plus} icon={Plus} label="Add" size="compact" haspopup="menu" expanded={adding} disabled={archived || barred} onClick={() => setAdding(!adding)} />}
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
            {running === null && <IconButton icon={ArrowUp} label="Send" shortcut="send" size="compact" kind={quiet ? "secondary" : "primary"} disabled={held} onClick={() => void send(input)} />}
          </>
        }
      >
        <div className="text-read">
          <TextEditor
            box
            handle={editor}
            value={input.text}
            readOnly={archived || barred}
            held={busy}
            onChange={(text) => write({ ...latest.current, text })}
            onKeys={(event) => {
              if (!sends(event)) return false;
              void send(latest.current, running !== null && event.shiftKey !== intoRun);
              return true;
            }}
            label="Message"
            placeholder={`Message ${agent?.name ?? "the agent"}…`}
          />
        </div>
        <FilesInput ref={chooser} onPick={take} />
      </ComposerBox>
      {adding && <ActionMenu anchor={plus} label="Add" items={additions()} onClose={() => setAdding(false)} />}
      {other && <ActionMenu anchor={arrow} label="Other ways to send" items={otherWay} onClose={() => setOther(false)} />}
    </Stack>
  );
}
