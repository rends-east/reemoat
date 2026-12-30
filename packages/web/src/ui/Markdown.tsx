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
import { remarkShortColumns, SHORT_COLUMN } from "./mdtable";
import { errorText } from "../http";
import { withoutPrompt } from "@reemoat/protocol";
import { runnable } from "../runs";
import { AppLinkContext, MessageContext, RunContext, RunLinkContext } from "./runContext";
import { RunOutput } from "./RunOutput";
import { toast } from "./Toast";

/** No rehype-raw: agent output is untrusted, and react-markdown's HTML escaping is the security boundary. */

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

/** Between two highlights of a growing fence: the whole of it is read again each time. */
const HIGHLIGHT_SETTLE_MS = 250;

/** A short column's cells stay on one line (`remarkShortColumns`); a class beside `${…}` is invisible to Tailwind's scan, hence the space. */
function shortCell(className: unknown): string {
  return typeof className === "string" && className.includes(SHORT_COLUMN) ? "whitespace-nowrap" : "";
}

/** Hoisted: a fresh plugin array per render would defeat MarkdownBody's memo. */
const REMARK_PLUGINS: Parameters<typeof ReactMarkdown>[0]["remarkPlugins"] = [
  // `~5 min … ~10 min` is two approximations, not a line through what stands between them.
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

/** A line break inside running text is drawn as one, for what people write by hand. */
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

/** Module scope too, for the same memo. */
const BREAKING_PLUGINS: typeof REMARK_PLUGINS = [...REMARK_PLUGINS!, remarkBreaks];

/** Module scope is load-bearing: a fresh object per render would defeat MarkdownBody's memo. */
const COMPONENTS: Parameters<typeof ReactMarkdown>[0]["components"] = {
  h1: ({ children }) => <h3 className="mt-3 mb-1 text-lg font-semibold first:mt-0">{children}</h3>,
  h2: ({ children }) => <h4 className="mt-3 mb-1 text-base font-semibold first:mt-0">{children}</h4>,
  h3: ({ children }) => <h5 className="mt-3 mb-1 text-sm font-semibold first:mt-0">{children}</h5>,
  h4: ({ children }) => (
    <h6 className="mt-2 mb-1 text-sm font-semibold text-muted first:mt-0">{children}</h6>
  ),
  p: ({ children }) => <p className="my-1.5 first:mt-0 last:mb-0">{children}</p>,
          ul: ({ children }) => <ul className="my-1.5 ml-4 list-disc space-y-0.5">{children}</ul>,
          // start is passed through, or a list beginning 10) is drawn from 1; list-decimal stays as the fallback marker.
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
          li: ({ children }) => <li className="pl-0.5">{children}</li>,
          // Only an openable href becomes an anchor; a bare path would resolve against this origin.
          a: function Anchor({ href, children }) {
            // react-markdown renders this as a component, so it may read a context.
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
          // Drawn as text, never as an image the browser fetches: an agent-chosen URL loaded on render is an exfiltration channel.
          img: ({ alt, src }) => (
            <span className="text-muted italic" title={typeof src === "string" ? src : undefined}>
              {typeof alt === "string" && alt.length > 0 ? alt : "image"}
            </span>
          ),
          blockquote: ({ children }) => (
            <blockquote className="my-1.5 border-l-2 border-edge-strong pl-3 text-muted">{children}</blockquote>
          ),
          hr: () => <hr className="my-3 border-edge" />,
          strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
          table: ({ children }) => (
            <div className="my-2 overflow-x-auto rounded-md bg-surface">
              <table className="w-full text-left text-xs">{children}</table>
            </div>
          ),
          thead: ({ children }) => <thead className="bg-raised">{children}</thead>,
          // `style` is the column's alignment, the only one a table sends.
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
    return <CodeBlock text={text.replace(/\n$/, "")} language={language} />;
  },
  // The default pre would nest around the one CodeBlock renders.
  pre: ({ children }) => <>{children}</>,
};

export const OutsideLink = COMPONENTS!.a as (props: { href?: string; children?: ReactNode }) => ReactNode;

function plainText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map((one: ReactNode) => plainText(one)).join("");
  return isValidElement<{ children?: ReactNode }>(node) ? plainText(node.props.children) : "";
}

