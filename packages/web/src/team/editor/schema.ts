/** The document's shape, shared by the codec and the editor. No React, no DOM, so node can run it. */
import { Extension, Mark, Node, mergeAttributes, type Extensions } from "@tiptap/core";

export const CALLOUTS = ["note", "tip", "important", "warning", "caution"] as const;
export type CalloutKind = (typeof CALLOUTS)[number];

/** The blocks that remember their source while they stand at the top. */
export const TOP_BLOCKS = ["paragraph", "heading", "blockquote", "callout", "toggle", "codeBlock", "mathBlock", "rawBlock", "bulletList", "orderedList", "table", "horizontalRule"];

const kept = (value: unknown = null): { default: unknown; rendered: false; keepOnSplit: false } => ({ default: value, rendered: false, keepOnSplit: false });

const Source = Extension.create({
  name: "source",
  addGlobalAttributes: () => [{ types: TOP_BLOCKS, attributes: { src: kept(), gap: kept(), was: kept(), n: kept() } }],
});

const Doc = Node.create({
  name: "doc",
  topNode: true,
  content: "block+",
  addAttributes: () => ({ lead: kept(""), tail: kept(""), eol: kept("\n"), blank: kept("") }),
});

const Text = Node.create({ name: "text", group: "inline" });

const Paragraph = Node.create({
  name: "paragraph",
  priority: 1000,
  group: "block",
  content: "inline*",
  parseHTML: () => [{ tag: "p" }],
  renderHTML: ({ HTMLAttributes }) => ["p", HTMLAttributes, 0],
});

const Heading = Node.create({
  name: "heading",
  group: "block",
  content: "inline*",
  defining: true,
  addAttributes: () => ({ level: { default: 1, rendered: false } }),
  parseHTML: () => [1, 2, 3, 4, 5, 6].map((level) => ({ tag: `h${level}`, attrs: { level } })),
  renderHTML: ({ node, HTMLAttributes }) => [`h${node.attrs["level"]}`, HTMLAttributes, 0],
});

const Blockquote = Node.create({
  name: "blockquote",
  group: "block",
  content: "block+",
  defining: true,
  parseHTML: () => [{ tag: "blockquote" }],
  renderHTML: ({ HTMLAttributes }) => ["blockquote", HTMLAttributes, 0],
});

const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes: () => ({ kind: { default: "note", parseHTML: (el: HTMLElement) => el.getAttribute("data-callout"), renderHTML: (attrs) => ({ "data-callout": attrs["kind"] as string }) } }),
  parseHTML: () => [{ tag: "div[data-callout]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", HTMLAttributes, 0],
});

const Toggle = Node.create({
  name: "toggle",
  group: "block",
  content: "toggleSummary block+",
  defining: true,
  isolating: true,
  addAttributes: () => ({ open: { default: false, parseHTML: (el: HTMLElement) => el.hasAttribute("open"), renderHTML: (attrs) => (attrs["open"] ? { open: "" } : {}) } }),
  parseHTML: () => [{ tag: "details" }],
  renderHTML: ({ HTMLAttributes }) => ["details", HTMLAttributes, 0],
});

const ToggleSummary = Node.create({
  name: "toggleSummary",
  content: "text*",
  marks: "",
  defining: true,
  selectable: false,
  parseHTML: () => [{ tag: "summary" }],
  renderHTML: ({ HTMLAttributes }) => ["summary", HTMLAttributes, 0],
});

const literal = (name: string, tag: string, data: string | null) =>
  Node.create({
    name,
    group: "block",
    content: "text*",
    marks: "",
    code: true,
    defining: true,
    addAttributes: () => (data === null ? { lang: { default: "", parseHTML: (el: HTMLElement) => el.getAttribute("data-lang") ?? /language-([\w+-]+)/.exec(el.querySelector("code")?.className ?? "")?.[1] ?? "", renderHTML: (attrs) => (attrs["lang"] ? { "data-lang": attrs["lang"] as string } : {}) } } : {}),
    parseHTML: () => [{ tag, preserveWhitespace: "full" as const, priority: data === null ? 40 : 60 }],
    renderHTML: ({ HTMLAttributes }) => ["pre", mergeAttributes(HTMLAttributes, data === null ? {} : { [data]: "" }), ["code", 0]],
  });

const CodeBlock = literal("codeBlock", "pre", null);
const MathBlock = literal("mathBlock", "pre[data-math]", "data-math");
const RawBlock = literal("rawBlock", "pre[data-raw]", "data-raw");

