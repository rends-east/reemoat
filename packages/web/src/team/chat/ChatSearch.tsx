import { Search, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button, Icon, IconButton, SEARCH_FIELD, Spinner } from "../../ui/bits";
import { useApp } from "../context";
import { ago } from "../parts";
import { go, href } from "../route";
import { marked } from "../ties";
import { useChats } from "./box";
import { titleOf, type ChatHit } from "./model";
import { chatErrorText } from "./words";

export function SearchField({ value, onChange }: { value: string; onChange: (next: string) => void }): ReactNode {
  return (
    <div className="relative shrink-0 border-b border-edge p-2">
      <Icon as={Search} size={14} className="pointer-events-none absolute top-1/2 left-4.5 -translate-y-1/2 text-muted" />
      <input
        value={value}
        maxLength={200}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onChange("");
        }}
        aria-label="Search chats"
        placeholder="Search chats"
        className={SEARCH_FIELD}
      />
      {value !== "" && (
        <span className="absolute top-1/2 right-3 -translate-y-1/2">
          <IconButton icon={X} label="Clear the search" size="sm" onClick={() => onChange("")} />
        </span>
      )}
    </div>
  );
}

const PAUSE_MS = 250;

export function SearchHits({ query }: { query: string }): ReactNode {
  const { store, state } = useApp();
  const { chats, feeds } = useChats(store.chat);
  const w = state.workspace?.id ?? "";
  const [found, setFound] = useState<{ q: string; hits: ChatHit[]; more: boolean } | { error: string } | null>(null);
  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(() => {
      store.client.chat.search(w, query, 0).then(
        (page) => live && setFound({ q: query, ...page }),
        (cause) => live && setFound({ error: chatErrorText(cause) }),
      );
    }, PAUSE_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [store, w, query]);
  if (found === null) return <Spinner />;
  if ("error" in found) return <p role="alert" className="px-2.5 py-2 text-xs text-danger">{found.error}</p>;
  const more = async (): Promise<void> => {
    try {
      const page = await store.client.chat.search(w, found.q, found.hits.length);
      setFound({ q: found.q, hits: [...found.hits, ...page.hits], more: page.more });
    } catch (cause) {
      setFound({ error: chatErrorText(cause) });
    }
  };
  const drawn = (text: string): ReactNode => marked(text, found.q).map((part, index) => (part.hit ? <mark key={index} className="rounded-sm bg-raised font-semibold text-fg">{part.text}</mark> : part.text));
  const named = (hit: ChatHit): string => {
    const chat = chats?.find((one) => one.id === hit.chatId);
    return hit.title || (chat === undefined ? "New chat" : titleOf(chat, feeds.get(chat.id)));
  };
  return (
    <ul aria-label="Found in chats">
      {found.hits.map((hit) => (
        <li key={`${hit.chatId}:${hit.messageId ?? ""}`}>
          <button type="button" onClick={() => go(href.chat(hit.chatId, hit.messageId ?? undefined))} className="tap flex w-full flex-col rounded-lg px-2.5 py-2 text-left hover:bg-raised/50">
            <span className="flex w-full items-center gap-1.5">
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{drawn(named(hit))}</span>
              <span className="text-2xs text-faint">{ago(hit.at)}</span>
            </span>
            {hit.excerpt !== null && <span className="line-clamp-2 text-xs text-muted wrap-anywhere">{drawn(hit.excerpt)}</span>}
          </button>
        </li>
      ))}
      {found.hits.length === 0 && <li className="px-2.5 py-2 text-sm text-muted">Nothing found.</li>}
      {found.more && <li><Button size="sm" tone="ghost" onClick={() => void more()}>Show more</Button></li>}
    </ul>
  );
}
