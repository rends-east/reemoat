import { Chip as KitChip, Pill, Bin, Button } from "@reemoat/ui";
import { Download, FileIcon, Paperclip, Play, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ClipboardEvent, type DragEvent, type ReactNode, type RefObject } from "react";
import { pasteIsText } from "../attach";
import { formatBytes } from "../paths";
import { Icon, IconButton, Spinner, TwoStep } from "../ui/bits";
import { saveBlob } from "../ui/download";
import { registerPicture, type DrawnPicture } from "../ui/drawn";
import { TEXT_MOST, viewKind } from "../ui/fileKind";
import { ImageViewer } from "../ui/ImageViewer";
import { PdfBody } from "../ui/PdfBody";
import { readText, TextView } from "../ui/TextView";
import { toast } from "../ui/Toast";
import { useApp } from "./context";
import { fileRefusal, isPicture, mayDelete, type Upload } from "./files";
import type { TeamFile } from "./types";

export function useUploads(slot: string): readonly Upload[] {
  const { store, state } = useApp();
  const w = state.workspace?.id;
  useEffect(() => {
    if (w !== undefined) store.uploads.restore(slot, w);
  }, [store, slot, w]);
  return useSyncExternalStore(store.uploads.subscribe, () => store.uploads.list(slot));
}

const ownTaker = (target: EventTarget | null): boolean => (target as Element | null)?.closest?.("[data-takes-files]") != null;