const BulletList = Node.create({
  name: "bulletList",
  group: "block list",
  content: "listItem+",
  addAttributes: () => ({ tight: { default: true, rendered: false } }),
  parseHTML: () => [{ tag: "ul" }],
  renderHTML: ({ HTMLAttributes }) => ["ul", HTMLAttributes, 0],
});

const OrderedList = Node.create({
  name: "orderedList",
  group: "block list",
  content: "listItem+",
  addAttributes: () => ({
    tight: { default: true, rendered: false },
    start: { default: 1, parseHTML: (el: HTMLElement) => Number(el.getAttribute("start") ?? 1), renderHTML: (attrs) => (attrs["start"] === 1 ? {} : { start: String(attrs["start"]) }) },
  }),
  parseHTML: () => [{ tag: "ol" }],
  renderHTML: ({ HTMLAttributes }) => ["ol", HTMLAttributes, 0],
});

const ListItem = Node.create({
  name: "listItem",
  content: "block+",
  defining: true,
  addAttributes: () => ({
    checked: {
      default: null,
      keepOnSplit: false,
      parseHTML: (el: HTMLElement) => {
        const own = el.getAttribute("data-checked") ?? el.querySelector(":scope > input[type=checkbox], :scope > p > input[type=checkbox], :scope > label > input[type=checkbox]")?.hasAttribute("checked")?.toString();
        return own === undefined || own === null ? null : own === "true";
      },
      renderHTML: (attrs) => (attrs["checked"] === null ? {} : { "data-checked": String(attrs["checked"]) }),
    },
  }),
  parseHTML: () => [{ tag: "li" }],
  renderHTML: ({ HTMLAttributes }) => ["li", HTMLAttributes, 0],
});

const HorizontalRule = Node.create({ name: "horizontalRule", group: "block", parseHTML: () => [{ tag: "hr" }], renderHTML: ({ HTMLAttributes }) => ["hr", HTMLAttributes] });

const ROLES: Record<string, string> = { table: "table", tableRow: "row", tableCell: "cell", tableHeader: "header_cell" };

const Table = Node.create({
  name: "table",
  group: "block",
  content: "tableRow+",
  isolating: true,
  // What a node adds here lands on every node, so it answers by name.
  extendNodeSchema: (node) => (Object.hasOwn(ROLES, node.name) ? { tableRole: ROLES[node.name] } : {}),
  parseHTML: () => [{ tag: "table" }],
  renderHTML: ({ HTMLAttributes }) => ["table", HTMLAttributes, ["tbody", 0]],
});

const TableRow = Node.create({ name: "tableRow", content: "(tableCell | tableHeader)*", parseHTML: () => [{ tag: "tr" }], renderHTML: ({ HTMLAttributes }) => ["tr", HTMLAttributes, 0] });

const cell = (name: string, tag: "td" | "th") =>
  Node.create({
    name,
    content: "inline*",
    isolating: true,
    addAttributes: () => ({
      colspan: { default: 1, rendered: false },
      rowspan: { default: 1, rendered: false },
      colwidth: { default: null, rendered: false },
      align: { default: null, parseHTML: (el: HTMLElement) => el.style.textAlign || el.getAttribute("align") || null, renderHTML: (attrs) => (attrs["align"] ? { style: `text-align: ${attrs["align"]}` } : {}) },
    }),
    parseHTML: () => [{ tag }],
    renderHTML: ({ HTMLAttributes }) => [tag, HTMLAttributes, 0],
  });

const SoftBreak = Node.create({
  name: "softBreak",
  group: "inline",
  inline: true,
  selectable: false,
  renderText: () => "\n",
  extendNodeSchema: (node) => (node.name === "softBreak" ? { leafText: () => "\n" } : {}),
  // A real br, so the caret stands on both sides of it; told from a hard break by its mark.
  parseHTML: () => [{ tag: "br[data-soft]", priority: 60 }, { tag: "span[data-soft]" }],
  renderHTML: () => ["br", { "data-soft": "" }],
});

const HardBreak = Node.create({
  name: "hardBreak",
  group: "inline",
  inline: true,
  selectable: false,
  renderText: () => "\n",
  parseHTML: () => [{ tag: "br" }],
  renderHTML: () => ["br"],
});

const attr = (name: string, data: string) => ({ default: "", parseHTML: (el: HTMLElement) => el.getAttribute(data) ?? "", renderHTML: (attrs: Record<string, unknown>) => (attrs[name] ? { [data]: String(attrs[name]) } : {}) });

