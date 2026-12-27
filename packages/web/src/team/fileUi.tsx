import { Chip as KitChip, Pill } from "@reemoat/ui";
import { Download, FileIcon, Paperclip, Play, RefreshCw, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ClipboardEvent, type DragEvent, type ReactNode } from "react";
import { pasteIsText } from "../attach";
import { formatBytes } from "../paths";
import { Icon, IconButton, Spinner, TwoStep } from "../ui/bits";
import { saveBlob } from "../ui/download";
import { ImageViewer } from "../ui/ImageViewer";
import { toast } from "../ui/Toast";
import { useApp } from "./context";
import { Modal } from "./parts";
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

/** Drop and paste for the box they are spread on; a paste of words stays a paste of words. */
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
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setOver(true);
      },
      onDragLeave: (event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (event) => {
        setOver(false);
        const files = [...event.dataTransfer.files];
        if (files.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        take(files);
      },
      onPaste: (event) => {
        const data = event.clipboardData;
        const files = [...data.files];
        if (files.length === 0 || pasteIsText(files, data.getData("text/plain"), data.getData("text/html"))) return;
        event.preventDefault();
        take(files);
      },
    },
  };
}

/** `chip` is the labelled pill that stands last in a row of chips; without it the icon alone. */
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
          // Cleared, or picking the same file again fires no change.
          event.currentTarget.value = "";
        }}
      />
    </>
  );
}

const CHIP = "flex max-w-full min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-2xs";

export function UploadChips({ slot, items }: { slot: string; items: readonly Upload[] }): ReactNode {
  const { store } = useApp();
  if (items.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Files to attach">
      {items.map((item) => (
        <li key={item.localId} className={`${CHIP} relative overflow-hidden ${item.state === "failed" ? "border-danger/50 bg-danger/5" : "border-transparent bg-raised"}`}>
          <Icon as={Paperclip} size={11} className="shrink-0 text-faint" />
          <bdi className="min-w-0 truncate font-mono">{item.name}</bdi>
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
  );
}

/** An address for the bytes, made with a ticket at the moment it is wanted. */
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
      act={{ label: "Delete", danger: true, icon: Trash2 }}
      onAct={() => void store.deleteFile(file)}
      rest={<IconButton icon={Trash2} label={`Delete ${file.name}`} size="sm" onClick={() => setArmed(true)} />}
    />
  );
}

/** What the browser plays by itself from an address. */
export const playable = (type: string): "video" | "audio" | null => (type.startsWith("video/") ? "video" : type.startsWith("audio/") ? "audio" : null);

function Player({ file, kind, onClose }: { file: TeamFile; kind: "video" | "audio"; onClose: () => void }): ReactNode {
  const address = useContent(file);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    address().then(setUrl, (cause) => toast("error", fileRefusal(cause)));
  }, [address]);
  return (
    <Modal title={file.name} onClose={onClose}>
      {url === null ? <Spinner /> : kind === "video" ? <video src={url} controls autoPlay className="max-h-[70dvh] w-full" /> : <audio src={url} controls autoPlay className="w-full" />}
    </Modal>
  );
}

function Chip({ file, remove }: { file: TeamFile; remove: ReactNode }): ReactNode {
  const download = useDownload(file);
  const kind = playable(file.type);
  const [playing, setPlaying] = useState(false);
  return (
    <>
      <KitChip
        icon={FileIcon}
        mono
        acts={
          <>
            {kind !== null && <IconButton icon={Play} label={`Play ${file.name}`} size="sm" onClick={() => setPlaying(true)} />}
            <IconButton icon={Download} label={`Download ${file.name}`} size="sm" onClick={() => void download()} />
            {remove}
          </>
        }
      >
        <bdi>{file.name}</bdi> <span className="text-faint">{formatBytes(file.size)}</span>
      </KitChip>
      {playing && kind !== null && <Player file={file} kind={kind} onClose={() => setPlaying(false)} />}
    </>
  );
}

function Picture({ file, remove, full }: { file: TeamFile; remove: ReactNode; full: boolean }): ReactNode {
  const { store } = useApp();
  const address = useContent(file);
  const download = useDownload(file);
  const [url, setUrl] = useState<string | null>(null);
  const [large, setLarge] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const [keyed, setKeyed] = useState(false);
  const thumb = useRef<HTMLButtonElement | null>(null);
  const retried = useRef(false);

  const show = useCallback((): void => {
    address().then(setUrl, () => setBroken(true));
  }, [address]);
  useEffect(show, [show]);

  if (broken) return <Chip file={file} remove={remove} />;
  return (
    <div className="flex max-w-full flex-col items-start gap-0.5">
      <button
        ref={thumb}
        type="button"
        aria-label={`Open ${file.name}`}
        onClick={(event) => {
          setKeyed(event.detail === 0);
          address().then(setLarge, (cause) => toast("error", fileRefusal(cause)));
        }}
        className={`tap flex max-w-full items-center justify-center overflow-hidden rounded-md bg-raised ${full ? "min-h-24 min-w-32" : "h-24 w-32"}`}
      >
        {url !== null && (
          <img
            src={url}
            alt={file.name}
            loading="lazy"
            draggable={false}
            onError={() => {
              // Once more with a new ticket, in case this one had run out.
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
      {large !== null && <ImageViewer open onClose={() => setLarge(null)} url={large} name={file.name} bytes={file.size} onSave={download} origin={thumb} keyed={keyed} />}
    </div>
  );
}

/** The files of a task or a comment; `onTakeOut` takes one out of an edit instead of deleting it. */
export function FileList({ files, onTakeOut, readOnly = false, full = false }: { files: readonly TeamFile[]; onTakeOut?: (file: TeamFile) => void; readOnly?: boolean; full?: boolean }): ReactNode {
  const { state } = useApp();
  if (files.length === 0) return null;
  const remove = (file: TeamFile): ReactNode =>
    onTakeOut !== undefined ? (
      <IconButton icon={X} label={`Remove ${file.name}`} size="sm" onClick={() => onTakeOut(file)} />
    ) : !readOnly && mayDelete(file, state.workspace?.role, state.me?.id) ? (
      <DeleteFile file={file} />
    ) : null;
  return (
    <ul className="flex flex-wrap items-start gap-2" aria-label="Files">
      {files.map((file) => (
        <li key={file.id} className="max-w-full min-w-0">
          {isPicture(file) ? <Picture file={file} remove={remove(file)} full={full} /> : <Chip file={file} remove={remove(file)} />}
        </li>
      ))}
    </ul>
  );
}
