import { Check, Copy, Download, Loader, Play } from "lucide-react";
import { Component, isValidElement, memo, useContext, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import { filenameFor } from "../paths";
import { LANGUAGES, resolveLanguage } from "./fenceLanguage";
import { Icon, TRANSCRIPT_LINK } from "./bits";
import { useArriving } from "./arriving";
import { copyText } from "./clipboard";
import { useFileAccess } from "./files";
import { openableHref, otherSite } from "./links";
import { PAREN_LIST, remarkListDelimiter, remarkListItemBlocks } from "./mdlist";
import { piledUp, remarkShallow } from "./mdshallow";
import { fencedMath, FORMULA } from "./mathMask";
import { remarkShortColumns, SHORT_COLUMN } from "./mdtable";
import { errorText } from "../http";
import { withoutPrompt } from "@reemoat/protocol";
import { runnable } from "../runs";
import { AppLinkContext, MessageContext, RunContext, RunLinkContext } from "./runContext";
import { RunOutput } from "./RunOutput";
import { drawnPicture } from "./drawn";
import { Drawing } from "./Drawing";
import { remarkDrawn } from "./drawnPlugin";
import { toast } from "./Toast";

let highlighter: Promise<typeof import("highlight.js/lib/core").default> | null = null;

async function loadHighlighter(language: string) {
  highlighter ??= import("highlight.js/lib/core").then((module) => module.default);
  const core = await highlighter;
  if (!core.getLanguage(language)) {
    const loader = LANGUAGES[language];
    if (loader === undefined) return core;
    core.registerLanguage(language, (await loader()).default as never);
  }
  return core;
}

const HIGHLIGHT_SETTLE_MS = 250;

function shortCell(className: unknown): string {
  return typeof className === "string" && className.includes(SHORT_COLUMN) ? "whitespace-nowrap" : "";
}

const REMARK_PLUGINS: Parameters<typeof ReactMarkdown>[0]["remarkPlugins"] = [
  [remarkGfm, { singleTilde: false }],
  remarkShallow,
  remarkShortColumns,
  remarkListDelimiter,
  remarkListItemBlocks,
];

interface Mdast {
  type: string;
  value?: string;
  children?: Mdast[];
}

function remarkBreaks(): (tree: Mdast) => void {
  const walk = (node: Mdast): void => {
    if (node.children === undefined) return;
    node.children = node.children.flatMap((child): Mdast[] => {
      if (child.type !== "text") return walk(child), [child];
      return child.value!.split(/\r?\n|\r/).flatMap((value, at): Mdast[] => (at === 0 ? [{ ...child, value }] : [{ type: "break" }, { type: "text", value }]));
    });
  };
  return walk;
}

const BREAKING_PLUGINS: typeof REMARK_PLUGINS = [...REMARK_PLUGINS!, remarkBreaks];
const DRAWN_PLUGINS: typeof REMARK_PLUGINS = [...REMARK_PLUGINS!, remarkDrawn];
const DRAWN_BREAKING: typeof REMARK_PLUGINS = [...BREAKING_PLUGINS!, remarkDrawn];

const COMPONENTS: Parameters<typeof ReactMarkdown>[0]["components"] = {
  h1: ({ children }) => <h3 className="mt-3 mb-1 text-lg font-semibold first:mt-0">{children}</h3>,
  h2: ({ children }) => <h4 className="mt-3 mb-1 text-base font-semibold first:mt-0">{children}</h4>,
  h3: ({ children }) => <h5 className="mt-3 mb-1 text-sm font-semibold first:mt-0">{children}</h5>,
  h4: ({ children }) => (
    <h6 className="mt-2 mb-1 text-sm font-semibold text-muted first:mt-0">{children}</h6>
  ),
  p: ({ children }) => <p className="my-1.5 first:mt-0 last:mb-0">{children}</p>,
          ul: ({ children }) => <ul className="my-1.5 ml-4 list-disc space-y-0.5">{children}</ul>,
          ol: ({ children, className, start }) => (
            <ol
              start={start}
              className={`my-1.5 ml-4 list-decimal space-y-0.5 ${
                typeof className === "string" && className.includes(PAREN_LIST) ? PAREN_LIST : ""
              }`}
            >
              {children}
            </ol>
          ),
          li: ({ children, className }) => <li className={`pl-0.5 ${className ?? ""}`}>{children}</li>,
          div: ({ node: _node, children, ...rest }) => (rest.className === "md-math" ? <Drawing kind="formula" source={plainText(children)} /> : <div {...rest}>{children}</div>),
          a: function Anchor({ href, children }) {
            const app = useContext(AppLinkContext);
            if (href !== undefined && app?.takes(href) === true) return <>{app.draw(href, children)}</>;
            const target = openableHref(href);
            if (target === null) return <>{children}</>;
            const site = otherSite(plainText(children), target);
            return (
              <>
                <a href={target} title={target} target="_blank" rel="noreferrer" className={TRANSCRIPT_LINK}>
                  {children}
                </a>
                {site !== null && <span className="text-muted"> ({site})</span>}
              </>
            );
          },
          img: ({ alt, src, width }) => {
            const Picture = drawnPicture();
            const address = typeof src === "string" ? src : "";
            const id = /^attachment:\/\/([\w-]+)$/.exec(address)?.[1];
            if (Picture !== null && id !== undefined) return <Picture id={id} alt={alt ?? ""} width={typeof width === "number" ? width : null} />;
            const away = Picture === null ? null : openableHref(address);
            if (away !== null) {
              return (
                <a href={away} title={away} target="_blank" rel="noreferrer" className={TRANSCRIPT_LINK}>
                  {alt || away}
                </a>
              );
            }
            return (
              <span className="text-muted italic" title={address === "" ? undefined : address}>
                {alt || "image"}
              </span>
            );
          },
          blockquote: ({ children }) => (
            <blockquote className="my-1.5 border-l-2 border-edge-strong pl-3 text-muted">{children}</blockquote>
          ),
          hr: () => <hr className="my-3 border-edge" />,
          strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
          table: ({ children }) => (
            <div className="my-2 overflow-x-auto">
              <table className="w-full text-left text-xs">{children}</table>
            </div>
          ),
          thead: ({ children }) => <thead className="bg-raised">{children}</thead>,
          th: ({ children, className, style }) => (
            <th style={style} className={`px-2 py-1.5 font-semibold ${shortCell(className)}`}>{children}</th>
          ),
          td: ({ children, className, style }) => (
            <td style={style} className={`border-t border-edge/60 px-2 py-1.5 align-top ${shortCell(className)}`}>{children}</td>
          ),
  code: ({ className, children }) => {
    const text = String(children ?? "");
    const language = /language-(\w+)/.exec(className ?? "")?.[1] ?? null;
    if (language === null && !text.includes("\n")) {
      return <InlineCode text={text}>{children}</InlineCode>;
    }
    if (language === FORMULA) return <Drawing kind="formula" source={text.replace(/\n$/, "")} />;
    if (language === "mermaid" && drawnPicture() !== null) return <Drawing kind="diagram" source={text.replace(/\n$/, "")} />;
    return <CodeBlock text={text.replace(/\n$/, "")} language={language} />;
  },
  pre: ({ children }) => <>{children}</>,
};

function plainText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map((one: ReactNode) => plainText(one)).join("");
  return isValidElement<{ children?: ReactNode }>(node) ? plainText(node.props.children) : "";
}

