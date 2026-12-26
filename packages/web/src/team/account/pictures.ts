import { useEffect, useSyncExternalStore } from "react";
import { pictureBlob, pictureVersions } from "../../cp.js";
import { imageUrl } from "../agents/Avatar.js";

/** People's pictures as addresses an <img> can take; null is somebody with none. */
const held = new Map<string, string | null>();
const waiting = new Set<string>();
const listeners = new Set<() => void>();
const MOST = 100;

function changed(): void {
  for (const heard of listeners) heard();
}

/** After a change of your own, which should show without a reload. */
export function setPicture(userId: string, url: string | null): void {
  held.set(userId, url);
  changed();
}

async function fetchThem(ids: string[]): Promise<void> {
  const versions = await pictureVersions(ids);
  for (const id of ids) {
    const version = versions[id];
    const blob = version === undefined ? null : await pictureBlob(id, version);
    held.set(id, blob === null ? null : imageUrl(blob));
  }
  changed();
}

/** One request for all the faces drawn at once. */
function ask(userId: string): void {
  if (held.has(userId)) return;
  held.set(userId, null);
  waiting.add(userId);
  if (waiting.size > 1) return;
  setTimeout(() => {
    const ids = [...waiting];
    waiting.clear();
    for (let at = 0; at < ids.length; at += MOST) {
      const some = ids.slice(at, at + MOST);
      // Unanswered is asked again the next time the face is drawn.
      fetchThem(some).catch(() => some.forEach((id) => held.delete(id)));
    }
  }, 0);
}

const subscribe = (heard: () => void): (() => void) => {
  listeners.add(heard);
  return () => listeners.delete(heard);
};

export function usePicture(userId: string | undefined, demo: boolean): string | null {
  const url = useSyncExternalStore(subscribe, () => (userId === undefined ? null : (held.get(userId) ?? null)), () => null);
  useEffect(() => {
    if (userId !== undefined && !demo) ask(userId);
  }, [userId, demo]);
  return url;
}
