/** A new text from elsewhere, put in as the fewest block replacements; none of it is the person's to undo. */
import type { Editor } from "@tiptap/core";
import { Fragment, type Node } from "@tiptap/pm/model";
import { canon } from "./codec.js";

/** The pairs of equal blocks, in order: the longest there is. */
function kept(a: readonly string[], b: readonly string[]): [number, number][] {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);
  const out: [number, number][] = Array.from({ length: head }, (_, i) => [i, i]);
  // Past this the table would be too large; the whole middle is replaced.
  if (x.length * y.length <= 4_000_000) {
    const length = Array.from({ length: x.length + 1 }, () => new Int32Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i -= 1) for (let j = y.length - 1; j >= 0; j -= 1) length[i]![j] = x[i] === y[j] ? length[i + 1]![j + 1]! + 1 : Math.max(length[i + 1]![j]!, length[i]![j + 1]!);
    for (let i = 0, j = 0; i < x.length && j < y.length; ) {
      if (x[i] === y[j]) out.push([head + i++, head + j++]);
      else if (length[i + 1]![j]! >= length[i]![j + 1]!) i += 1;
      else j += 1;
    }
  }
  for (let i = tail; i > 0; i -= 1) out.push([a.length - i, b.length - i]);
  return out;
}

/** As the Markdown keeps it: the space being typed at a line's end is not written, so it is no difference. */
function settled(node: Node): Node {
  // In code a space at the end is a letter like any other.
  if (node.type.spec.code === true) return node;
  if (!node.isTextblock) {
    if (node.childCount === 0) return node;
    const inner: Node[] = [];
    node.forEach((child) => inner.push(settled(child)));
    return node.copy(Fragment.fromArray(inner));
  }
  const tail = node.lastChild?.isText === true ? node.lastChild.text!.length - node.lastChild.text!.trimEnd().length : 0;
  return tail === 0 ? node : node.copy(node.content.cut(0, node.content.size - tail));
}

export function bring(editor: Editor, json: unknown): void {
  const { state, view } = editor;
  const next = state.schema.nodeFromJSON(json);
  const all: Node[] = [];
  const fresh: Node[] = [];
  state.doc.forEach((node) => all.push(node));
  next.forEach((node) => fresh.push(node));
  const starts: number[] = [];
  all.reduce((at, node) => (starts.push(at), at + node.nodeSize), 0);
  // The new line a person has just opened holds no words yet, so the Markdown has none of it: it stays.
  const caret = state.selection.$head.index(0);
  // A text emptied, as after a send, keeps none: the box would stand two lines high.
  const emptied = fresh.length === 1 && fresh[0]!.type.name === "paragraph" && fresh[0]!.content.size === 0;
  const open = !emptied && all[caret]?.type.name === "paragraph" && all[caret].content.size === 0 ? caret : -1;
  const old = all.map((_node, index) => index).filter((index) => index !== open);
  const pairs = kept(old.map((index) => canon(index === caret ? settled(all[index]!) : all[index]!)), fresh.map(canon));

  const tr = state.tr;
  const end = (index: number): number => starts[index]! + all[index]!.nodeSize;
  // From the end, so that the positions before stay true.
  let after: [number, number] = [old.length, fresh.length];
  for (let at = pairs.length - 1; at >= -1; at -= 1) {
    const [i, j] = at < 0 ? [-1, -1] : pairs[at]!;
    const gone = old.slice(i + 1, after[0]);
    const came = fresh.slice(j + 1, after[1]);
    after = [i, j];
    if (gone.length === 1 && came.length === 1 && all[gone[0]!]!.type === came[0]!.type && !came[0]!.isLeaf) {
      narrow(gone[0]!, came[0]!);
    } else if (gone.length > 0) {
      // Around the open line rather than over it.
      const rest = gone.filter((index) => open >= 0 && gone[0]! < open && index > open);
      const first = gone.slice(0, gone.length - rest.length);
      if (rest.length > 0) tr.delete(starts[rest[0]!]!, end(rest.at(-1)!));
      tr.replaceWith(starts[first[0]!]!, end(first.at(-1)!), came);
    } else if (came.length > 0) {
      tr.insert(i < 0 ? 0 : end(old[i]!), came);
    }
  }
  /** Inside one block only what differs is replaced, so a caret in it stays by its words. */
  function narrow(index: number, to: Node): void {
    const from = all[index]!;
    const inner = starts[index]! + 1;
    const start = from.content.findDiffStart(to.content);
    if (start === null) return;
    let { a, b } = from.content.findDiffEnd(to.content)!;
    const overlap = start - Math.min(a, b);
    if (overlap > 0) {
      a += overlap;
      b += overlap;
    }
    tr.replace(inner + start, inner + a, to.slice(start, b));
  }
  // The remembered source travels with the block it was read from.
  const held = open < 0 ? -1 : tr.mapping.map(starts[open]!);
  let pos = 0;
  let read = 0;
  for (let at = 0; at < tr.doc.childCount; at += 1) {
    const have = tr.doc.child(at);
    if (pos !== held) {
      const want = fresh[read++];
      if (want !== undefined && !have.sameMarkup(want) && have.type === want.type) tr.setNodeMarkup(pos, undefined, want.attrs);
    }
    pos += tr.doc.child(at).nodeSize;
  }
  for (const [name, value] of Object.entries(next.attrs)) if (state.doc.attrs[name] !== value) tr.setDocAttribute(name, value);
  view.dispatch(tr.setMeta("addToHistory", false).setMeta("outside", true));
}