class PlainOnError extends Component<{ text: string; children: ReactNode }, { failed: string | null }> {
  override state = { failed: null as string | null };

  static getDerivedStateFromError(): { failed: string } {
    return { failed: "" };
  }

  static getDerivedStateFromProps(props: { text: string }, state: { failed: string | null }): { failed: string | null } | null {
    if (state.failed === null) return null;
    if (state.failed === "") return { failed: props.text };
    return state.failed === props.text ? null : { failed: null };
  }

  override render(): ReactNode {
    return this.state.failed === null ? this.props.children : <div className="whitespace-pre-wrap">{this.props.text}</div>;
  }
}

const MarkdownBody = memo(function MarkdownBody({ text, body, breaks }: { text: string; body: string; breaks: boolean }): ReactNode {
  const app = useContext(AppLinkContext);
  return (
    <div className={`sel-root text-sm wrap-anywhere md-read ${body}`}>
      {piledUp(text) ? (
        <div className="whitespace-pre-wrap">{text}</div>
      ) : (
        <PlainOnError text={text}>
          <ReactMarkdown remarkPlugins={drawnPicture() === null ? (breaks ? BREAKING_PLUGINS : REMARK_PLUGINS) : breaks ? DRAWN_BREAKING : DRAWN_PLUGINS} components={COMPONENTS} urlTransform={(url) => (app?.takes(url) === true || (drawnPicture() !== null && url.startsWith("attachment://")) ? url : defaultUrlTransform(url))}>
            {drawnPicture() === null ? text : fencedMath(text)}
          </ReactMarkdown>
        </PlainOnError>
      )}
    </div>
  );
});

export const Markdown = memo(function Markdown({
  text,
  tone = "normal",
  finished = false,
  breaks = false,
}: {
  text: string;
  finished?: boolean;
  tone?: "normal" | "dim";
  breaks?: boolean;
}): ReactNode {
  const body = tone === "dim" ? "text-muted" : "text-fg";
  return <MarkdownBody text={useArriving(text, finished)} body={body} breaks={breaks} />;
});

function selectWholeSpan(event: MouseEvent<HTMLElement>): void {
  if (event.detail < 3 || event.button !== 0) return;
  const selection = window.getSelection();
  if (selection === null) return;
  event.preventDefault();
  const range = document.createRange();
  range.selectNodeContents(event.currentTarget);
  selection.removeAllRanges();
  selection.addRange(range);
}