export function useFileTarget(take: ((files: File[]) => void) | null): {
  over: boolean;
  handlers: { onDragOver?: (event: DragEvent) => void; onDragLeave?: (event: DragEvent) => void; onDrop?: (event: DragEvent) => void; onPaste?: (event: ClipboardEvent) => void };
} {
  const [over, setOver] = useState(false);
  if (take === null) return { over: false, handlers: {} };
  return {
    over,
    handlers: {
      onDragOver: (event) => {
        if (!event.dataTransfer.types.includes("Files") || ownTaker(event.target)) return;
        event.preventDefault();
        setOver(true);
      },
      onDragLeave: (event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (event) => {
        setOver(false);
        if (ownTaker(event.target)) return;
        const files = [...event.dataTransfer.files];
        if (files.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        take(files);
      },
      onPaste: (event) => {
        if (ownTaker(event.target)) return;
        const data = event.clipboardData;
        const files = [...data.files];
        if (files.length === 0 || pasteIsText(files, data.getData("text/plain"), data.getData("text/html"))) return;
        event.preventDefault();
        take(files);
      },
    },
  };
}

export function AttachButton({ onPick, disabled = false, chip = false }: { onPick: (files: File[]) => void; disabled?: boolean; chip?: boolean }): ReactNode {
  const input = useRef<HTMLInputElement | null>(null);
  return (
    <>
      {chip ? (
        <Pill fill icon={Paperclip} disabled={disabled} onClick={() => input.current?.click()}>Attach files</Pill>
      ) : (
        <IconButton icon={Paperclip} label="Attach files" title="Attach files" size="chip" disabled={disabled} onClick={() => input.current?.click()} />
      )}
      <input
        ref={input}
        type="file"
        multiple
        className="hidden"
        onChange={(event) => {
          onPick([...(event.currentTarget.files ?? [])]);
          event.currentTarget.value = "";
        }}
      />
    </>
  );
}

type Open = (file: TeamFile, event: { detail?: number; currentTarget?: Element }) => boolean;

const CHIP = "flex max-w-full min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-2xs";

export function UploadChips({ slot, items }: { slot: string; items: readonly Upload[] }): ReactNode {
  const { store } = useApp();
  const viewer = useViewer(items.flatMap((item) => (item.stored === null ? [] : [item.stored])));
  if (items.length === 0) return null;
  return (
    <>
    {viewer.drawn}
    <ul className="flex flex-wrap gap-2" aria-label="Files to attach">
      {items.map((item) => (
        <li key={item.localId} className={`${CHIP} relative overflow-hidden ${item.state === "failed" ? "border-danger/50 bg-danger/5" : "border-transparent bg-raised"}`}>
          <Icon as={Paperclip} size={11} className="shrink-0 text-faint" />
          <span className="min-w-0 truncate font-mono">{item.stored === null || viewKind(item.stored) === null ? <bdi>{item.name}</bdi> : <Name file={item} onPress={(event) => void viewer.open(item.stored!, event)} />}</span>
          <span className="shrink-0 text-faint">{formatBytes(item.size)}</span>
          {item.state === "uploading" && <span className="shrink-0 text-muted tabular-nums">{Math.round(item.progress * 100)}%</span>}
          {item.state === "failed" && (
            <span role="alert" className="min-w-0 truncate text-danger" title={item.error ?? undefined}>
              {item.error ?? "Upload failed"}
            </span>
          )}
          {item.state === "failed" && item.retryable && <IconButton icon={RefreshCw} label={`Upload ${item.name} again`} size="sm" onClick={() => store.uploads.retry(slot, item.localId)} />}
          <IconButton icon={X} label={item.state === "uploading" ? `Cancel ${item.name}` : `Remove ${item.name}`} size="sm" onClick={() => store.uploads.remove(slot, item.localId)} />
          {item.state === "uploading" && (
            <span role="progressbar" aria-label={`Uploading ${item.name}`} aria-valuenow={Math.round(item.progress * 100)} className="absolute bottom-0 left-0 h-0.5 bg-brand" style={{ width: `${item.progress * 100}%` }} />
          )}
        </li>
      ))}
    </ul>
    </>
  );
}

function useContent(file: TeamFile): (download?: boolean) => Promise<string> {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  return useCallback(
    async (download = false) => store.client.contentUrl(w, file.id, await store.tickets.get(w, file.id), download),
    [store, w, file.id],
  );
}

async function save(address: (download: boolean) => Promise<string>, name: string, refused: () => void): Promise<void> {
  try {
    const response = await fetch(await address(true));
    if (!response.ok) {
      refused();
      throw new Error("The file could not be downloaded. Try again.");
    }
    await saveBlob(await response.blob(), name);
  } catch (cause) {
    toast("error", fileRefusal(cause));
  }
}

function useDownload(file: TeamFile): () => Promise<void> {
  const { store } = useApp();
  const address = useContent(file);
  return () => save(address, file.name, () => store.tickets.drop(file.id));
}

function DeleteFile({ file }: { file: TeamFile }): ReactNode {
  const { store } = useApp();
  const [armed, setArmed] = useState(false);
  return (
    <TwoStep
      armed={armed}
      onArm={setArmed}
      question="Delete this file for everybody?"
      act={{ label: "Delete", danger: true, icon: Bin }}
      onAct={() => void store.deleteFile(file)}
      rest={<IconButton icon={Bin} label={`Delete ${file.name}`} size="sm" onClick={() => setArmed(true)} />}
    />
  );
}

export const playable = (type: string): "video" | "audio" | null => (type.startsWith("video/") ? "video" : type.startsWith("audio/") ? "audio" : null);

function TextBody({ file, url, preview, onSave }: { file: TeamFile; url: string; preview: "markdown" | "table" | null; onSave: () => Promise<void> }): ReactNode {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    readText(url, file.size).then(
      (found) => live && setText(found),
      (cause: unknown) => toast("error", fileRefusal(cause)),
    );
    return () => {
      live = false;
    };
  }, [url, file.size]);
  if (text === null) return <div className="fv-middle"><Spinner /></div>;
  const cut =
    file.size > TEXT_MOST ? (
      <div className="fv-cut" role="status">
        <span>Only the first {formatBytes(TEXT_MOST)} are shown.</span>
        <Button kind="secondary" size="sm" onClick={() => void onSave()}>Download</Button>
      </div>
    ) : null;
  return <TextView name={file.name} text={text} preview={preview} cut={cut} />;
}

