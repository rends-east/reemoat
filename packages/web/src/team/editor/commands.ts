import type { Editor } from "@tiptap/core";
import { Fragment, type Node } from "@tiptap/pm/model";
import { liftListItem, sinkListItem, splitListItem } from "@tiptap/pm/schema-list";
import { NodeSelection, Selection, TextSelection, type Command, type EditorState, type Transaction } from "@tiptap/pm/state";
import { canJoin } from "@tiptap/pm/transform";
import { closeHistory } from "@tiptap/pm/history";

export type Kind =
  | "text" | "h1" | "h2" | "h3" | "bullet" | "ordered" | "task" | "quote" | "callout" | "toggle" | "code" | "diagram" | "math" | "table" | "divider";

export function topAt(doc: Node, pos: number): { node: Node; start: number; index: number } {
  const $pos = doc.resolve(Math.min(Math.max(pos, 0), doc.content.size));
  const index = Math.min($pos.index(0), doc.childCount - 1);
  let start = 0;
  for (let at = 0; at < index; at += 1) start += doc.child(at).nodeSize;
  return { node: doc.child(index), start, index };
}

function lines(node: Node): Fragment[] {
  if (node.isTextblock) return [node.content];
  const out: Fragment[] = [];
  node.forEach((child) => void out.push(...lines(child)));
  return out;
}

const LIST: Partial<Record<Kind, string>> = { bullet: "bulletList", ordered: "orderedList", task: "bulletList" };

export function kindOf(node: Node): Kind | null {
  switch (node.type.name) {
    case "paragraph":
      return "text";
    case "heading":
      return node.attrs["level"] === 1 ? "h1" : node.attrs["level"] === 2 ? "h2" : node.attrs["level"] === 3 ? "h3" : null;
    case "bulletList":
      return node.firstChild?.attrs["checked"] === null ? "bullet" : "task";
    case "orderedList":
      return "ordered";
    case "blockquote":
      return "quote";
    case "callout":
      return "callout";
    case "toggle":
      return "toggle";
    case "codeBlock":
      return node.attrs["lang"] === "mermaid" ? "diagram" : "code";
    default:
      return null;
  }
}

export function reshape(state: EditorState, blocks: readonly Node[], kind: Kind): Node[] {
  const { schema } = state;
  const make = (name: string, attrs: Record<string, unknown> | null, content?: Fragment | Node | readonly Node[]): Node => schema.nodes[name]!.createChecked(attrs, content);
  const inline = blocks.flatMap(lines);
  const paragraph = (content: Fragment): Node => make("paragraph", null, content);
  const plain = (content: Fragment): string => content.textBetween(0, content.size, "\n", (leaf) => String(leaf.attrs["label"] ?? leaf.attrs["name"] ?? "\n"));
  const text = (words: string): Node[] => (words === "" ? [] : [schema.text(words)]);
  const unwrapped = blocks.flatMap((one) => (["blockquote", "callout", "toggle"].includes(one.type.name) ? one.children.filter((child) => child.type.name !== "toggleSummary") : [one]));
  switch (kind) {
    case "text":
      return inline.map(paragraph);
    case "h1":
    case "h2":
    case "h3":
      return inline.map((content) => make("heading", { level: Number(kind[1]) }, content));
    case "bullet":
    case "ordered":
    case "task": {
      const items = blocks.flatMap((one) => (one.type.name === "bulletList" || one.type.name === "orderedList" ? one.children.map((item) => item.content) : lines(one).map((content) => Fragment.from(paragraph(content)))));
      return [make(LIST[kind]!, null, items.map((content) => make("listItem", { checked: kind === "task" ? false : null }, content)))];
    }
    case "quote":
      return [make("blockquote", null, unwrapped)];
    case "callout":
      return [make("callout", { kind: "note" }, unwrapped)];
    case "toggle": {
      const [first, ...rest] = inline;
      const body = rest.map(paragraph);
      return [make("toggle", { open: false }, [make("toggleSummary", null, text(first === undefined ? "" : plain(first))), ...(body.length > 0 ? body : [make("paragraph", null)])])];
    }
    case "code":
    case "diagram":
      return [make("codeBlock", { lang: kind === "diagram" ? "mermaid" : "" }, text(inline.map(plain).join("\n")))];
    case "math":
      return [make("mathBlock", null, text(inline.map(plain).join("\n")))];
    case "table": {
      const row = (head: boolean, first?: Fragment): Node =>
        make("tableRow", null, [0, 1, 2].map((x) => make(head ? "tableHeader" : "tableCell", null, x === 0 ? first : undefined)));
      return [make("table", null, [row(true, inline[0]), row(false, inline[1]), row(false, inline[2])]), ...inline.slice(3).map(paragraph)];
    }
    case "divider":
      return [...inline.filter((one) => one.size > 0).map(paragraph), make("horizontalRule", null)];
  }
}

