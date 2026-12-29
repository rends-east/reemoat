/** The document's words as they are read, and where each stands: what discussions are anchored in. No React, no DOM. */
import type { Node } from "@tiptap/pm/model";
import { anchor } from "../docs/model.js";

export interface Read {
  text: string;
  /** The stretch of the document each character stands for. */
  from: number[];
  to: number[];
}

export function readText(doc: Node): Read {
  let text = "";
  const from: number[] = [];
  const to: number[] = [];
  const add = (words: string, start: number, size: number, each: boolean): void => {
    for (let at = 0; at < words.length; at += 1) {
      from.push(each ? start + at : start);
      to.push(each ? start + at + 1 : start + size);
    }
    text += words;
  };
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (text !== "") add("\n", pos, 1, false);
    node.forEach((child, offset) => {
      const at = pos + 1 + offset;
      if (child.isText) add(child.text!, at, child.nodeSize, true);
      else if (child.type.name === "softBreak" || child.type.name === "hardBreak") add(" ", at, 1, false);
      else add(String(child.attrs["label"] ?? child.attrs["name"] ?? ""), at, 1, false);
    });
    return false;
  });
  return { text, from, to };
}

export interface Passage {
  quote: string;
  prefix: string;
  suffix: string;
}

const shared = (a: string, b: string, fromEnd: boolean): number => {
  let n = 0;
  while (n < a.length && n < b.length && (fromEnd ? a[a.length - 1 - n] === b[b.length - 1 - n] : a[n] === b[n])) n += 1;
  return n;
};

function asRead(text: string, quote: string, prefix: string, suffix: string): { start: number; end: number } | null {
  if (quote === "") return null;
  let best: { start: number; score: number } | null = null;
  for (let start = text.indexOf(quote); start >= 0; start = text.indexOf(quote, start + 1)) {
    const score = shared(text.slice(0, start), prefix, true) + shared(text.slice(start + quote.length), suffix, false);
    if (best === null || score > best.score) best = { start, score };
  }
  return best === null ? null : { start: best.start, end: best.start + quote.length };
}

/** Where a discussion's words stand now; a quote taken from the Markdown is found without its signs. */
export function locate(read: Read, { quote, prefix, suffix }: Passage): { from: number; to: number } | null {
  // What `passageAt` took is read already: stripped of signs again, `fn[a](b)` in a code block would be lost.
  const found = asRead(read.text, quote, prefix, suffix) ?? anchor(read.text, quote, prefix, suffix) ?? anchor(read.text, quote.replace(/\[![A-Z]+\]|==|\|/g, " "), prefix, suffix);
  return found === null ? null : { from: read.from[found.start]!, to: read.to[found.end - 1]! };
}

export function passageAt(read: Read, from: number, to: number): Passage | null {
  let start = read.from.findIndex((_at, index) => read.to[index]! > from);
  if (start < 0) return null;
  let end = start;
  while (end < read.text.length && read.from[end]! < to) end += 1;
  while (start < end && /\s/.test(read.text[start]!)) start += 1;
  while (end > start && /\s/.test(read.text[end - 1]!)) end -= 1;
  if (start === end) return null;
  return { quote: read.text.slice(start, end), prefix: read.text.slice(Math.max(0, start - 64), start), suffix: read.text.slice(end, end + 64) };
}

export function headingsOf(doc: Node): { pos: number; level: number; text: string; slug: string }[] {
  const out: { pos: number; level: number; text: string; slug: string }[] = [];
  const seen = new Map<string, number>();
  doc.forEach((node, pos) => {
    if (node.type.name !== "heading") return;
    const text = node.textBetween(0, node.content.size, " ", (leaf) => String(leaf.attrs["label"] ?? " ")).trim();
    if (text === "") return;
    const base = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "part";
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    out.push({ pos, level: node.attrs["level"] as number, text, slug: count === 0 ? base : `${base}-${count}` });
  });
  return out;
}
