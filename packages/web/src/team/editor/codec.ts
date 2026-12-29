/** Markdown to the editor's document and back; a block nobody changed is written as the bytes it was read from. No React, no DOM. */
import { getSchema } from "@tiptap/core";
import type { Mark, Node, Schema } from "@tiptap/pm/model";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { asChip } from "../linked.js";
import { CALLOUTS, schemaExtensions } from "./schema.js";

export const schema: Schema = getSchema(schemaExtensions);

export interface CodecOptions {
  /** An address of this app's own, drawn as a chip in one piece. */
  chip?: (href: string) => boolean;
}

interface Md {
  type: string;
  value?: string;
  children?: Md[];
  position?: { start: { offset?: number; column: number }; end: { offset?: number } };
  depth?: number;
  ordered?: boolean | null;
  start?: number | null;
  spread?: boolean | null;
  checked?: boolean | null;
  lang?: string | null;
  meta?: string | null;
  url?: string;
  title?: string | null;
  alt?: string | null;
  align?: (string | null)[] | null;
}

/** The parser's second pass for bare addresses makes nodes with no position, and every block here is found by its position. */
function positioned(this: { data: () => object }): void {
  const data = this.data() as { fromMarkdownExtensions?: unknown[] };
  const strip = (one: unknown): unknown => (Array.isArray(one) ? one.map(strip) : { ...(one as object), transforms: [] });
  data.fromMarkdownExtensions = data.fromMarkdownExtensions?.map(strip);
}

const reader = unified().use(remarkParse).use(remarkGfm, { singleTilde: false }).use(positioned);

const from = (node: Md): number => node.position!.start.offset!;
const to = (node: Md): number => node.position!.end.offset!;
const lf = (text: string): string => text.replace(/\r\n?/g, "\n");

/* Reading */

/** `$$` blocks are not the parser's: each is hidden as an HTML block of the same length, so that nothing moves. */
function maskMath(source: string): { masked: string; math: Map<number, string> } {
  if (!/^\$\$/m.test(source)) return { masked: source, math: new Map() };
  let found = hideMath(source, source);
  // A fence quoted inside one formula would pass for code over the next: read once more with them hidden.
  if ([...found.math.values()].some((text) => /```|~~~/.test(text))) found = hideMath(source, found.masked);
  return found;
}

function hideMath(source: string, seen: string): { masked: string; math: Map<number, string> } {
  const math = new Map<number, string>();
  const code: [number, number][] = [];
  const walk = (node: Md): void => {
    if (node.type === "code" || node.type === "html") code.push([from(node), to(node)]);
    else node.children?.forEach(walk);
  };
  walk(reader.parse(seen) as unknown as Md);
  let masked = source;
  let open = -1;
  let offset = 0;
  let blank = true;
  const hide = (start: number, end: number): void => {
    const region = source.slice(start, end);
    math.set(start, lf(region.slice(2, -2)).replace(/^\n/, "").replace(/\n$/, ""));
    masked = `${masked.slice(0, start)}<?${region.slice(2, -2).replace(/[^\r\n]/g, "x")}?>${masked.slice(end)}`;
  };
  for (const line of source.split("\n")) {
    const text = line.trimEnd();
    if (open >= 0) {
      if (text === "$$") {
        hide(open, offset + 2);
        open = -1;
        blank = true;
      }
    } else {
      // It starts after a blank line, or a fence quoting `$$` would be taken for one.
      const inside = (): boolean => code.some(([start, end]) => offset > start && offset < end && !source.startsWith("<?", start));
      if (blank && text.startsWith("$$") && !inside()) {
        if (text.length >= 4 && text.endsWith("$$")) hide(offset, offset + text.length);
        else if (text === "$$") open = offset;
      }
      blank = text === "" || /^(`{3,}|~{3,})$/.test(text);
    }
    offset += line.length + 1;
  }
  return { masked, math };
}

interface Ctx {
  source: string;
  math: Map<number, string>;
  chip: (href: string) => boolean;
}

interface Block {
  node: Node;
  start: number;
  end: number;
}

const make = (type: string, attrs: Record<string, unknown> | null, content?: readonly Node[] | Node): Node => schema.nodes[type]!.create(attrs, content);
const textOf = (value: string): Node[] => (value === "" ? [] : [schema.text(value)]);

/** A slice of the source with the marks of whatever holds it (`> `, a list's indent) taken off its later lines. */
function dedent(ctx: Ctx, node: Md): string {
  const [first = "", ...rest] = lf(ctx.source.slice(from(node), to(node))).split("\n");
  const held = node.position!.start.column - 1;
  return [first, ...rest.map((line) => line.slice(Math.min(held, /^[> \t]*/.exec(line)![0].length)))].join("\n");
}

/** Blank lines at the end are the gap's; spaces on the last line are the block's. */
const trimmed = (text: string): string => text.replace(/(\r?\n[ \t]*)+$/, "");

const rawBlock = (text: string): Node => make("rawBlock", null, textOf(trimmed(text)));

const TOGGLE_OPEN = /^<details( open(?:="")?)?>\s*<summary>([\s\S]*?)<\/summary>$/;
const TOGGLE_SHUT = /^<\/details>$/;
const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', "#39": "'", apos: "'" };
const unescapeHtml = (text: string): string => text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name: string) => ENTITIES[name] ?? (name[0] === "#" ? String.fromCodePoint(Number(name[1] === "x" ? `0x${name.slice(2)}` : name.slice(1)) || 0xfffd) : all));
const escapeHtml = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function imageTag(html: string): Record<string, unknown> | null {
  const tag = /^<img((?:\s+[a-z]+="[^"]*")+)\s*\/?>$/i.exec(html.trim());
  if (tag === null) return null;
  const attrs: Record<string, string> = {};
  for (const [, name, value] of tag[1]!.matchAll(/([a-z]+)="([^"]*)"/gi)) {
    if (!["src", "alt", "width", "title"].includes(name!.toLowerCase())) return null;
    attrs[name!.toLowerCase()] = unescapeHtml(value!);
  }
  if (attrs["src"] === undefined || (attrs["width"] !== undefined && !/^\d+$/.test(attrs["width"]))) return null;
  return { src: attrs["src"], alt: attrs["alt"] ?? "", title: attrs["title"] ?? "", width: attrs["width"] === undefined ? null : Number(attrs["width"]) };
}