/** One message that cannot be drawn is drawn as it was written, instead of taking the whole screen with it at every opening (Q3.775). */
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

/** The parse, memoised on the text as drawn, which is the entire saving. */
const MarkdownBody = memo(function MarkdownBody({ text, body, breaks }: { text: string; body: string; breaks: boolean }): ReactNode {
  const app = useContext(AppLinkContext);
  return (
    // sel-root lives here because every markdown passes through this div; a flex container above it brings WebKit's selection fill back.
    <div className={`sel-root text-sm wrap-anywhere md-read ${body}`}>
      {piledUp(text) ? (
        <div className="whitespace-pre-wrap">{text}</div>
      ) : (
        <PlainOnError text={text}>
          <ReactMarkdown remarkPlugins={breaks ? BREAKING_PLUGINS : REMARK_PLUGINS} components={COMPONENTS} urlTransform={(url) => (app?.takes(url) === true ? url : defaultUrlTransform(url))}>
            {text}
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
  /** Nothing more is coming, so nothing is held back. */
  finished?: boolean;
  /** `dim` is for thinking blocks, which are context rather than the answer. A person's own message is never markdown: `Bubble.tsx`. */
  tone?: "normal" | "dim";
  /** Each line break of the source is one on the page. */
  breaks?: boolean;
}): ReactNode {
  const body = tone === "dim" ? "text-muted" : "text-fg";
  return <MarkdownBody text={useArriving(text, finished)} body={body} breaks={breaks} />;
});

/** Two clicks are the engine's word; a third and every one after take the whole span, where WebKit would take the paragraph (Q3.691). */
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

// Offers a download, never a preview, for a span naming a file this session touched.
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
      className="tap inline-flex items-baseline gap-1 rounded-sm bg-chip px-1 py-0.5 font-mono text-xs text-code underline decoration-dotted underline-offset-2 hover:bg-raised disabled:opacity-50"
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

  // A throttle and never a debounce: held until the fence stopped growing, it grew by a screen at a time (Q3.766).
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
        // Plain text is a fine code block; highlighting is not worth an error surface.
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

  // Read here, not through COMPONENTS: that table stays module-level for MarkdownBody's memo (Q3.757).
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

  // What can be run is drawn wrapped, so none of it stands off the screen.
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
        <div className="flex items-center justify-between border-b border-edge bg-raised px-2.5 py-1.5">
          <span className="text-2xs text-faint">{language ?? "text"}</span>
          <span className="flex items-center gap-1">
            {elsewhere}
            {verdict !== null && verdict.kind !== "hidden" && (
              // aria-disabled rather than disabled, so the refusal's sentence still shows on a hover and is read out.
              <button
                type="button"
                onClick={run}
                aria-disabled={verdict.kind === "refused" || starting}
                title={verdict.kind === "refused" ? verdict.sentence : undefined}
                className={`tap press flex h-6 items-center gap-1 rounded-sm px-1.5 text-2xs ${
                  verdict.kind === "refused" ? "text-faint" : "text-muted hover:bg-surface hover:text-fg"
                }`}
                aria-label="Run command"
              >
                <Icon as={starting ? Loader : Play} size={11} className={starting ? "animate-spin" : ""} />
                run
              </button>
            )}
            <button
              onClick={copy}
              className="tap press flex h-6 items-center gap-1 rounded-sm px-1.5 text-2xs text-muted hover:bg-surface hover:text-fg"
              aria-label="Copy code"
            >
              <Icon as={copied ? Check : Copy} size={11} />
              {copied ? "copied" : "copy"}
            </button>
          </span>
        </div>
        <pre className={`bg-raised p-2.5 font-mono text-xs ${runs ? "whitespace-pre-wrap wrap-anywhere" : "overflow-x-auto"}`}>
          {html === null || !text.startsWith(html.source) ? (
            <code>{text}</code>
          ) : (
            <>
              {/* Safe: highlight.js escapes the source it is given. */}
              <code className="hljs" dangerouslySetInnerHTML={{ __html: html.html }} />
              {/* What grew since, plain until its turn. */}
              {text.length > html.source.length && <code>{text.slice(html.source.length)}</code>}
            </>
          )}
        </pre>
      </div>
      {access !== null && record !== null && <RunOutput access={access} record={record} phase={access.phase(record)} />}
    </>
  );
}