export function InlineCode({ text, children }: { text: string; children: ReactNode }): ReactNode {
  const files = useFileAccess();
  const [busy, setBusy] = useState(false);
  const rel = files?.spanTarget(text) ?? null;

  const span = (
    <code
      onMouseDown={selectWholeSpan}
      className="rounded-sm bg-chip px-1.5 py-0.5 font-mono text-xs text-code"
    >
      {children}
    </code>
  );
  if (rel === null || files === null) return span;

  const name = filenameFor(rel) ?? rel;
  return (
    <button
      type="button"
      title={`Download ${name}`}
      aria-label={`Download ${name}`}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void files.download(rel, name).finally(() => setBusy(false));
      }}
      className="tap inline-flex items-baseline gap-1 rounded-sm bg-chip px-1 py-0.5 font-mono text-xs text-code underline decoration-dotted underline-offset-2 hover:wash-hover disabled:opacity-50"
    >
      {children}
      <Icon as={busy ? Loader : Download} size={10} className={busy ? "animate-spin" : "opacity-60"} />
    </button>
  );
}

function CodeBlock({ text, language }: { text: string; language: string | null }): ReactNode {
  const resolved = language === null ? null : resolveLanguage(language);
  const [html, setHtml] = useState<{ source: string; html: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const [settled, setSettled] = useState(text);
  const latestText = useRef(text);
  latestText.current = text;
  const settling = useRef<number | null>(null);
  useEffect(() => {
    if (settled === text || settling.current !== null) return;
    settling.current = window.setTimeout(() => {
      settling.current = null;
      setSettled(latestText.current);
    }, HIGHLIGHT_SETTLE_MS);
  }, [text, settled]);
  useEffect(
    () => () => {
      if (settling.current !== null) window.clearTimeout(settling.current);
      settling.current = null;
    },
    [],
  );

  useEffect(() => {
    if (resolved === null) {
      setHtml(null);
      return;
    }
    let cancelled = false;
    void loadHighlighter(resolved)
      .then((core) => {
        if (cancelled) return;
        setHtml({ source: settled, html: core.highlight(settled, { language: resolved, ignoreIllegals: true }).value });
      })
      .catch(() => {
      });
    return () => {
      cancelled = true;
    };
  }, [settled, resolved]);

  const copy = (): void => {
    void copyText(text).then((ok) => {
      if (!ok) return;
      setCopied(true);
      setTimeout(() => setCopied(false), 1_500);
    });
  };

  const access = useContext(RunContext);
  const message = useContext(MessageContext);
  const [starting, setStarting] = useState(false);
  const command = withoutPrompt(text);
  const verdict =
    access === null || message === null
      ? null
      : runnable({
          language,
          role: "agent",
          finished: message.finished,
          admin: access.admin,
          available: access.available,
          text: command,
        });
  const link = useContext(RunLinkContext);
  const elsewhere =
    link !== null && access === null && runnable({ language, role: "agent", finished: true, admin: true, available: true, text: command }).kind === "ready"
      ? link(command)
      : null;
  const record = access === null || message === null ? null : access.latest(message.fromSeq, command);

  const runs = (verdict !== null && verdict.kind !== "hidden") || elsewhere !== null;

  const run = (): void => {
    if (access === null || message === null || verdict?.kind !== "ready" || starting) return;
    setStarting(true);
    void access
      .start(message.fromSeq, command)
      .catch((cause: unknown) => toast("error", errorText(cause)))
      .finally(() => setStarting(false));
  };

  return (
    <>
      <div className="group relative my-2 overflow-hidden rounded-md border border-edge-strong/25">
        <div className="flex items-center justify-between border-b border-edge bg-(--well,var(--color-plate)) px-2.5 py-1.5">
          <span className="text-2xs text-faint">{language ?? "text"}</span>
          <span className="flex items-center gap-1">
            {elsewhere}
            {verdict !== null && verdict.kind !== "hidden" && (
              <button
                type="button"
                onClick={run}
                aria-disabled={verdict.kind === "refused" || starting}
                title={verdict.kind === "refused" ? verdict.sentence : undefined}
                className={`tap press flex h-6 items-center gap-1 rounded-sm px-1.5 text-2xs ${
                  verdict.kind === "refused" ? "text-faint" : "text-muted hover:bg-hover hover:text-fg"
                }`}
                aria-label="Run command"
              >
                <Icon as={starting ? Loader : Play} size={11} className={starting ? "animate-spin" : ""} />
                run
              </button>
            )}
            <button
              onClick={copy}
              className="tap press flex h-6 items-center gap-1 rounded-sm px-1.5 text-2xs text-muted hover:bg-hover hover:text-fg"
              aria-label="Copy code"
            >
              <Icon as={copied ? Check : Copy} size={11} />
              {copied ? "copied" : "copy"}
            </button>
          </span>
        </div>
        <pre className={`bg-(--well,var(--color-plate)) p-2.5 font-mono text-xs ${runs ? "whitespace-pre-wrap wrap-anywhere" : "overflow-x-auto"}`}>
          {html === null || !text.startsWith(html.source) ? (
            <code>{text}</code>
          ) : (
            <>
              <code className="hljs" dangerouslySetInnerHTML={{ __html: html.html }} />
              {text.length > html.source.length && <code>{text.slice(html.source.length)}</code>}
            </>
          )}
        </pre>
      </div>
      {access !== null && record !== null && <RunOutput access={access} record={record} phase={access.phase(record)} />}
    </>
  );
}