function blocks(ctx: Ctx, list: readonly Md[]): Block[] {
  const out: Block[] = [];
  for (let at = 0; at < list.length; at += 1) {
    const node = list[at]!;
    let end = to(node);
    let made: Node | null = null;
    const opened = node.type === "html" && !ctx.math.has(from(node)) ? TOGGLE_OPEN.exec(lf(node.value!).trim()) : null;
    if (opened !== null) {
      let depth = 1;
      let shut = at;
      while (depth > 0 && ++shut < list.length) {
        const next = list[shut]!;
        if (next.type !== "html") continue;
        const value = lf(next.value!).trim();
        if (TOGGLE_SHUT.test(value)) depth -= 1;
        else if (TOGGLE_OPEN.test(value)) depth += 1;
      }
      if (depth === 0) {
        const body = blocks(ctx, list.slice(at + 1, shut)).map((one) => one.node);
        const summary = make("toggleSummary", null, textOf(unescapeHtml(opened[2]!.replace(/\s*\n\s*/g, " ").trim())));
        made = make("toggle", { open: opened[1] !== undefined }, [summary, ...(body.length > 0 ? body : [make("paragraph", null)])]);
        end = to(list[shut]!);
        at = shut;
      }
    }
    made ??= block(ctx, node);
    out.push({ node: made, start: from(node), end });
  }
  return out;
}

const contained = (ctx: Ctx, list: readonly Md[]): Node[] => {
  const inner = blocks(ctx, list).map((one) => one.node);
  return inner.length > 0 ? inner : [make("paragraph", null)];
};

function block(ctx: Ctx, node: Md): Node {
  const math = ctx.math.get(from(node));
  if (math !== undefined && node.type === "html") return make("mathBlock", null, textOf(math));
  switch (node.type) {
    case "paragraph": {
      const content = inline(ctx, node.children!);
      // A line that is only HTML is an HTML block when it stands alone, so it is one here too.
      const html = content[0]?.text?.startsWith("<") === true && content.every((one) => one.type.name === "softBreak" || one.marks.some((each) => each.type.name === "raw"));
      return html ? rawBlock(dedent(ctx, node)) : make("paragraph", null, content);
    }
    case "heading":
      return make("heading", { level: node.depth }, inline(ctx, node.children!));
    case "blockquote":
      return quoted(ctx, node);
    case "list": {
      const items = node.children!.map((item) => listItem(ctx, item));
      const tight = node.spread !== true && node.children!.every((item) => item.spread !== true);
      return node.ordered === true ? make("orderedList", { start: node.start ?? 1, tight }, items) : make("bulletList", { tight }, items);
    }
    case "code":
      return make("codeBlock", { lang: [node.lang, node.meta].filter(Boolean).join(" ") }, textOf(lf(node.value!)));
    case "thematicBreak":
      return make("horizontalRule", null);
    case "table": {
      const rows = node.children!;
      const width = Math.max(node.align?.length ?? 0, ...rows.map((row) => row.children!.length));
      return make("table", null, rows.map((row, y) =>
        make("tableRow", null, Array.from({ length: width }, (_, x) => make(y === 0 ? "tableHeader" : "tableCell", { align: node.align?.[x] ?? null }, inline(ctx, row.children![x]?.children ?? [])))),
      ));
    }
    case "html": {
      const picture = imageTag(node.value!);
      return picture === null ? rawBlock(dedent(ctx, node)) : make("paragraph", null, make("image", picture));
    }
    default:
      return rawBlock(dedent(ctx, node));
  }
}

function quoted(ctx: Ctx, node: Md): Node {
  const first = node.children![0];
  const found = first?.type === "paragraph" ? /^\[!([a-z]+)\][ \t]*(?=\r?\n|$)/i.exec(ctx.source.slice(from(first), from(first) + 40)) : null;
  const kind = found?.[1]!.toLowerCase();
  if (kind === undefined || !(CALLOUTS as readonly string[]).includes(kind)) return make("blockquote", null, contained(ctx, node.children!));
  const lead = inline(ctx, first!.children!);
  let skip = 0;
  // The label stands alone on its line: what comes after that line's end is the body's first paragraph.
  while (skip < lead.length && lead[skip]!.type.name !== "softBreak" && lead[skip]!.type.name !== "hardBreak") skip += 1;
  const rest = lead.slice(skip + 1);
  const body = blocks(ctx, node.children!.slice(1)).map((one) => one.node);
  if (rest.length > 0) body.unshift(make("paragraph", null, rest));
  return make("callout", { kind }, body.length > 0 ? body : [make("paragraph", null)]);
}

function listItem(ctx: Ctx, item: Md): Node {
  let children = item.children ?? [];
  let checked = item.checked ?? null;
  const first = children[0];
  // An empty box is not a task to the parser; to whoever typed it, it is.
  const empty = checked === null && first?.type === "paragraph" ? /^\[([ xX])\]$/.exec(ctx.source.slice(from(first), to(first)).trimEnd()) : null;
  if (empty !== null) {
    checked = empty[1] !== " ";
    children = children.slice(1);
  }
  const inner = blocks(ctx, children).map((one) => one.node);
  if (empty !== null || inner.length === 0) inner.unshift(make("paragraph", null));
  // Beside its box, HTML is words of the first line.
  else if (checked !== null && inner[0]!.type.name === "rawBlock") inner[0] = make("paragraph", null, schema.text(inner[0]!.textContent, [mark("raw")]));
  return make("listItem", { checked }, inner);
}

