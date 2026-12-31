import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../http";
import { saveBlob } from "./download";
import { ImageViewer } from "./ImageViewer";
import { toast } from "./Toast";

const MAX_CACHED = 12;
const MAX_CACHED_BYTES = 48 * 1024 * 1024;

interface Entry {
  url: string;
  blob: Blob;
  bytes: number;
}

const cache = new Map<string, Entry>();
const inFlight = new Map<string, Promise<string | Gone | null>>();

const GONE = Symbol("gone");
type Gone = typeof GONE;

function evictIfNeeded(): void {
  let total = 0;
  for (const entry of cache.values()) total += entry.bytes;
  while (cache.size > MAX_CACHED || total > MAX_CACHED_BYTES) {
    const oldest = cache.keys().next();
    if (oldest.done === true) return;
    const entry = cache.get(oldest.value);
    if (entry !== undefined) {
      URL.revokeObjectURL(entry.url);
      total -= entry.bytes;
    }
    cache.delete(oldest.value);
  }
}

async function load(cacheKey: string, fetcher: () => Promise<Blob>): Promise<string | Gone | null> {
  const hit = cache.get(cacheKey);
  if (hit !== undefined) {
    cache.delete(cacheKey);
    cache.set(cacheKey, hit);
    return hit.url;
  }
  const running = inFlight.get(cacheKey);
  if (running !== undefined) return running;

  const promise = (async () => {
    try {
      const blob = await fetcher();
      const url = URL.createObjectURL(blob);
      cache.set(cacheKey, { url, blob, bytes: blob.size });
      evictIfNeeded();
      return url;
    } catch (error) {
      return ApiError.isApiError(error) && error.code === "upload_not_found" ? GONE : null;
    } finally {
      inFlight.delete(cacheKey);
    }
  })();
  inFlight.set(cacheKey, promise);
  return promise;
}

async function save(cacheKey: string, fetcher: () => Promise<Blob>, name: string): Promise<void> {
  try {
    await saveBlob(cache.get(cacheKey)?.blob ?? (await fetcher()), name);
  } catch (cause: unknown) {
    toast("error", errorText(cause));
  }
}

export function ImagePreview({
  cacheKey,
  fetcher,
  name,
  bytes,
  fallback = null,
  look = "inline",
  shortcuts,
}: {
  cacheKey: string;
  fetcher: () => Promise<Blob>;
  name: string;
  bytes: number;
  fallback?: ReactNode;
  look?: "inline" | "tile";
  shortcuts?: string | undefined;
}): ReactNode {
  const [url, setUrl] = useState<string | null>(() => cache.get(cacheKey)?.url ?? null);
  const [failed, setFailed] = useState(false);
  const [gone, setGone] = useState(false);
  const [opened, setOpened] = useState<"keys" | "pointer" | null>(null);
  const thumb = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let live = true;
    setFailed(false);
    setGone(false);
    void load(cacheKey, fetcher).then((next) => {
      if (!live) return;
      if (next === GONE) setGone(true);
      else if (next === null) setFailed(true);
      else setUrl(next);
    });
    return () => {
      live = false;
    };
  }, [cacheKey, fetcher]);

  if (gone) return <p className="text-2xs text-faint">{name} is no longer kept.</p>;
  if (failed) return fallback;
  if (url === null) {
    return <div aria-hidden={true} className={`animate-pulse bg-raised ${look === "tile" ? "size-24 rounded-lg" : "h-32 w-44 max-w-full rounded-md"}`} />;
  }
  return (
    <>
      <button
        ref={thumb}
        type="button"
        aria-label={`Open ${name}`}
        aria-haspopup="dialog"
        aria-keyshortcuts={shortcuts}
        title={name}
        onClick={(event) => setOpened(event.detail === 0 ? "keys" : "pointer")}
        className={`tap block hover:opacity-90 ${
          look === "tile" ? "size-24 overflow-hidden rounded-lg border border-edge bg-surface" : "w-fit max-w-full rounded-md"
        }`}
      >
        <img
          src={url}
          alt={name}
          loading="lazy"
          draggable={false}
          className={`block object-contain ${look === "tile" ? "size-full" : "max-h-64 w-auto max-w-full rounded-md border border-edge"}`}
        />
      </button>
      <ImageViewer
        open={opened !== null}
        keyed={opened === "keys"}
        onClose={() => setOpened(null)}
        url={url}
        name={name}
        bytes={bytes}
        onSave={() => save(cacheKey, fetcher, name)}
        origin={thumb}
      />
    </>
  );
}
