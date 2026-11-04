import { Download, Paperclip } from "lucide-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { formatBytes } from "../paths";
import { previewable } from "../preview";
import type { PromptAttachmentRef, PromptMention } from "../wire";
import type { FileAccess } from "./files";
import { ImagePreview } from "./ImagePreview";
import { Icon } from "./bits";
import { hugBubble } from "./hug";
import { MentionText } from "./MentionLink";

/** The person's message as a right-aligned bubble, one component for every call site, drawn exactly as sent: never parsed (Q3.646). */
export function UserBubble({
  text,
  attachments = [],
  files = null,
  mentions,
}: {
  text: string;
  attachments?: readonly PromptAttachmentRef[];
  files?: FileAccess | null;
  /** The names the daemon resolved for this message, which its `@name` links lead to first. */
  mentions?: readonly PromptMention[];
}): ReactNode {
  const box = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    return el === null ? undefined : hugBubble(el);
  });
  // A picture stands above the bubble as itself, as Claude's and ChatGPT's do; any other file stays a line inside it (Q3.752).
  const pictures = files === null ? [] : attachments.filter((ref) => previewable(ref.mime, ref.bytes));
  const others = attachments.filter((ref) => !pictures.includes(ref));
  if (text.trim().length === 0 && attachments.length === 0) return null;
  return (
    // The row is `select-none` so a selection cannot fill the empty column; the wrapper inside restores `select-text` (`webcheck` asserts the pair).
    <div className="my-6 flex flex-col items-end gap-1.5 select-none">
      {files !== null && pictures.length > 0 && (
        <ul className="flex max-w-[85%] flex-wrap justify-end gap-1.5 lg:max-w-[26rem]">
          {pictures.map((ref) => (
            <li key={ref.uploadId} className="min-w-0">
              <ImagePreview
                cacheKey={`u:${ref.uploadId}`}
                fetcher={() => files.fetchUpload(ref.uploadId)}
                name={ref.name}
                bytes={ref.bytes}
                fallback={<AttachmentLine attachment={ref} files={files} />}
              />
            </li>
          ))}
        </ul>
      )}
      {(text.trim().length > 0 || others.length > 0) && (
        <div
          ref={box}
          // Keep the `lg` cap below `85%` so crossing `lg` never widens the bubble.
          className="sel-root ml-auto w-fit min-w-0 max-w-[85%] select-none rounded-md bg-bubble px-3.5 py-2.5 lg:max-w-[26rem]"
        >
          {/* `sel-root` on the box is what stops WebKit's gap fill (Q3.638). */}
          {/* The words as typed, each `@name` a link (Q3.682); `hug.ts` joins a line's text nodes. `pre-wrap` keeps every space and break, `wrap-anywhere` breaks a long token. */}
          {text.trim().length > 0 && (
            <div className="select-text text-sm whitespace-pre-wrap text-fg wrap-anywhere">
              <MentionText text={text} mentions={mentions} />
            </div>
          )}
          {others.length > 0 && (
            <ul className={`${text.trim().length > 0 ? "mt-1.5 " : ""}space-y-1 select-text`}>
              {others.map((ref) => (
                <li key={ref.uploadId}>
                  <AttachmentLine attachment={ref} files={files} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function AttachmentLine({ attachment, files }: { attachment: PromptAttachmentRef; files: FileAccess | null }): ReactNode {
  return (
    <div className="flex items-center gap-1.5 rounded-md border border-edge/60 bg-surface/60 px-2 py-1 text-2xs">
      <Icon as={Paperclip} size={11} className="shrink-0 text-faint" />
      <span className="min-w-0 flex-1 truncate font-mono">{attachment.name}</span>
      <span className="shrink-0 text-faint">{formatBytes(attachment.bytes)}</span>
      {files !== null && (
        <button
          type="button"
          aria-label={`Download ${attachment.name}`}
          title={`Download ${attachment.name}`}
          onClick={() => void files.downloadUpload(attachment.uploadId, attachment.name)}
          className="tap shrink-0 rounded p-0.5 text-faint hover:text-fg"
        >
          <Icon as={Download} size={11} />
        </button>
      )}
    </div>
  );
}