/** Which characters of a text node were written escaped, so that `\=\=` is not a highlight. */
function escapes(source: string, value: string): Set<number> {
  const found = new Set<number>();
  let i = 0;
  let j = 0;
  while (i < source.length && j < value.length) {
    if (source[i] === "\\" && source[i + 1] === value[j] && /[!-/:-@[-`{-~]/.test(value[j]!)) {
      found.add(j);
      i += 2;
      j += 1;
      continue;
    }
    const entity = source[i] === "&" ? /^&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/i.exec(source.slice(i, i + 34)) : null;
    if (entity !== null && !value.startsWith(entity[0], j)) {
      found.add(j);
      i += entity[0].length;
      j += (value.codePointAt(j) ?? 0) > 0xffff ? 2 : 1;
      continue;
    }
    if (source[i] === value[j]) j += 1;
    i += 1;
  }
  return found;
}

type Token = { char: string; marks: readonly Mark[]; literal: boolean } | { node: Node };

const mark = (name: string, attrs?: Record<string, unknown>): Mark => schema.marks[name]!.create(attrs);

function inline(ctx: Ctx, list: readonly Md[]): Node[] {
  const tokens: Token[] = [];
  const put = (text: string, marks: readonly Mark[], literal: boolean, held?: Set<number>): void => {
    for (let at = 0; at < text.length; at += 1) {
      if (text[at] === "\r") continue;
      if (text[at] === "\n") tokens.push({ node: schema.nodes["softBreak"]!.create(null, undefined, marks) });
      else tokens.push({ char: text[at]!, marks, literal: literal || held?.has(at) === true });
    }
  };
  const atom = (type: string, attrs: Record<string, unknown> | null, marks: readonly Mark[]): void => void tokens.push({ node: schema.nodes[type]!.create(attrs, undefined, marks) });
  const walk = (nodes: readonly Md[], marks: readonly Mark[]): void => {
    const plus = (one: Mark): readonly Mark[] => one.addToSet(marks);
    for (const node of nodes) {
      switch (node.type) {
        case "text": {
          const value = node.value!;
          put(value, marks, false, value.includes("==") ? escapes(ctx.source.slice(from(node), to(node)), value) : undefined);
          break;
        }
        case "emphasis":
          walk(node.children!, plus(mark("italic")));
          break;
        case "strong":
          walk(node.children!, plus(mark("bold")));
          break;
        case "delete":
          walk(node.children!, plus(mark("strike")));
          break;
        case "inlineCode":
          put(node.value!.replace(/\r?\n/g, " "), plus(mark("code")), true);
          break;
        case "break":
          atom("hardBreak", null, marks);
          break;
        case "image":
          atom("image", { src: node.url, alt: node.alt ?? "", title: node.title ?? "" }, marks);
          break;
        case "link": {
          const url = node.url!;
          const words = node.children!.every((one) => one.type === "text") ? lf(node.children!.map((one) => one.value).join("")).replace(/\n/g, " ") : null;
          const start = from(node);
          const last = tokens.at(-1);
          if (words !== null && url.startsWith("attachment://") && ctx.source.slice(start - 5, start) === "!file" && /\\*$/.exec(ctx.source.slice(Math.max(0, start - 40), start - 5))![0].length % 2 === 0 && last !== undefined && "char" in last) {
            tokens.length -= 5;
            atom("file", { href: url, name: words }, marks);
          } else if (words !== null && words !== "" && !node.title && asChip(url, words) && (url.startsWith("mention://") || ctx.chip(url)) && ctx.source[start] === "[") {
            atom("mention", { href: url, label: words }, marks);
          } else if (words === url && !node.title && marks.length === 0 && ctx.chip(url) && ctx.source[start] !== "[" && ctx.source[start] !== "<") {
            // This app's own address, written bare, is drawn as what it names.
            atom("mention", { href: url, label: url }, marks);
          } else if (words === "") {
            put(dedent(ctx, node), plus(mark("raw")), true);
          } else walk(node.children!, plus(mark("link", { href: url, title: node.title ?? "" })));
          break;
        }
        case "html": {
          const picture = imageTag(node.value!);
          if (picture !== null) atom("image", picture, marks);
          else put(dedent(ctx, node), plus(mark("raw")), true);
          break;
        }
        default:
          put(dedent(ctx, node), plus(mark("raw")), true);
      }
    }
  };
  walk(list, []);
  highlight(tokens);
  const out: Node[] = [];
  let run = "";
  let held: readonly Mark[] = [];
  const flush = (): void => {
    if (run !== "") out.push(schema.text(run, held));
    run = "";
  };
  for (const token of tokens) {
    if ("node" in token) {
      flush();
      out.push(token.node);
      continue;
    }
    if (run !== "" && !sameMarks(held, token.marks)) flush();
    held = token.marks;
    run += token.char;
  }
  flush();
  return out;
}

const sameMarks = (a: readonly Mark[], b: readonly Mark[]): boolean => a.length === b.length && a.every((one, at) => one.eq(b[at]!));

/** `==words==`, which the parser leaves as text. */
function highlight(tokens: Token[]): void {
  const sign = (at: number): boolean => {
    const one = tokens[at];
    return one !== undefined && "char" in one && one.char === "=" && !one.literal;
  };
  const pair = (at: number): boolean => sign(at) && sign(at + 1) && !sign(at - 1) && !sign(at + 2);
  const space = (at: number): boolean => {
    const one = tokens[at];
    return one === undefined || ("char" in one ? /\s/.test(one.char) : /Break$/.test(one.node.type.name));
  };
  let open = -1;
  const cut: number[] = [];
  for (let at = 0; at < tokens.length; at += 1) {
    if (!pair(at)) continue;
    if (open >= 0 && at > open + 2 && !space(at - 1)) {
      for (let inner = open + 2; inner < at; inner += 1) {
        const one = tokens[inner]!;
        if ("node" in one) one.node = one.node.mark(mark("highlight").addToSet(one.node.marks));
        else one.marks = mark("highlight").addToSet(one.marks);
      }
      cut.push(open, at);
      open = -1;
      at += 1;
    } else if (!space(at + 2)) open = at;
  }
  for (const at of cut.sort((a, b) => b - a)) tokens.splice(at, 2);
}

/** The top blocks of a text, each with the stretch of the source it came from. */
function read(source: string, chip: (href: string) => boolean): Block[] {
  const { masked, math } = maskMath(source);
  const tree = reader.parse(masked) as unknown as Md;
  return blocks({ source, math, chip }, tree.children ?? []);
}

export function parse(markdown: string, options: CodecOptions = {}): Node {
  // The parser drops a byte order mark, and every position after it would be one short.
  if (markdown.startsWith("\uFEFF")) {
    const doc = parse(markdown.slice(1), options);
    const blank = doc.attrs["blank"] as string;
    return doc.type.create({ ...doc.attrs, lead: `\uFEFF${doc.attrs["lead"] as string}`, blank: blank === "" && (doc.attrs["tail"] !== "" || doc.childCount > 1) ? "" : `\uFEFF${blank}` }, doc.content);
  }
  const chip = options.chip ?? (() => false);
  const spans: Block[] = [];
  let past = 0;
  const gapped = (until: number): void => {
    const between = markdown.slice(past, until);
    // Nothing is lost: what no block claims is kept as written.
    if (/[^\s﻿]/.test(between)) {
      const start = past + between.search(/[^\s﻿]/);
      const end = past + trimmed(between).length;
      spans.push({ node: rawBlock(lf(markdown.slice(start, end))), start, end });
      past = end;
    }
  };
  for (const one of read(markdown, chip)) {
    let { start } = one;
    const line = markdown.lastIndexOf("\n", start - 1) + 1;
    if (/^[ \t]*$/.test(markdown.slice(line, start))) start = line;
    const end = start + trimmed(markdown.slice(start, one.end)).length;
    const before = spans.at(-1);
    if (before !== undefined && start < before.end) {
      before.end = Math.max(before.end, end);
      before.node = rawBlock(lf(markdown.slice(before.start, before.end)));
      past = before.end;
      continue;
    }
    gapped(start);
    spans.push({ node: one.node, start, end });
    past = end;
  }
  gapped(markdown.length);
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const nodes = spans.map((one, at) => {
    const src = markdown.slice(one.start, one.end);
    const gap = markdown.slice(one.end, spans[at + 1]?.start ?? markdown.length);
    return one.node.type.create({ ...one.node.attrs, src, gap, was: canon(one.node), n: at }, one.node.content);
  });
  const attrs = {
    lead: markdown.slice(0, spans[0]?.start ?? 0),
    tail: nodes.length > 0 ? (nodes.at(-1)!.attrs["gap"] as string) : "",
    blank: nodes.length > 0 ? "" : markdown,
    eol,
  };
  return schema.nodes["doc"]!.create(attrs, nodes.length > 0 ? nodes : [make("paragraph", null)]);
}

/* What a block means, for telling a changed one from an untouched one */

type Item = { text: string; marks: readonly Mark[] } | { atom: Node; marks: readonly Mark[] };

const AUTOLINK = /^(?:(?:https?:\/\/|www\.)[^\s<]*[^\s<.,:;"')\]!?*_~=]|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)$/;
const isBreak = (item: Item | undefined): boolean => item !== undefined && "atom" in item && (item.atom.type.name === "softBreak" || item.atom.type.name === "hardBreak");
const isSpace = (item: Item | undefined): boolean => item !== undefined && "text" in item && /\s/.test(item.text) && !has(item, "code") && !has(item, "raw");
const has = (item: Item, name: string): boolean => item.marks.some((one) => one.type.name === name);

/** A textblock as its markdown can say it: no spaces at the ends of lines or of marks, no two breaks in a row. */
export function items(node: Node): Item[] {
  const oneLine = node.type.name !== "paragraph";
  let list: Item[] = [];
  node.forEach((child) => {
    if (child.isText) for (const text of child.text!) list.push(text === "\n" ? { atom: schema.nodes["softBreak"]!.create(), marks: [] } : { text, marks: child.marks });
    else list.push({ atom: child, marks: child.marks });
  });
  if (oneLine) list = list.map((one) => (isBreak(one) ? { text: " ", marks: one.marks } : one));
  const trimmed: Item[] = [];
  for (const one of list) {
    if (isBreak(one)) {
      while (isSpace(trimmed.at(-1))) trimmed.pop();
      if (trimmed.length === 0) continue;
      if (isBreak(trimmed.at(-1))) {
        if ((one as { atom: Node }).atom.type.name === "softBreak") continue;
        if ((trimmed.at(-1) as { atom: Node }).atom.type.name === "softBreak") trimmed.pop();
      }
    } else if (isSpace(one) && (trimmed.length === 0 || isBreak(trimmed.at(-1)))) continue;
    trimmed.push(one);
  }
  while (isSpace(trimmed.at(-1)) || isBreak(trimmed.at(-1))) trimmed.pop();
  // A bare address is a link by itself, so the mark says nothing.
  for (let at = 0; at < trimmed.length; ) {
    const link = trimmed[at]!.marks.find((one) => one.type.name === "link");
    let end = at + 1;
    if (link === undefined) {
      at = end;
      continue;
    }
    while (end < trimmed.length && sameMarks(trimmed[end]!.marks, trimmed[at]!.marks)) end += 1;
    const run = trimmed.slice(at, end);
    const words = run.map((one) => ("text" in one ? one.text : " ")).join("");
    const href = link.attrs["href"] as string;
    const before = trimmed[at - 1];
    const after = trimmed[end];
    const bare =
      !link.attrs["title"] && AUTOLINK.test(words) && (href === words || href === `http://${words}` || href === `mailto:${words}`) &&
      run.every((one) => one.marks.length === run[0]!.marks.length) &&
      (before === undefined || isBreak(before) || ("text" in before && /[\s(*_~]/.test(before.text))) &&
      (after === undefined || isBreak(after) || ("text" in after && /[\s)<]/.test(after.text)));
    if (bare) for (let one = at; one < end; one += 1) trimmed[one] = { ...trimmed[one]!, marks: link.removeFromSet(trimmed[one]!.marks) };
    // A link to a mention in bare words is the mention.
    else if (!link.attrs["title"] && href.startsWith("mention://") && run.every((one) => "text" in one && one.marks.length === run[0]!.marks.length)) {
      trimmed.splice(at, run.length, { atom: schema.nodes["mention"]!.create({ href, label: words }), marks: link.removeFromSet(run[0]!.marks) });
      end = at + 1;
    }
    at = end;
  }
  // Markdown closes no mark after a space: spaces at a mark's ends stand outside it.
  for (const name of ["highlight", "bold", "italic", "strike"]) {
    for (let at = 0; at < trimmed.length; ) {
      if (!has(trimmed[at]!, name)) {
        at += 1;
        continue;
      }
      let end = at;
      while (end < trimmed.length && has(trimmed[end]!, name)) end += 1;
      const bare = (index: number): void => void (trimmed[index] = { ...trimmed[index]!, marks: trimmed[index]!.marks.filter((one) => one.type.name !== name) });
      let first = at;
      let last = end - 1;
      while (first <= last && (isSpace(trimmed[first]) || isBreak(trimmed[first]))) bare(first++);
      while (last >= first && (isSpace(trimmed[last]) || isBreak(trimmed[last]))) bare(last--);
      at = end;
    }
  }
  return trimmed;
}

const CANON = new WeakMap<Node, string>();
const emptyParagraph = (node: Node): boolean => node.type.name === "paragraph" && items(node).length === 0;
const SILENT = new Set(["src", "gap", "was", "n", "tight", "colwidth", "colspan", "rowspan"]);

/** A block's meaning as a string: two blocks with one string are written alike and draw alike. */
export function canon(node: Node): string {
  let found = CANON.get(node);
  if (found !== undefined) return found;
  const attrs = Object.entries(node.attrs).filter(([name]) => !SILENT.has(name));
  let body: string;
  if (node.type.spec.code === true) body = JSON.stringify(node.textContent);
  else if (node.type.name === "toggleSummary") body = JSON.stringify(node.textContent.trim());
  else if (node.inlineContent) {
    let out = "";
    let held = "";
    for (const one of items(node)) {
      const marks = one.marks.filter((each) => each.type.name !== "raw").map((each) => `${each.type.name}${each.attrs["href"] ?? ""}${each.attrs["title"] ?? ""}`).join();
      if (marks !== held) out += `\u0001${(held = marks)}\u0002`;
      out += "text" in one ? one.text : `\u0003${one.atom.type.name}${JSON.stringify(one.atom.attrs)}\u0004`;
    }
    body = out;
  } else {
    let children: Node[] = [];
    node.forEach((child) => void children.push(child));
    const full = children.filter((child) => !emptyParagraph(child));
    if (node.type.name !== "tableRow") children = full.length > 0 ? full : children.slice(0, 1);
    body = `[${children.map(canon).join(",")}]`;
  }
  found = `${node.type.name}${attrs.length > 0 ? JSON.stringify(attrs) : ""}:${body}`;
  CANON.set(node, found);
  return found;
}

/* Writing */

interface How {
  italic: "*" | "_";
  bold: "**" | "__";
  /** Every punctuation mark escaped, for text the light hand did not carry. */
  all: boolean;
  table: boolean;
}

const PLAIN: How = { italic: "*", bold: "**", all: false, table: false };
const WAYS: How[] = [PLAIN, { ...PLAIN, italic: "_" }, { ...PLAIN, bold: "__" }, { ...PLAIN, all: true }, { ...PLAIN, italic: "_", all: true }, { ...PLAIN, bold: "__", all: true }];

const ORDER = ["link", "highlight", "bold", "italic", "strike"];
const PUNCT = /[\p{P}\p{S}]/u;

function escapeText(text: string, how: How, prev: string, next: string): string {
  if (how.all) return text.replace(/[!-/:-@[-`{-~]/g, "\\$&");
  const addresses: [number, number][] = [...text.matchAll(/(?:https?:\/\/|www\.)[^\s<]+/g)].map((one) => [one.index, one.index + one[0].length]);
  let out = "";
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at]!;
    const before = text[at - 1] ?? prev;
    const after = text[at + 1] ?? next;
    let escape = false;
    if (char === "|") escape = how.table;
    else if (addresses.some(([start, end]) => at >= start && at < end)) escape = false;
    else if (char === "\\" || char === "`" || char === "*" || char === "[" || char === "]") escape = true;
    else if (char === "_") escape = !(/[\p{L}\p{N}]/u.test(before) && /[\p{L}\p{N}]/u.test(after));
    else if (char === "<") escape = /[a-z!?/]/i.test(after);
    else if (char === "&") escape = /^&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/i.test(text.slice(at, at + 34));
    else if (char === "~" || char === "=") escape = before === char || after === char;
    else if (char === "!") escape = after === "[";
    out += escape ? `\\${char}` : char;
  }
  return out;
}

/** What a line may not start with, or it would be another kind of block. */
function lineStart(line: string): string {
  if (/^(#{1,6}(\s|$)|>|[-+](\s|$)|```|~~~|\$\$|\||=+\s*$|-[\s-]*$)/.test(line)) return `\\${line}`;
  if (/^[|:-][\s|:-]*$/.test(line)) return `\\${line}`;
  return line.replace(/^(\d{1,9})([.)])(\s|$)/, "$1\\$2$3");
}

/** The starts of a line that open an HTML block, which would cut a paragraph in two. */
const HTML_BLOCK = /^<(?:!--|\?|![A-Za-z]|!\[CDATA\[|(?:script|pre|style|textarea)(?=[\s>]|$)|\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|source|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?=[\s/>]|$))/i;
const LONE_TAG = /^<\/?[A-Za-z][A-Za-z0-9-]*(?:\s+[^<>]*)?\/?>\s*$/;

/** Indented four, a later line stays the paragraph's; the first can only be escaped. */
function htmlStart(line: string, at: number): string {
  if (!line.startsWith("<") || line.startsWith("<img ")) return line;
  if (at > 0) return `    ${line}`;
  return HTML_BLOCK.test(line) || LONE_TAG.test(line) ? `\\${line}` : line;
}

const destination = (url: string): string => {
  if (url !== "" && !/[\s<>()\\]/.test(url)) return url;
  return `<${url.replace(/[<>\\]/g, "\\$&").replace(/\r?\n/g, "")}>`;
};
const titled = (title: string): string => (title === "" ? "" : ` "${title.replace(/["\\]/g, "\\$&")}"`);
const label = (text: string): string => text.replace(/[\\[\]`*_<]/g, "\\$&").replace(/\r?\n/g, " ");

function codeSpan(text: string, table: boolean): string {
  const runs = new Set([...text.matchAll(/`+/g)].map((one) => one[0].length));
  let ticks = 1;
  while (runs.has(ticks)) ticks += 1;
  const inner = table ? text.replaceAll("|", "\\|") : text;
  const pad = text.startsWith("`") || text.endsWith("`") || (text.startsWith(" ") && text.endsWith(" ") && text.trim() !== "") ? " " : "";
  return `${"`".repeat(ticks)}${pad}${inner}${pad}${"`".repeat(ticks)}`;
}

function atom(node: Node, how: How): string {
  const a = node.attrs as Record<string, string> & { width: number | null };
  switch (node.type.name) {
    case "softBreak":
      return "\n";
    case "hardBreak":
      return "\\\n";
    case "mention":
      if (a["label"] === a["href"] && !a["href"]!.startsWith("mention://")) return a["href"]!;
      return `[${label(a["label"]!)}](${destination(a["href"]!)})`;
    case "file":
      return `!file[${label(a["name"]!)}](${destination(a["href"]!)})`;
    default: {
      if (a.width !== null) {
        const extra = a["title"] ? ` title="${escapeHtml(a["title"])}"` : "";
        return `<img src="${escapeHtml(a["src"]!)}" alt="${escapeHtml(a["alt"]!)}"${extra} width="${a.width}">`;
      }
      const written = `![${label(a["alt"]!)}](${destination(a["src"]!)}${titled(a["title"]!)})`;
      return how.table ? written.replaceAll("|", "\\|") : written;
    }
  }
}

interface Piece {
  s: string;
  delim?: "open" | "close";
  /** Text that may carry a character as an entity. */
  text?: boolean;
}

function writeInline(node: Node, how: How): string {
  const list = items(node);
  const pieces: Piece[] = [];
  const open: Mark[] = [];
  const styles = (item: Item): Mark[] => item.marks.filter((one) => ORDER.includes(one.type.name));
  const reach = (start: number, one: Mark): number => {
    let end = start;
    while (end < list.length && one.isInSet(list[end]!.marks)) end += 1;
    return end;
  };
  const sign = (one: Mark): string => (one.type.name === "bold" ? how.bold : one.type.name === "italic" ? how.italic : one.type.name === "strike" ? "~~" : "==");
  const shut = (depth: number): void => {
    while (open.length > depth) {
      const one = open.pop()!;
      if (one.type.name === "link") pieces.push({ s: `](${destination(one.attrs["href"] as string)}${titled(one.attrs["title"] as string)})` });
      else pieces.push({ s: sign(one), delim: "close" });
    }
  };
  for (let at = 0; at < list.length; ) {
    const item = list[at]!;
    const wanted = styles(item);
    let same = 0;
    while (same < open.length && open[same]!.isInSet(wanted)) same += 1;
    shut(same);
    const added = wanted.filter((one) => !one.isInSet(open)).sort((a, b) => reach(at, b) - reach(at, a) || ORDER.indexOf(a.type.name) - ORDER.indexOf(b.type.name));
    for (const one of added) {
      open.push(one);
      pieces.push(one.type.name === "link" ? { s: "[" } : { s: sign(one), delim: "open" });
    }
    if ("atom" in item) {
      const written = atom(item.atom, how);
      // Before a hard break's backslash a bare address would take the backslash into itself.
      const next = list[at + 1];
      pieces.push({ s: written === item.atom.attrs["href"] && next !== undefined && "atom" in next && next.atom.type.name === "hardBreak" ? `[${label(written)}](${destination(written)})` : written });
      at += 1;
      continue;
    }
    const kind = has(item, "code") ? "code" : has(item, "raw") ? "raw" : "plain";
    let end = at;
    let text = "";
    while (end < list.length) {
      const next = list[end]!;
      if (!("text" in next) || !sameMarks(styles(next), wanted) || (has(next, "code") ? "code" : has(next, "raw") ? "raw" : "plain") !== kind) break;
      text += next.text;
      end += 1;
    }
    if (kind === "code") pieces.push({ s: codeSpan(text, how.table) });
    else if (kind === "raw") pieces.push({ s: text });
    else {
      const before = at > 0 ? "a" : "";
      pieces.push({ s: escapeText(text, how, list[at - 1] !== undefined && "text" in list[at - 1]! ? (list[at - 1] as { text: string }).text : before && " ", list[end] !== undefined ? (has(list[end]!, "link") ? "[" : "text" in list[end]! ? (list[end] as { text: string }).text : " ") : ""), text: true });
    }
    at = end;
  }
  shut(0);
  flank(pieces);
  return pieces.map((one) => one.s).join("");
}

const entity = (char: string): string => `&#x${char.codePointAt(0)!.toString(16)};`;
const word = (char: string): boolean => char !== "" && !/\s/u.test(char) && !PUNCT.test(char);

/** `a**"b"**` is not bold: where a delimiter would not flank, the letter beside it is written as an entity. */
function flank(pieces: Piece[]): void {
  for (let at = 0; at < pieces.length; at += 1) {
    const kind = pieces[at]!.delim;
    if (kind === undefined || pieces[at]!.s === "==") continue;
    let first = at;
    let last = at;
    while (pieces[first - 1]?.delim !== undefined) first -= 1;
    while (pieces[last + 1]?.delim !== undefined) last += 1;
    const left = pieces[first - 1];
    const right = pieces[last + 1];
    const prev = /.$/su.exec(left?.s ?? "")?.[0] ?? "";
    const next = /^./su.exec(right?.s ?? "")?.[0] ?? "";
    if (kind === "open" && left?.text === true && word(prev) && PUNCT.test(next)) left.s = left.s.slice(0, -prev.length) + entity(prev);
    if (kind === "close" && right?.text === true && word(next) && PUNCT.test(prev)) right.s = entity(next) + right.s.slice(next.length);
    at = last;
  }
}

const quote = (body: string): string => body.split("\n").map((line) => (line === "" ? ">" : `> ${line}`)).join("\n");

function fenced(text: string, lang: string): string {
  const sign = lang.includes("`") ? "~" : "`";
  let length = 3;
  for (const [, run] of text.matchAll(sign === "`" ? /^ {0,3}(`{3,})/gm : /^ {0,3}(~{3,})/gm)) length = Math.max(length, run!.length + 1);
  const fence = sign.repeat(length);
  return `${fence}${lang}\n${text}${text === "" ? "" : "\n"}${fence}`;
}

const isList = (node: Node): boolean => node.type.name === "bulletList" || node.type.name === "orderedList";

const INTERRUPTS = new Set(["bulletList", "orderedList", "codeBlock", "blockquote", "callout", "heading"]);

/** Whether two blocks of an item may stand with no blank line between them and stay two. */
function touching(before: Node, next: Node): boolean {
  if (before.type.name === "heading" || before.type.name === "codeBlock") return true;
  return before.type.name === "paragraph" && INTERRUPTS.has(next.type.name);
}

/** The blocks inside a quote, an item or a toggle. */
function writeChildren(node: Node, how: How, tight: boolean, skip = 0, apart?: () => void): string {
  let out = "";
  let before: Node | null = null;
  let other = false;
  node.forEach((child, _offset, index) => {
    if (index < skip || emptyParagraph(child)) return;
    other = before !== null && isList(child) && before.type === child.type ? !other : false;
    const text = writeBlock(child, how, { inside: true, other });
    if (text === "") return;
    if (before !== null) {
      const joined = tight && touching(before, child);
      if (!joined) apart?.();
      out += joined ? "\n" : "\n\n";
    }
    out += text;
    before = child;
  });
  return out;
}

/** The marker a list was written with, kept when it is written anew, so that its neighbours stay as they are. */
function markerOf(node: Node): { bullet: string; delimiter: string } {
  const src = (node.attrs["src"] as string | null) ?? "";
  return { bullet: /^[ \t]*([-*+])/.exec(src)?.[1] ?? "-", delimiter: /^[ \t]*\d+([.)])/.exec(src)?.[1] ?? "." };
}

function writeList(node: Node, how: How, other: boolean): string {
  const held = markerOf(node);
  const bullet = other ? (held.bullet === "-" ? "*" : "-") : held.bullet;
  const delimiter = other ? (held.delimiter === "." ? ")" : ".") : held.delimiter;
  const wanted = node.attrs["tight"] === true;
  let tight = wanted;
  const out: string[] = [];
  let number = node.type.name === "orderedList" ? (node.attrs["start"] as number) : 0;
  node.forEach((item) => {
    const marker = node.type.name === "orderedList" ? `${number++}${delimiter}` : bullet;
    const checked = item.attrs["checked"] as boolean | null;
    // A blank line inside one item makes the whole list loose, so it is written loose at once.
    let loose = false;
    let body = writeChildren(item, how, wanted, 0, () => void (loose = true));
    if (checked !== null) {
      const box = checked ? "[x]" : "[ ]";
      const first = item.firstChild!;
      const worded = first.type.name === "paragraph" && !emptyParagraph(first);
      const apart = !worded && ["paragraph", "rawBlock"].includes(item.maybeChild(1)?.type.name ?? "");
      loose ||= apart;
      body = body === "" ? box : worded ? `${box} ${body}` : `${box}${apart ? "\n\n" : "\n"}${body}`;
    }
    tight &&= !loose;
    const indent = " ".repeat(marker.length + 1);
    out.push(body === "" ? marker : `${marker} ${body.split("\n").map((line, at) => (at === 0 || line === "" ? line : indent + line)).join("\n")}`);
  });
  // A list that turns out loose is loose inside its items too.
  if (wanted && !tight) return writeList(node.type.create({ ...node.attrs, tight: false }, node.content), how, other);
  return out.join(tight ? "\n" : "\n\n");
}

function writeBlock(node: Node, how: How, place: { inside?: boolean; other?: boolean } = {}): string {
  switch (node.type.name) {
    case "paragraph":
      return writeInline(node, how).split("\n").map((line, at) => htmlStart(lineStart(line), at)).join("\n");
    case "heading": {
      const text = writeInline(node, how).replace(/(^|\s)(#+)$/, "$1\\$2");
      return `${"#".repeat(node.attrs["level"] as number)}${text === "" ? "" : ` ${text}`}`;
    }
    case "blockquote":
      return quote(writeChildren(node, how, false));
    case "callout": {
      const head = `[!${(node.attrs["kind"] as string).toUpperCase()}]`;
      const body = writeChildren(node, how, false);
      const first = node.children.find((child) => !emptyParagraph(child));
      return quote(body === "" ? head : first?.type.name === "paragraph" && !body.startsWith("<") ? `${head}\n${body}` : `${head}\n\n${body}`);
    }
    case "toggle": {
      const body = writeChildren(node, how, false, 1);
      const summary = escapeHtml(node.firstChild!.textContent.replace(/\n/g, " ").trim());
      return `<details${node.attrs["open"] ? " open" : ""}>\n<summary>${summary}</summary>\n\n${body}${body === "" ? "" : "\n\n"}</details>`;
    }
    case "codeBlock":
      return fenced(lf(node.textContent), node.attrs["lang"] as string);
    case "mathBlock": {
      const text = lf(node.textContent).replace(/^\$\$(?=[ \t]*$)/gm, "$ $");
      return `$$\n${text}${text === "" ? "" : "\n"}$$`;
    }
    case "rawBlock":
      return trimmed(lf(node.textContent).replace(/^\n+/, ""));
    case "horizontalRule":
      return place.inside === true ? "___" : "---";
    case "bulletList":
    case "orderedList":
      return writeList(node, how, place.other === true);
    case "table": {
      const rows: string[][] = [];
      node.forEach((row) => {
        const cells: string[] = [];
        row.forEach((cell) => cells.push(writeInline(cell, { ...how, table: true })));
        rows.push(cells);
      });
      const width = Math.max(1, ...rows.map((row) => row.length));
      const line = (cells: string[]): string => `| ${Array.from({ length: width }, (_, x) => cells[x] ?? "").join(" | ")} |`;
      const rule = Array.from({ length: width }, (_, x) => {
        const align = node.firstChild!.maybeChild(x)?.attrs["align"] as string | null | undefined;
        return align === "left" ? ":--" : align === "right" ? "--:" : align === "center" ? ":-:" : "---";
      });
      return [line(rows[0] ?? []), line(rule), ...rows.slice(1).map(line)].join("\n");
    }
    default:
      return "";
  }
}

const same = (markdown: string, nodes: readonly Node[], chip: (href: string) => boolean): boolean => {
  const found = read(markdown, chip);
  return found.length === nodes.length && found.every((one, at) => canon(one.node) === canon(nodes[at]!));
};

const WRITTEN = new WeakMap<Node, Map<string, string>>();
const ESCAPES = /(\\([!-/:-@[-`{-~]))(?:\\\2)*/g;

/** Takes off each escape the block reads the same without. */
function lighten(text: string, node: Node, chip: (href: string) => boolean, defined: boolean): string {
  // With a definition elsewhere a bare bracket is a link, which this block alone cannot show.
  const bare = (run: string): string => (defined && /[[\]]/.test(run) ? run : run.replace(/\\(.)/g, "$1"));
  // `$$` opening a line pairs with one in a later block.
  const paired = (at: number, run: string, whole: string): boolean => run.startsWith("\\$") && (at === 0 || whole[at - 1] === "\n");
  const all = text.replace(ESCAPES, (run, _one, _char, at: number, whole: string) => (paired(at, run, whole) ? run : bare(run)));
  if (all === text) return text;
  if (same(all, [node], chip)) return all;
  let out = text;
  let tried = 0;
  for (const found of [...text.matchAll(ESCAPES)].reverse()) {
    if ((tried += 1) > 48) break;
    if (paired(found.index, found[0], out)) continue;
    const next = out.slice(0, found.index) + bare(found[0]) + out.slice(found.index + found[0].length);
    if (next !== out && same(next, [node], chip)) out = next;
  }
  return out;
}

/** A changed block written anew, checked by reading it back; a heavier hand is tried until it means the same. */
function anew(node: Node, other: boolean, chip: (href: string) => boolean, defined: boolean): string {
  let held = WRITTEN.get(node);
  if (held === undefined) WRITTEN.set(node, (held = new Map()));
  const slot = `${other}${defined}`;
  let found = held.get(slot);
  if (found !== undefined) return found;
  found = writeBlock(node, PLAIN, { other });
  if (node.type.name !== "rawBlock") {
    let right = same(found, [node], chip);
    for (let at = 1; !right && at < WAYS.length; at += 1) {
      const next = writeBlock(node, WAYS[at]!, { other });
      if ((right = same(next, [node], chip))) found = next;
    }
    if (right && node.type.name !== "codeBlock" && node.type.name !== "mathBlock") found = lighten(found, node, chip, defined);
  }
  held.set(slot, found);
  return found;
}

interface Out {
  node: Node;
  text: string;
  kept: boolean;
}

const JOINED = new Map<string, boolean>();

function parted(a: Out, b: Out, separator: string, chip: (href: string) => boolean): boolean {
  const key = `${canon(a.node)}\u0000${canon(b.node)}\u0000${a.text}\u0000${separator}\u0000${b.text}`;
  let found = JOINED.get(key);
  if (found === undefined) {
    if (JOINED.size > 2000) JOINED.clear();
    JOINED.set(key, (found = same(a.text + separator + b.text, [a.node, b.node], chip)));
  }
  return found;
}

export function write(doc: Node, options: CodecOptions = {}): string {
  const chip = options.chip ?? (() => false);
  const eol = doc.attrs["eol"] as string;
  const native = (text: string): string => (eol === "\n" ? text : text.replace(/\r?\n/g, eol));
  const out: Out[] = [];
  let defined = false;
  doc.descendants((node) => void (defined ||= node.type.name === "rawBlock" && /^\s{0,3}\[[^\]]+\]:/m.test(node.textContent)));
  doc.forEach((node) => {
    const src = node.attrs["src"] as string | null;
    if (src !== null && canon(node) === node.attrs["was"]) return void out.push({ node, text: src, kept: true });
    if (emptyParagraph(node)) return;
    const text = native(anew(node, false, chip, defined));
    if (text !== "") out.push({ node, text, kept: false });
  });
  if (out.length === 0) return doc.attrs["blank"] as string;
  const gaps: string[] = [];
  for (let at = 0; at + 1 < out.length; at += 1) {
    const a = out[at]!;
    const b = out[at + 1]!;
    const gap = a.node.attrs["gap"] as string | null;
    const neighbours = a.kept && b.kept && (b.node.attrs["n"] as number) === (a.node.attrs["n"] as number) + 1;
    if (neighbours) {
      gaps.push(gap!);
      continue;
    }
    const blank = gap !== null && /\n[^\n]*\n/.test(gap) ? gap : eol + eol;
    if (!parted(a, b, blank, chip)) separate(a, b, blank, chip, (node, other) => native(anew(node, other, chip, defined)));
    gaps.push(blank);
  }
  const tail = doc.attrs["tail"] as string;
  return (doc.attrs["lead"] as string) + out.map((one, at) => one.text + (gaps[at] ?? tail)).join("");
}

/** Two blocks that would run into one: the second takes the other marker, or either is written anew. */
function separate(a: Out, b: Out, blank: string, chip: (href: string) => boolean, rewritten: (node: Node, other: boolean) => string): void {
  const held = [a.text, b.text] as const;
  const firsts = [a.text, rewritten(a.node, false)];
  const seconds = [b.text, rewritten(b.node, false), ...(isList(b.node) ? [rewritten(b.node, true)] : [])];
  for (const first of firsts) {
    for (const second of seconds) {
      a.text = first;
      b.text = second;
      if (parted(a, b, blank, chip)) {
        b.kept &&= second === held[1];
        return;
      }
    }
  }
  [a.text, b.text] = held;
}
