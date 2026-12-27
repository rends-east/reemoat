import { useEffect, useState, type ReactNode } from "react";
import { PanelDetail, PanelNote, PanelRow, PanelSearch, PanelSection } from "@reemoat/ui";
import { Button, Spinner } from "../../ui/bits";
import { useApp } from "../context";
import { ago } from "../parts";
import { go, href } from "../route";
import { marked } from "../ties";
import { useChats } from "./box";
import { titleOf, type ChatHit } from "./model";
import { chatErrorText } from "./words";

export function SearchField({ value, onChange }: { value: string; onChange: (next: string) => void }): ReactNode {
  return <PanelSearch value={value} label="Search chats" placeholder="Search chats" clearLabel="Clear the search" onChange={onChange} onKeyDown={(event) => event.key === "Escape" && onChange("")} />;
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
  if ("error" in found) return <PanelNote role="alert">{found.error}</PanelNote>;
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
    <PanelSection label="Found in chats">
      {found.hits.map((hit) => (
        <PanelRow
          key={`${hit.chatId}:${hit.messageId ?? ""}`}
          onPress={() => go(href.chat(hit.chatId, hit.messageId ?? undefined))}
          label={drawn(named(hit))}
          note={ago(hit.at)}
          detail={hit.excerpt !== null ? <PanelDetail>{drawn(hit.excerpt)}</PanelDetail> : undefined}
        />
      ))}
      {found.hits.length === 0 && <PanelNote>Nothing found.</PanelNote>}
      {found.more && <Button size="sm" tone="ghost" onClick={() => void more()}>Show more</Button>}
    </PanelSection>
  );
}