function Viewer({ files, start, origin, keyed, onClose }: { files: readonly TeamFile[]; start: number; origin: RefObject<HTMLElement | null>; keyed: boolean; onClose: () => void }): ReactNode {
  const [at, setAt] = useState(start);
  const file = files[at] ?? files[0]!;
  const address = useContent(file);
  const download = useDownload(file);
  const [held, setHeld] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    let live = true;
    address().then(
      (url) => live && setHeld({ id: file.id, url }),
      (cause: unknown) => toast("error", fileRefusal(cause)),
    );
    return () => {
      live = false;
    };
  }, [address, file.id]);
  const url = held?.id === file.id ? held.url : null;
  const kind = viewKind(file);
  const step = (by: -1 | 1): void => {
    (origin as { current: HTMLElement | null }).current = null;
    setAt((now) => (now + by + files.length) % files.length);
  };
  const body =
    url === null ? (
      <div className="fv-middle"><Spinner /></div>
    ) : kind === "image" ? undefined : kind === "pdf" ? (
      <PdfBody key={file.id} url={url} name={file.name} onSave={download} refused={(cause) => toast("error", fileRefusal(cause))} />
    ) : kind === "video" ? (
      <video src={url} controls autoPlay className="fv-video" />
    ) : kind === "audio" ? (
      <audio src={url} controls autoPlay className="fv-audio" />
    ) : (
      <TextBody key={file.id} file={file} url={url} preview={kind === "markdown" || kind === "table" ? kind : null} onSave={download} />
    );
  return (
    <ImageViewer
      open
      onClose={onClose}
      {...(url !== null && { url })}
      name={file.name}
      bytes={file.size}
      onSave={download}
      origin={origin}
      keyed={keyed}
      {...(files.length > 1 && { onStep: step, place: `${at + 1} of ${files.length}` })}
    >
      {body}
    </ImageViewer>
  );
}

function useViewer(files: readonly TeamFile[]): { open: (file: TeamFile, event: { detail?: number; currentTarget?: Element }) => boolean; drawn: ReactNode } {
  const shown = files.filter((one) => viewKind(one) !== null);
  const [at, setAt] = useState<{ id: string; keyed: boolean } | null>(null);
  const origin = useRef<HTMLElement | null>(null);
  const index = at === null ? -1 : shown.findIndex((one) => one.id === at.id);
  return {
    open: (file, event) => {
      if (viewKind(file) === null) return false;
      origin.current = viewKind(file) === "image" ? ((event.currentTarget as HTMLElement | undefined) ?? null) : null;
      setAt({ id: file.id, keyed: (event.detail ?? 0) === 0 });
      return true;
    },
    drawn: index < 0 ? null : <Viewer files={shown} start={index} origin={origin} keyed={at!.keyed} onClose={() => setAt(null)} />,
  };
}

function Name({ file, onPress }: { file: Pick<TeamFile, "name">; onPress: (event: { detail?: number; currentTarget?: Element }) => void }): ReactNode {
  return (
    <span
      role="button"
      tabIndex={0}
      className="tap hover:underline"
      onClick={(event) => onPress(event)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onPress({ currentTarget: event.currentTarget });
      }}
    >
      <bdi>{file.name}</bdi>
    </span>
  );
}

function Chip({ file, remove, onOpen }: { file: TeamFile; remove: ReactNode; onOpen: Open }): ReactNode {
  const download = useDownload(file);
  const kind = playable(file.type);
  return (
    <KitChip
      icon={FileIcon}
      mono
      acts={
        <>
          {kind !== null && <IconButton icon={Play} label={`Play ${file.name}`} size="sm" onClick={() => void onOpen(file, { detail: 1 })} />}
          <IconButton icon={Download} label={`Download ${file.name}`} size="sm" onClick={() => void download()} />
          {remove}
        </>
      }
    >
      <Name file={file} onPress={(event) => onOpen(file, event) || void download()} /> <span className="text-faint">{formatBytes(file.size)}</span>
    </KitChip>
  );
}