function caretAt(tr: Transaction, pos: number): Transaction {
  return tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(pos, tr.doc.content.size)), 1)).scrollIntoView();
}

export function turnInto(kind: Kind): Command {
  return (state, dispatch) => {
    const first = topAt(state.doc, state.selection.from);
    const last = topAt(state.doc, state.selection.to);
    const blocks: Node[] = [];
    for (let at = first.index; at <= last.index; at += 1) blocks.push(state.doc.child(at));
    let next: Node[];
    try {
      next = reshape(state, blocks, kind);
    } catch {
      return false;
    }
    if (next.length === 0) return false;
    if (dispatch !== undefined) {
      const end = last.start + last.node.nodeSize;
      const tr = state.tr.replaceWith(first.start, end, next);
      if ((kind === "divider" || kind === "table") && first.start + Fragment.from(next).size >= tr.doc.content.size) tr.insert(tr.doc.content.size, state.schema.nodes["paragraph"]!.create());
      dispatch(caretAt(tr, kind === "divider" ? first.start + Fragment.from(next).size : first.start + 1));
    }
    return true;
  };
}

export function moveBlock(index: number, to: number): Command {
  return (state, dispatch) => {
    if (index === to || index + 1 === to || to < 0 || to > state.doc.childCount) return false;
    const { node, start } = blockAt(state.doc, index);
    const tr = state.tr.delete(start, start + node.nodeSize);
    const target = to > index ? to - 1 : to;
    let at = 0;
    for (let i = 0; i < target; i += 1) at += tr.doc.child(i).nodeSize;
    tr.insert(at, node);
    const offset = state.selection.from - start;
    if (offset > 0 && offset < node.nodeSize) tr.setSelection(TextSelection.near(tr.doc.resolve(at + offset), 1));
    dispatch?.(tr.scrollIntoView());
    return true;
  };
}

export function blockAt(doc: Node, index: number): { node: Node; start: number } {
  let start = 0;
  for (let at = 0; at < index; at += 1) start += doc.child(at).nodeSize;
  return { node: doc.child(index), start };
}

export function nudge(by: -1 | 1): Command {
  return (state, dispatch) => {
    const { $from } = state.selection;
    for (let depth = $from.depth; depth > 0; depth -= 1) {
      if ($from.node(depth).type.name !== "listItem") continue;
      const list = $from.node(depth - 1);
      const index = $from.index(depth - 1);
      const other = index + by;
      if (other < 0 || other >= list.childCount) break;
      const start = $from.before(depth);
      const item = $from.node(depth);
      const neighbour = list.child(other);
      const tr = state.tr.delete(start, start + item.nodeSize);
      const at = by < 0 ? start - neighbour.nodeSize : start + neighbour.nodeSize;
      tr.insert(at, item);
      tr.setSelection(TextSelection.near(tr.doc.resolve(at + (state.selection.from - start)), 1));
      dispatch?.(tr.scrollIntoView());
      return true;
    }
    const { index } = topAt(state.doc, $from.pos);
    moveBlock(index, by < 0 ? index - 1 : index + 2)(state, dispatch);
    return true;
  };
}

export function insertBlocks(state: EditorState, blocks: readonly Node[]): Transaction {
  const { $from } = state.selection;
  const empty = $from.parent.type.name === "paragraph" && $from.parent.content.size === 0;
  const depth = empty ? $from.depth : Math.min($from.depth, 1);
  const from = empty ? $from.before(depth) : depth === 0 ? $from.pos : $from.after(depth);
  const to = empty ? $from.after(depth) : from;
  const tr = state.tr.replaceWith(from, to, blocks as Node[]);
  const size = Fragment.from(blocks as Node[]).size;
  if (from + size >= tr.doc.content.size && !blocks.at(-1)!.isTextblock) tr.insert(tr.doc.content.size, state.schema.nodes["paragraph"]!.create());
  if (blocks[0]!.isAtom) return tr.setSelection(NodeSelection.create(tr.doc, from)).scrollIntoView();
  return caretAt(tr, from + (blocks[0]!.type.name === "horizontalRule" ? size : 1));
}

export function slash(editor: Editor, range: { from: number; to: number }, kind: Kind): void {
  const { view } = editor;
  view.dispatch(view.state.tr.delete(range.from, range.to));
  const state = view.state;
  const { $from } = state.selection;
  const here = $from.parent;
  const top = $from.depth === 1;
  if (kind === "divider" || kind === "table" || kind === "math" || kind === "diagram" || kind === "code") {
    if (here.content.size === 0 || kind === "divider" || kind === "table") {
      view.dispatch(insertBlocks(state, reshape(state, [state.schema.nodes["paragraph"]!.create()], kind)));
    } else turnInto(kind)(state, view.dispatch);
  } else if (top) turnInto(kind)(state, view.dispatch);
  else if (kind === "text" || kind === "h1" || kind === "h2" || kind === "h3") {
    const type = state.schema.nodes[kind === "text" ? "paragraph" : "heading"]!;
    view.dispatch(state.tr.setBlockType($from.pos, $from.pos, type, kind === "text" ? null : { level: Number(kind[1]) }));
  } else view.dispatch(insertBlocks(state, reshape(state, [state.schema.nodes["paragraph"]!.create(null, here.content)], kind)));
  view.focus();
}

