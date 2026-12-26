import { ListPlus } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { IconButton } from "../../ui/bits";
import { CHECKBOX } from "../../ui/kit/Field";
import { InlineCode, Markdown, OutsideLink } from "../../ui/Markdown";
import { useApp } from "../context";
import { FileList } from "../fileUi";
import type { TeamFile } from "../types";
import { href } from "../route";
import { useDocs } from "./hooks";
import { hasTaskLink, taskBox, titled } from "./model";

const MENTION = /^mention:\/\/(agent|member|all|doc|task|project)\/([\w-]+)$/;
const ATTACHMENT = /^attachment:\/\/([\w-]+)$/;

/** A file named in the text, fetched by ticket like every other. */
function Attached({ id, name }: { id: string; name: string }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [file, setFile] = useState<TeamFile | "missing" | null>(null);
  useEffect(() => {
    let live = true;
    store.client.file(w, id).then(
      (found) => live && setFile(found),
      () => live && setFile("missing"),
    );
    return () => {
      live = false;
    };
  }, [store, w, id]);
  if (file === null) return <span className="text-faint">{name || "File"}…</span>;
  if (file === "missing") return <span className="text-faint italic">{name || "A file"} is no longer here</span>;
  return <FileList files={[file]} readOnly />;
}

function Chip({ type, id, children }: { type: string; id: string; children: ReactNode }): ReactNode {
  const { state } = useApp();
  const docs = useDocs();
  const doc = type === "doc" ? docs.docs.find((one) => one.id === id) : undefined;
  const task = type === "task" ? state.tasks.find((one) => one.id === id) : undefined;
  const to = doc !== undefined ? href.doc(id) : task !== undefined ? href.task(id) : type === "project" && state.projects.some((one) => one.id === id) ? href.project(id) : null;
  const words = doc !== undefined ? titled(doc.title) : children;
  if (to === null) return <span className="rounded-full bg-raised px-1.5 font-medium">{words}</span>;
  return (
    <a href={to} className="rounded-full bg-raised px-1.5 font-medium underline-offset-2 hover:underline">
      {words}
    </a>
  );
}

/** A document as read: GFM, task boxes that can be ticked, files, and links to what the workspace holds. */
export function Rendered({ content, onToggle, onTask }: { content: string; onToggle?: (line: number) => void; onTask?: (line: number, text: string) => void }): ReactNode {
  // Line numbers are the source's still: nothing here adds or takes a line.
  const shown = content.replace(/^([^`\n]*?)!file\[/gm, "$1[");
  const components = useMemo<Components>(() => {
    const heading = (Tag: "h2" | "h3" | "h4" | "h5", size: string): Components["h1"] =>
      function Heading({ node, children }) {
        return (
          <Tag id={`h-${node?.position?.start.line}`} className={`mt-4 mb-1.5 font-semibold first:mt-0 ${size}`}>
            {children}
          </Tag>
        );
      };
    return {
      h1: heading("h2", "text-xl"),
      h2: heading("h3", "text-lg"),
      h3: heading("h4", "text-base"),
      h4: heading("h5", "text-sm"),
      // A file draws as a block, which a paragraph may not hold.
      p: ({ children }) => <div className="my-2 first:mt-0 last:mb-0">{children}</div>,
      ul: ({ children }) => <ul className="my-2 ml-5 list-disc space-y-1">{children}</ul>,
      ol: ({ children, start }) => <ol start={start} className="my-2 ml-5 list-decimal space-y-1">{children}</ol>,
      li: ({ node, children, className }) => {
        const line = node?.position?.start.line ?? 0;
        const box = typeof className === "string" && className.includes("task-list-item") ? taskBox(content, line) : null;
        if (box === null) return <li>{children}</li>;
        return (
          <li className="-ml-5 flex list-none items-start gap-2">
            <input type="checkbox" className={`mt-1 ${CHECKBOX}`} checked={box.done} disabled={onToggle === undefined} onChange={() => onToggle?.(line)} aria-label={box.text} />
            <div className="min-w-0 flex-1">{children}</div>
            {!box.done && onTask !== undefined && !hasTaskLink(box.text) && <IconButton icon={ListPlus} label="Create a task from this item" size="sm" onClick={() => onTask(line, box.text)} />}
          </li>
        );
      },
      input: () => null,
      blockquote: ({ children }) => <blockquote className="my-2 border-l-2 border-edge-strong pl-3 text-muted">{children}</blockquote>,
      hr: () => <hr className="my-4 border-edge" />,
      table: ({ children }) => (
        <div className="my-2 overflow-x-auto rounded-md border border-edge">
          <table className="w-full text-left text-xs">{children}</table>
        </div>
      ),
      th: ({ children, style }) => <th style={style} className="bg-raised px-2 py-1.5 font-semibold">{children}</th>,
      td: ({ children, style }) => <td style={style} className="border-t border-edge/60 px-2 py-1.5 align-top">{children}</td>,
      pre: ({ node }) => {
        const [from, to] = [node?.position?.start.offset, node?.position?.end.offset];
        return from === undefined || to === undefined ? null : <Markdown text={shown.slice(from, to)} finished />;
      },
      code: ({ children }) => <InlineCode text={String(children ?? "")}>{children}</InlineCode>,
      a: ({ href: target, children }) => {
        const mention = MENTION.exec(target ?? "");
        if (mention !== null) return <Chip type={mention[1]!} id={mention[2]!}>{children}</Chip>;
        const file = ATTACHMENT.exec(target ?? "");
        if (file !== null) return <Attached id={file[1]!} name={String(children)} />;
        return <OutsideLink href={target}>{children}</OutsideLink>;
      },
      // A picture from elsewhere is never fetched: its address would tell its owner who reads here.
      img: ({ src, alt }) => {
        const file = ATTACHMENT.exec(typeof src === "string" ? src : "");
        return file !== null ? <Attached id={file[1]!} name={alt ?? ""} /> : <span className="text-muted italic">{alt || "image"}</span>;
      },
    };
  }, [content, onToggle, onTask]);
  return (
    <div className="sel-root text-sm leading-relaxed wrap-anywhere">
      <ReactMarkdown
        remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
        components={components}
        urlTransform={(url) => (MENTION.test(url) || ATTACHMENT.test(url) ? url : defaultUrlTransform(url))}
      >
        {shown}
      </ReactMarkdown>
    </div>
  );
}
