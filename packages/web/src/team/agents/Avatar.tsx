import { useContext, useEffect, useState, type ReactNode } from "react";
import { AgentGlyph } from "../../ui/AgentIcons";
import { isBuiltinAgentId } from "../../wire";
import { TeamContext } from "../context";
import type { Agent } from "../types";
import { AvatarUrls } from "./avatars";

/** For pictures drawn by an <img> alone, never an anchor. */
export const imageUrl = (blob: Blob): string => URL.createObjectURL(blob);

const urls = AvatarUrls.create({ create: imageUrl, revoke: (url) => URL.revokeObjectURL(url) });

/** The picture behind `key` (which carries its tag) while it is drawn; null while it is read or where there is none. */
export function useStoredImage(key: string | null, load: () => Promise<Blob>): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (key === null) return;
    let live = true;
    const taken = urls.take(key, load);
    void taken.url.then((next) => live && setUrl(next));
    return () => {
      live = false;
      taken.release();
    };
  }, [key]);
  return key === null ? null : url;
}

function useImage(agent: Agent | undefined): string | null {
  // Not `useApp`, which would redraw every avatar at every change of the store.
  const store = useContext(TeamContext)?.store;
  const etag = agent?.avatar != null && "image" in agent.avatar ? agent.avatar.image : null;
  const w = store?.get().workspace?.id;
  const id = agent?.id;
  return useStoredImage(store === undefined || w === undefined || id === undefined || etag === null ? null : `${w}/${id}/${etag}`, () => store!.client.agent.avatar(w!, id!));
}

export function AgentAvatar({ agent, size = 24, dim = false }: { agent: Agent | undefined; size?: number; dim?: boolean }): ReactNode {
  const image = useImage(agent);
  const emoji = agent?.avatar != null && "emoji" in agent.avatar ? agent.avatar.emoji : null;
  const name = agent?.name ?? "Unknown agent";
  return (
    <span
      title={name}
      style={{ width: size, height: size }}
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-agent text-2xs font-semibold text-fg ${dim ? "opacity-50" : ""}`}
    >
      {image !== null ? (
        <img src={image} alt="" className="h-full w-full object-cover" />
      ) : emoji !== null ? (
        <span aria-hidden="true" style={{ fontSize: Math.round(size * 0.58), lineHeight: 1 }}>{emoji}</span>
      ) : agent !== undefined && isBuiltinAgentId(agent.harness) ? (
        <AgentGlyph agent={agent.harness} size={Math.round(size * 0.62)} />
      ) : (
        (agent?.name[0]?.toUpperCase() ?? "?")
      )}
      <span className="sr-only">{name}</span>
    </span>
  );
}