export function toggleList(kind: "bullet" | "ordered" | "task"): Command {
  return (state, dispatch, view) => {
    const top = topAt(state.doc, state.selection.from);
    if (kindOf(top.node) === kind) return turnInto("text")(state, dispatch, view);
    return turnInto(kind)(state, dispatch, view);
  };
}

export function joinLists(tr: Transaction, pos: number): Transaction {
  const $pos = tr.doc.resolve(pos);
  const before = $pos.nodeBefore;
  const after = $pos.nodeAfter;
  if (before !== null && after !== null && before.type === after.type && /List$/.test(before.type.name) && canJoin(tr.doc, pos)) tr.join(pos);
  return tr;
}

export function inItem(state: EditorState): { node: Node; pos: number } | null {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) if ($from.node(depth).type.name === "listItem") return { node: $from.node(depth), pos: $from.before(depth) };
  return null;
}

export const enterItem: Command = (state, dispatch, view) => {
  const item = inItem(state);
  const type = state.schema.nodes["listItem"]!;
  if (item === null) return false;
  if (state.selection.$from.parent.content.size === 0 && item.node.childCount === 1) return liftListItem(type)(state, dispatch, view);
  return splitListItem(type, item.node.attrs["checked"] === null ? { checked: null } : { checked: false })(state, dispatch, view);
};

export const sinkItem: Command = (state, dispatch) => sinkListItem(state.schema.nodes["listItem"]!)(state, dispatch);
export const liftItem: Command = (state, dispatch) => liftListItem(state.schema.nodes["listItem"]!)(state, dispatch);
export const duplicateBlock = (index: number): Command => (state, dispatch) => {
  const { node, start } = blockAt(state.doc, index);
  dispatch?.(caretAt(state.tr.insert(start + node.nodeSize, node), start + node.nodeSize + 1));
  return true;
};

export const removeBlock = (index: number): Command => (state, dispatch) => {
  const { node, start } = blockAt(state.doc, index);
  const tr = state.doc.childCount === 1 ? state.tr.replaceWith(0, state.doc.content.size, state.schema.nodes["paragraph"]!.create()) : state.tr.delete(start, start + node.nodeSize);
  dispatch?.(tr.scrollIntoView());
  return true;
};

export function caretKind(state: EditorState): Kind | null {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const { type } = $from.node(depth);
    if (type.name === "bulletList" || type.name === "orderedList") return kindOf($from.node(depth));
    if (type.name === "table") return "table";
  }
  const { node } = topAt(state.doc, $from.pos);
  return kindOf(node);
}

export function addBlock(kind: Kind, caret: boolean): Command {
  return (state, dispatch) => {
    const { selection, schema, doc } = state;
    const $to = caret ? selection.$to : Selection.atEnd(doc).$to;
    const end = caret ? (selection.empty ? selection.from : selection.to - 1) : doc.content.size;
    const top = topAt(doc, end);
    if (caret && LIST[kind] !== undefined) {
      for (let depth = $to.depth; depth > 1; depth -= 1) {
        const item = $to.node(depth);
        if (item.type.name !== "listItem" || kindOf($to.node(depth - 1)) !== kind) continue;
        if (item.textContent === "" && item.childCount === 1) return true;
        const at = $to.after(depth);
        const next = schema.nodes["listItem"]!.create({ checked: kind === "task" ? false : null }, schema.nodes["paragraph"]!.create());
        dispatch?.(caretAt(closeHistory(state.tr.insert(at, next)), at + 2));
        return true;
      }
    }
    const empty = top.node.type.name === "paragraph" && top.node.content.size === 0;
    const blocks = reshape(state, [schema.nodes["paragraph"]!.create()], kind);
    const from = empty ? top.start : top.start + top.node.nodeSize;
    const tr = state.tr.replaceWith(from, top.start + top.node.nodeSize, blocks);
    const size = Fragment.from(blocks).size;
    const after = tr.doc.nodeAt(from + size);
    const free = after?.type.name === "paragraph" && after.content.size === 0;
    if ((kind === "divider" && !free) || (kind === "table" && after === null)) tr.insert(from + size, schema.nodes["paragraph"]!.create());
    dispatch?.(caretAt(closeHistory(tr), kind === "divider" ? from + size : from + 1));
    return true;
  };
}
