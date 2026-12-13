import { Download, ExternalLink, File as FileGlyph, Loader } from "lucide-react";
import { useState, type ReactNode } from "react";
import { formatBytes } from "../paths";
import { previewable } from "../preview";
import type { StoredFileRef } from "../wire";
import type { FileAccess } from "./files";
import { ImagePreview } from "./ImagePreview";
import { Icon } from "./bits";

/** A file the agent sent on purpose, left-aligned as its own output: an image is the picture alone, anything else one press to save (Q2.252, Q3.752). */
export function SentFileRow({ file, files }: { file: StoredFileRef; files: FileAccess | null }): ReactNode {
  return (
    <div className="my-2 select-text">
      {files !== null && previewable(file.mime, file.bytes) ? (
        <ImagePreview
          cacheKey={`u:${file.uploadId}`}
          fetcher={() => files.fetchUpload(file.uploadId)}
          name={file.name}
          bytes={file.bytes}
          fallback={<SentFileChip file={file} files={files} />}
        />
      ) : (
        <SentFileChip file={file} files={files} />
      )}
    </div>
  );
}

function SentFileChip({ file, files }: { file: StoredFileRef; files: FileAccess | null }): ReactNode {
  // Held until the save settles: a relayed file takes seconds to arrive, and a press that draws nothing reads as broken.
  const [busy, setBusy] = useState(false);
  const label = (
    <>
      <Icon as={FileGlyph} size={13} className="shrink-0 text-faint" />
      <span className="min-w-0 truncate font-mono">{file.name}</span>
      <span className="shrink-0 text-faint">{formatBytes(file.bytes)}</span>
    </>
  );
  const box = "flex w-fit max-w-full items-center gap-2 rounded-md border border-edge px-2.5 py-1.5 text-2xs";
  if (files === null) return <div className={box}>{label}</div>;
  // Once saved here, a press opens that copy rather than asking where to save it again.
  const opens = files.uploadSaved(file.uploadId);
  const verb = opens ? "Open" : "Download";
  return (
    <button
      type="button"
      aria-label={`${verb} ${file.name}`}
      title={`${verb} ${file.name}`}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void files.downloadUpload(file.uploadId, file.name).finally(() => setBusy(false));
      }}
      className={`tap ${box} hover:border-edge-strong disabled:opacity-50`}
    >
      {label}
      <Icon
        as={busy ? Loader : opens ? ExternalLink : Download}
        size={13}
        className={busy ? "shrink-0 animate-spin text-faint" : "shrink-0 text-faint"}
      />
    </button>
  );
}