function Picture({ file, remove, full, onOpen }: { file: TeamFile; remove: ReactNode; full: boolean; onOpen: Open }): ReactNode {
  const { store } = useApp();
  const address = useContent(file);
  const [url, setUrl] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const retried = useRef(false);

  const show = useCallback((): void => {
    address().then(setUrl, () => setBroken(true));
  }, [address]);
  useEffect(show, [show]);

  if (broken) return <Chip file={file} remove={remove} onOpen={onOpen} />;
  return (
    <div className="flex max-w-full flex-col items-start gap-0.5">
      <button
        type="button"
        aria-label={`Open ${file.name}`}
        onClick={(event) => void onOpen(file, event)}
        className={`tap flex max-w-full items-center justify-center overflow-hidden rounded-md bg-raised ${full ? "min-h-24 min-w-32" : "h-24 w-32"}`}
      >
        {url !== null && (
          <img
            src={url}
            alt={file.name}
            loading="lazy"
            draggable={false}
            onError={() => {
              if (retried.current) return setBroken(true);
              retried.current = true;
              store.tickets.drop(file.id);
              show();
            }}
            className={full ? "h-auto max-w-full" : "h-full w-full object-contain"}
          />
        )}
      </button>
      <div className="flex w-32 max-w-full items-center gap-1 text-2xs">
        <bdi className="min-w-0 flex-1 truncate font-mono text-muted" title={file.name}>{file.name}</bdi>
        {remove}
      </div>
    </div>
  );
}

export function FileList({ files, onTakeOut, readOnly = false, full = false }: { files: readonly TeamFile[]; onTakeOut?: (file: TeamFile) => void; readOnly?: boolean; full?: boolean }): ReactNode {
  const { state } = useApp();
  const viewer = useViewer(files);
  if (files.length === 0) return null;
  const remove = (file: TeamFile): ReactNode =>
    onTakeOut !== undefined ? (
      <IconButton icon={X} label={`Remove ${file.name}`} size="sm" onClick={() => onTakeOut(file)} />
    ) : !readOnly && mayDelete(file, state.workspace?.role, state.me?.id) ? (
      <DeleteFile file={file} />
    ) : null;
  return (
    <>
    {viewer.drawn}
    <ul className="flex flex-wrap items-start gap-2" aria-label="Files">
      {files.map((file) => (
        <li key={file.id} className="max-w-full min-w-0">
          {isPicture(file) ? <Picture file={file} remove={remove(file)} full={full} onOpen={viewer.open} /> : <Chip file={file} remove={remove(file)} onOpen={viewer.open} />}
        </li>
      ))}
    </ul>
    </>
  );
}

function AttachedPicture({ id, alt, width }: DrawnPicture): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [held, setHeld] = useState<{ url: string; bytes: number } | null>(null);
  const [gone, setGone] = useState(false);
  const [opened, setOpened] = useState<"keys" | "pointer" | null>(null);
  const origin = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([store.tickets.get(w, id), store.client.file(w, id)]).then(
      ([ticket, file]) => live && setHeld({ url: store.client.contentUrl(w, id, ticket, false), bytes: file.size }),
      () => live && setGone(true),
    );
    return () => {
      live = false;
    };
  }, [store, w, id]);
  if (gone) return <span className="text-faint italic">{alt || "A picture"} is no longer here</span>;
  const name = alt || "picture";
  return (
    <>
      <span
        ref={origin}
        role="button"
        tabIndex={0}
        className="md-picture"
        aria-label={`Open ${name}`}
        onClick={(event) => setOpened(event.detail === 0 ? "keys" : "pointer")}
        onKeyDown={(event) => event.key === "Enter" && setOpened("keys")}
      >
        {held !== null && <img src={held.url} alt={alt} draggable={false} {...(width !== null && { width })} />}
      </span>
      {held !== null && opened !== null && (
        <ImageViewer open onClose={() => setOpened(null)} url={held.url} name={name} bytes={held.bytes} onSave={() => save(async () => store.client.contentUrl(w, id, await store.tickets.get(w, id), true), name, () => store.tickets.drop(id))} origin={origin} keyed={opened === "keys"} />
      )}
    </>
  );
}

registerPicture(AttachedPicture);