const Image = Node.create({
  name: "image",
  group: "inline",
  inline: true,
  atom: true,
  draggable: true,
  addAttributes: () => ({ src: attr("src", "src"), alt: attr("alt", "alt"), title: attr("title", "title"), width: { default: null, parseHTML: (el: HTMLElement) => Number(el.getAttribute("width")) || null, renderHTML: (attrs) => (attrs["width"] ? { width: String(attrs["width"]) } : {}) } }),
  parseHTML: () => [{ tag: "img[src]" }],
  renderHTML: ({ HTMLAttributes }) => ["img", HTMLAttributes],
});

const File = Node.create({
  name: "file",
  group: "inline",
  inline: true,
  atom: true,
  draggable: true,
  addAttributes: () => ({ href: attr("href", "data-file"), name: attr("name", "data-name") }),
  parseHTML: () => [{ tag: "a[data-file]", priority: 60 }],
  renderHTML: ({ node, HTMLAttributes }) => ["a", mergeAttributes(HTMLAttributes, { href: node.attrs["href"] as string }), node.attrs["name"] as string],
  extendNodeSchema: (own) => (own.name === "file" ? { leafText: (node: { attrs: Record<string, unknown> }) => String(node.attrs["name"]) } : {}),
});

const Mention = Node.create({
  name: "mention",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ href: attr("href", "data-mention"), label: attr("label", "data-label") }),
  parseHTML: () => [{ tag: "a[data-mention]", priority: 60 }],
  renderHTML: ({ node, HTMLAttributes }) => ["a", mergeAttributes(HTMLAttributes, { href: node.attrs["href"] as string }), node.attrs["label"] as string],
  extendNodeSchema: (own) => (own.name === "mention" ? { leafText: (node: { attrs: Record<string, unknown> }) => String(node.attrs["label"]) } : {}),
});

const SCRIPT = /^\s*(javascript|data|vbscript):/i;

const Link = Mark.create({
  name: "link",
  priority: 1100,
  inclusive: false,
  addAttributes: () => ({ href: { default: "" }, title: { default: "", rendered: false } }),
  parseHTML: () => [{ tag: "a[href]", getAttrs: (el: HTMLElement) => (SCRIPT.test(el.getAttribute("href")!) ? false : null) }],
  // The address is kept as written; a page is only given one that runs nothing.
  renderHTML: ({ HTMLAttributes }) => {
    const href = String(HTMLAttributes["href"]);
    const away = /^(https?:|mailto:)/i.test(href) ? { target: "_blank", rel: "noopener noreferrer" } : {};
    return ["a", SCRIPT.test(href) ? { ...HTMLAttributes, href: "" } : { ...HTMLAttributes, ...away }, 0];
  },
});

const simple = (name: string, priority: number, tags: string[], out: string, code = false) =>
  Mark.create({
    name,
    priority,
    ...(code && { code: true }),
    parseHTML: () => tags.map((tag) => ({ tag })),
    renderHTML: ({ HTMLAttributes }) => [out, HTMLAttributes, 0],
  });

const Highlight = simple("highlight", 1090, ["mark"], "mark");
const Bold = Mark.create({
  name: "bold",
  priority: 1080,
  parseHTML: () => [{ tag: "strong" }, { tag: "b", getAttrs: (el: HTMLElement) => el.style.fontWeight !== "normal" && null }, { style: "font-weight", getAttrs: (value: string) => /^(bold(er)?|[5-9]\d{2,})$/.test(value) && null }],
  renderHTML: ({ HTMLAttributes }) => ["strong", HTMLAttributes, 0],
});
const Italic = Mark.create({
  name: "italic",
  priority: 1070,
  parseHTML: () => [{ tag: "em" }, { tag: "i", getAttrs: (el: HTMLElement) => el.style.fontStyle !== "normal" && null }, { style: "font-style=italic" }],
  renderHTML: ({ HTMLAttributes }) => ["em", HTMLAttributes, 0],
});
const Strike = simple("strike", 1060, ["s", "del", "strike"], "s");
/** Words written exactly as they stand: inline HTML, reference links, footnotes. */
const Raw = Mark.create({ name: "raw", priority: 1050, inclusive: false, parseHTML: () => [{ tag: "span[data-inline-raw]" }], renderHTML: () => ["span", { "data-inline-raw": "" }, 0] });
const Code = simple("code", 1040, ["code"], "code", true);

export const schemaExtensions: Extensions = [
  Doc, Text, Paragraph, Heading, Blockquote, Callout, Toggle, ToggleSummary, CodeBlock, MathBlock, RawBlock, BulletList, OrderedList, ListItem, HorizontalRule,
  Table, TableRow, cell("tableCell", "td"), cell("tableHeader", "th"), SoftBreak, HardBreak, Image, File, Mention,
  Link, Highlight, Bold, Italic, Strike, Raw, Code, Source,
];
