/** Writing: marks typed, the keys, what is drawn over the text and what goes to and from the clipboard. */
import { Extension } from "@tiptap/core";
import { chainCommands, exitCode, newlineInCode, setBlockType, toggleMark, joinTextblockBackward } from "@tiptap/pm/commands";
import { dropCursor } from "@tiptap/pm/dropcursor";
import { gapCursor } from "@tiptap/pm/gapcursor";
import { history, redo, undo } from "@tiptap/pm/history";
import { InputRule, inputRules, undoInputRule } from "@tiptap/pm/inputrules";
import { keymap } from "@tiptap/pm/keymap";
import { Fragment, Slice, type Mark, type MarkType, type Node, type Schema } from "@tiptap/pm/model";
import { Plugin, PluginKey, Selection, TextSelection, type Command, type EditorState } from "@tiptap/pm/state";
import { goToNextCell, isInTable, tableEditing } from "@tiptap/pm/tables";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { asTyped } from "../plainLine.js";
import { parse, write, type CodecOptions } from "./codec.js";
import { enterItem, inItem, joinLists, liftItem, nudge, sinkItem, turnInto } from "./commands.js";
import { locate, readText, type Passage } from "./textView.js";

/* Marks typed */

function markRule(pattern: RegExp, type: MarkType): InputRule {
  return new InputRule(pattern, (state, match, start, end) => {
    const whole = match[1]!;
    const words = match[2]!;
    const from = start + match[0].indexOf(whole);
    const sign = whole.indexOf(words);
    if (state.doc.resolve(from).parent.type.spec.code === true || state.doc.rangeHasMark(from, end, state.schema.marks["code"]!)) return null;
    const tr = state.tr;
    // What closes the mark first, so that the earlier positions hold.
    tr.delete(from + sign + words.length, end);
    tr.delete(from, from + sign);
    return tr.addMark(from, from + words.length, type.create()).removeStoredMark(type);
  });
}

/** `[words](address)` typed out is that link; an address of this app's own, the mention it would be read as. */
function linkRule(schema: Schema): InputRule {
  return new InputRule(/(?<![!\\])\[([^[\]\n]+)\]\(((?:https?:\/\/|mailto:|mention:\/\/|#\/)[^\s()]*)\)$/, (state, match, start, end) => {
    const [, words, href] = match;
    if (state.doc.resolve(start).parent.type.spec.code === true || state.doc.rangeHasMark(start, end, state.schema.marks["code"]!)) return null;
    if (href!.startsWith("mention://")) return state.tr.replaceWith(start, end, schema.nodes["mention"]!.create({ href, label: words }));
    return state.tr.replaceWith(start, end, schema.text(words!, [schema.marks["link"]!.create({ href })])).removeStoredMark(schema.marks["link"]!);
  });
}

/** Shift+Enter breaks a line inside one block, so a block's mark typed after the break starts that block. */
function afterBreakRule(): InputRule {
  return new InputRule(/\ufffc([-*+]|1\.|>)\s$/, (state, match, start, end) => {
    if (state.doc.nodeAt(start)?.type.name !== "hardBreak") return null;
    const tr = state.tr.delete(start, end).split(start);
    const kind = match[1] === ">" ? "quote" : match[1] === "1." ? "ordered" : "bullet";
    let out = tr;
    turnInto(kind)(state.apply(tr), (next) => next.steps.forEach((step) => (out = out.step(step))));
    return out;
  });
}

function blockRule(pattern: RegExp, run: (state: EditorState, match: RegExpMatchArray, start: number, end: number) => ReturnType<InputRule["handler" & keyof InputRule]> | EditorState["tr"] | null): InputRule {
  return new InputRule(pattern, (state, match, start, end) => {
    const $from = state.doc.resolve(start);
    if ($from.parent.type.name !== "paragraph" || start !== $from.start()) return null;
    return run(state, match, start, end) as EditorState["tr"] | null;
  });
}

function rules(schema: Schema): InputRule[] {
  const node = (name: string) => schema.nodes[name]!;
  const wrapped = (state: EditorState, start: number, end: number, list: string, attrs: Record<string, unknown> | null, checked: boolean | null): EditorState["tr"] | null => {
    const tr = state.tr.delete(start, end);
    const $at = tr.doc.resolve(start);
    if ($at.depth > 1 && $at.node(-1).type.name === "listItem") return checked === null ? null : tr.setNodeMarkup($at.before(-1), undefined, { checked });
    const item = node("listItem").create({ checked }, node("paragraph").create(null, $at.parent.content));
    const from = $at.before();
    tr.replaceWith(from, $at.after(), node(list).create(attrs, item));
    tr.setSelection(TextSelection.create(tr.doc, from + 3));
    return joinLists(tr, from);
  };
  const block = (state: EditorState, start: number, end: number, made: Node): EditorState["tr"] => {
    const tr = state.tr.delete(start, end);
    const $at = tr.doc.resolve(start);
    const from = $at.before();
    tr.replaceWith(from, $at.after(), made);
    if (from + made.nodeSize >= tr.doc.content.size) tr.insert(tr.doc.content.size, node("paragraph").create());
    return tr.setSelection(Selection.near(tr.doc.resolve(from + 1), 1));
  };
  return [
    blockRule(/^(#{1,6})\s$/, (state, match, start, end) => state.tr.delete(start, end).setBlockType(start, start, node("heading"), { level: match[1]!.length })),
    blockRule(/^\s*[-*+]\s$/, (state, _match, start, end) => wrapped(state, start, end, "bulletList", null, null)),
    blockRule(/^(\d{1,9})[.)]\s$/, (state, match, start, end) => wrapped(state, start, end, "orderedList", { start: Number(match[1]) }, null)),
    blockRule(/^\[([ xX]?)\]\s$/, (state, match, start, end) => wrapped(state, start, end, "bulletList", null, match[1]!.toLowerCase() === "x")),
    blockRule(/^>\s$/, (state, _match, start, end) => {
      const tr = state.tr.delete(start, end);
      const range = tr.doc.resolve(start).blockRange();
      return range === null ? null : tr.wrap(range, [{ type: node("blockquote") }]);
    }),
    blockRule(/^\$\$\s$/, (state, _match, start, end) => block(state, start, end, node("mathBlock").create())),
    blockRule(/^```([\w+-]*)\s$/, (state, match, start, end) => state.tr.delete(start, end).setBlockType(start, start, node("codeBlock"), { lang: match[1] })),
    blockRule(/^(---|___|\*\*\*)$/, (state, _match, start, end) => block(state, start, end, node("horizontalRule").create())),
    markRule(/(?:^|[^*])(\*\*([^*\s](?:[^*]*[^*\s])?)\*\*)$/, schema.marks["bold"]!),
    markRule(/(?:^|[^\p{L}\p{N}_])(__([^_\s](?:[^_]*[^_\s])?)__)$/u, schema.marks["bold"]!),
    markRule(/(?:^|[^*])(\*([^*\s](?:[^*]*[^*\s])?)\*)$/, schema.marks["italic"]!),
    markRule(/(?:^|[^\p{L}\p{N}_])(_([^_\s](?:[^_]*[^_\s])?)_)$/u, schema.marks["italic"]!),
    markRule(/(~~([^~\s](?:[^~]*[^~\s])?)~~)$/, schema.marks["strike"]!),
    markRule(/(==([^=\s](?:[^=]*[^=\s])?)==)$/, schema.marks["highlight"]!),
    markRule(/(?:^|[^`])(`([^`]+)`)$/, schema.marks["code"]!),
    linkRule(schema),
    afterBreakRule(),
  ];
}

/* Keys */

const atStart: Command = (state, dispatch, view) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset > 0) return false;
  const name = $from.parent.type.name;
  if (name === "heading" || (name === "codeBlock" && $from.parent.content.size === 0) || name === "mathBlock" && $from.parent.content.size === 0) {
    return setBlockType(state.schema.nodes["paragraph"]!)(state, dispatch, view);
  }
  if (name === "toggleSummary") {
    if ($from.parent.content.size > 0) return true;
    return turnInto("text")(state, dispatch, view);
  }
  const item = inItem(state);
  if (item !== null && $from.index(-1) === 0) return liftItem(state, dispatch, view);
  // The default would take a line after a list back in as a new item, so Backspace would only go to and fro.
  if (name === "paragraph" && /List$/.test(state.doc.resolve($from.before()).nodeBefore?.type.name ?? "")) {
    const past = $from.after();
    // A list the line parted is one list again.
    return joinTextblockBackward(state, dispatch && ((tr) => dispatch(joinLists(tr, tr.mapping.map(past)))), view);
  }
  for (let depth = $from.depth - 1; depth > 0; depth -= 1) {
    const holder = $from.node(depth).type.name;
    if (holder !== "blockquote" && holder !== "callout") continue;
    if ($from.index(depth) > 0 || depth !== $from.depth - 1) break;
    const range = $from.blockRange();
    if (range === null) return false;
    dispatch?.(state.tr.lift(range, depth - 1).scrollIntoView());
    return true;
  }
  return false;
};

const enterSpecial = (box: boolean): Command => (state, dispatch, view) => {
  const { $from, empty } = state.selection;
  const parent = $from.parent;
  if (parent.type.name === "toggleSummary") {
    const after = $from.after();
    dispatch?.(state.tr.setSelection(Selection.near(state.doc.resolve(after), 1)).scrollIntoView());
    return true;
  }
  if (parent.type.name === "tableCell" || parent.type.name === "tableHeader") {
    const table = $from.node(-2);
    const row = $from.index(-2);
    if (row === table.childCount - 1) return exitTable(state, dispatch, view);
    const column = $from.index(-1);
    let pos = $from.start(-2);
    for (let at = 0; at <= row; at += 1) pos += table.child(at).nodeSize;
    for (let at = 0; at < column; at += 1) pos += table.child(row + 1).child(at).nodeSize;
    dispatch?.(state.tr.setSelection(Selection.near(state.doc.resolve(pos + 1), 1)).scrollIntoView());
    return true;
  }
  if (!box && parent.type.name === "paragraph" && empty && $from.parentOffset === parent.content.size) {
    const fence = /^```([\w+-]*)$/.exec(parent.textContent);
    if (fence !== null) {
      dispatch?.(state.tr.delete($from.start(), $from.end()).setBlockType($from.start(), $from.start(), state.schema.nodes["codeBlock"]!, { lang: fence[1] }));
      return true;
    }
  }
  return false;
};

const exitTable: Command = (state, dispatch) => {
  const after = state.selection.$from.after(1);
  const tr = state.tr;
  if (after >= tr.doc.content.size) tr.insert(after, state.schema.nodes["paragraph"]!.create());
  dispatch?.(tr.setSelection(Selection.near(tr.doc.resolve(after), 1)).scrollIntoView());
  return true;
};

const exitLiteral: Command = (state, dispatch, view) => {
  const { $from } = state.selection;
  if ($from.parent.type.spec.code !== true || $from.parentOffset !== $from.parent.content.size || !$from.parent.textContent.endsWith("\n\n")) return false;
  return exitCode(state, (tr) => dispatch?.(tr.delete($from.pos - 2, $from.pos)), view);
};

const indent: Command = (state, dispatch) => {
  if (state.selection.$from.parent.type.spec.code !== true) return false;
  dispatch?.(state.tr.insertText("  "));
  return true;
};

const hardBreak: Command = (state, dispatch) => {
  const name = state.selection.$from.parent.type.name;
  if (name !== "paragraph") return false;
  dispatch?.(state.tr.replaceSelectionWith(state.schema.nodes["hardBreak"]!.create()).scrollIntoView());
  return true;
};

function keys(schema: Schema, box: boolean, link: () => boolean): Record<string, Command> {
  const mark = (name: string): Command => (state, dispatch, view) => (state.selection.$from.parent.type.spec.code === true ? false : toggleMark(schema.marks[name]!)(state, dispatch, view));
  return {
    Enter: chainCommands(enterSpecial(box), exitLiteral, newlineInCode, enterItem),
    // With a keyboard Enter sends from a box, so the next item is Shift+Enter's there.
    "Shift-Enter": chainCommands(newlineInCode, box ? enterItem : () => false, hardBreak, () => true),
    "Mod-Enter": exitCode,
    Backspace: chainCommands(undoInputRule, atStart),
    Tab: chainCommands((state, dispatch, view) => (isInTable(state) ? goToNextCell(1)(state, dispatch, view) : false), indent, (state, dispatch, view) => (inItem(state) === null ? false : (sinkItem(state, dispatch, view), true))),
    "Shift-Tab": chainCommands((state, dispatch, view) => (isInTable(state) ? goToNextCell(-1)(state, dispatch, view) : false), (state, dispatch, view) => (inItem(state) === null ? false : (liftItem(state, dispatch, view), true))),
    "Mod-b": mark("bold"),
    "Mod-i": mark("italic"),
    "Mod-e": mark("code"),
    "Mod-Shift-x": mark("strike"),
    "Mod-Shift-h": mark("highlight"),
    "Mod-k": () => link(),
    "Mod-z": undo,
    "Shift-Mod-z": redo,
    "Mod-y": redo,
    "Alt-ArrowUp": nudge(-1),
    "Alt-ArrowDown": nudge(1),
  };
}

/* Drawn over the text */

export interface Marked extends Passage {
  id: string;
  /** A resolved one is found but not marked. */
  open: boolean;
}

interface Overlay {
  passages: readonly Marked[];
  lit: string | null;
  uploads: readonly { id: string; pos: number; name: string }[];
  placeholder: string;
}

export const overlayKey = new PluginKey<Overlay>("overlay");

export type OverlayChange =
  | { placeholder: string }
  | { passages: readonly Marked[] }
  | { lit: string | null }
  | { add: { id: string; pos: number; name: string } }
  | { remove: string };

export const tell = (view: EditorView, change: OverlayChange): void => void view.dispatch(view.state.tr.setMeta(overlayKey, change).setMeta("addToHistory", false));

function decorations(state: EditorState, held: Overlay): DecorationSet {
  const out: Decoration[] = [];
  if (held.passages.length > 0) {
    const read = readText(state.doc);
    for (const one of held.passages.filter((each) => each.open)) {
      const found = locate(read, one);
      if (found !== null) out.push(Decoration.inline(found.from, found.to, { class: held.lit === one.id ? "te-passage te-lit" : "te-passage", "data-passage": one.id }));
    }
  }
  for (const upload of held.uploads) {
    out.push(
      Decoration.widget(
        Math.min(upload.pos, state.doc.content.size),
        () => {
          const box = document.createElement("span");
          box.className = "te-upload";
          box.setAttribute("role", "status");
          box.textContent = `Uploading ${upload.name}…`;
          return box;
        },
        { key: upload.id },
      ),
    );
  }
  const only = state.doc.childCount === 1 ? state.doc.firstChild! : null;
  if (held.placeholder !== "" && only !== null && only.type.name === "paragraph" && only.content.size === 0) out.push(Decoration.node(0, only.nodeSize, { class: "te-empty", "data-placeholder": held.placeholder }));
  return DecorationSet.create(state.doc, out);
}

function overlay(placeholder: string): Plugin<Overlay> {
  return new Plugin<Overlay>({
    key: overlayKey,
    state: {
      init: () => ({ passages: [], lit: null, uploads: [], placeholder }),
      apply: (tr, held) => {
        let next = held;
        if (tr.docChanged && next.uploads.length > 0) next = { ...next, uploads: next.uploads.map((one) => ({ ...one, pos: tr.mapping.map(one.pos) })) };
        const change = tr.getMeta(overlayKey) as OverlayChange | undefined;
        if (change === undefined) return next;
        if ("add" in change) return { ...next, uploads: [...next.uploads, change.add] };
        if ("remove" in change) return { ...next, uploads: next.uploads.filter((one) => one.id !== change.remove) };
        return { ...next, ...change };
      },
    },
    props: { decorations: (state) => decorations(state, overlayKey.getState(state)!) },
  });
}

/* What is being looked for after `/`, `@` or `#` */

export interface Trigger {
  sign: "/" | "@" | "#";
  query: string;
  from: number;
  to: number;
}

export function triggerAt(state: EditorState): Trigger | null {
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.isTextblock || $from.parent.type.spec.code === true || $from.parent.type.name === "toggleSummary") return null;
  if ($from.marks().some((one) => one.type.name === "code" || one.type.name === "raw" || one.type.name === "link")) return null;
  const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 60), $from.parentOffset, undefined, "\n");
  const found = /(?:^|[\s(])(\/)([\p{L}\p{N}][\p{L}\p{N} ]{0,24}|)$/u.exec(before) ?? /(?:^|[\s(])([@#])([^\s@#()[\]]{0,40})$/u.exec(before);
  if (found === null) return null;
  const query = found[2]!;
  return { sign: found[1] as Trigger["sign"], query, from: $from.pos - query.length - 1, to: $from.pos };
}

/* The clipboard */

/** A stretch of the document as Markdown. */
export function markdownOf(schema: Schema, slice: Slice, options: CodecOptions): string {
  let content = slice.content;
  const first = content.firstChild;
  if (first === null) return "";
  if (first.isInline) content = Fragment.from(schema.nodes["paragraph"]!.create(null, content));
  else if (first.type.name === "listItem") content = Fragment.from(schema.nodes["bulletList"]!.create(null, content));
  else if (first.type.name === "tableRow") content = Fragment.from(schema.nodes["table"]!.create(null, content));
  else if (first.type.name === "tableCell" || first.type.name === "tableHeader" || first.type.name === "toggleSummary") {
    return content.textBetween(0, content.size, "\n");
  }
  try {
    return write(schema.nodes["doc"]!.create(null, content), options).replace(/\n+$/, "");
  } catch {
    return content.textBetween(0, content.size, "\n\n", "\n");
  }
}

/** Markdown as content to put at the selection. */
export function sliceFrom(schema: Schema, markdown: string, options: CodecOptions): Slice {
  const doc = schema.nodeFromJSON(parse(markdown.replace(/\r\n?/g, "\n"), options).toJSON());
  const blocks: Node[] = [];
  doc.forEach((one) => void blocks.push(one.type.create({ ...one.attrs, src: null, gap: null, was: null, n: null }, one.content, one.marks)));
  const open = (node: Node | undefined): number => (node?.type.name === "paragraph" ? 1 : 0);
  return new Slice(Fragment.from(blocks), open(blocks[0]), open(blocks.at(-1)));
}

/** Plain words as they are, each line's end a break. */
function lettersOf(schema: Schema, text: string, marks: readonly Mark[]): Slice {
  const nodes = text.replace(/\r\n?/g, "\n").split("\n").flatMap((line, at) => [...(at === 0 ? [] : [schema.nodes["hardBreak"]!.create()]), ...(line === "" ? [] : [schema.text(line, marks)])]);
  return new Slice(Fragment.from(schema.nodes["paragraph"]!.create(null, nodes)), 1, 1);
}

const LOOKS_WRITTEN = /(^|\n)\s{0,3}(#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s|```|\|.*\||---\s*$)|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\s]+\)|`[^`\n]+`/;

export interface Hands {
  options: CodecOptions;
  placeholder: string;
  /** A message box, where only what is asked for is formatted. */
  box: boolean;
  link(): boolean;
  files(files: File[], pos?: number): void;
  /** The list over the text takes the arrows, Enter and Escape while it is open. */
  keys(event: KeyboardEvent): boolean;
}

export function behaviour(hands: () => Hands): Extension {
  return Extension.create({
    name: "behaviour",
    priority: 1000,
    addProseMirrorPlugins() {
      const schema = this.editor.schema;
      const clipboard = new Plugin({
        props: {
          handleKeyDown: (_view, event) => hands().keys(event),
          clipboardTextSerializer: (slice) => {
            const written = markdownOf(schema, slice, hands().options);
            return hands().box ? asTyped(written) : written;
          },
          handlePaste: (view, event) => {
            const data = event.clipboardData;
            if (data === null || !view.editable) return false;
            const files = [...data.files];
            const text = data.getData("text/plain");
            const html = data.getData("text/html");
            if (files.length > 0 && (text === "" || /^<img/i.test(html))) return (hands().files(files), true);
            const { state } = view;
            if (text === "") return false;
            if (state.selection.$from.parent.type.spec.code === true) {
              view.dispatch(state.tr.insertText(text.replace(/\r\n?/g, "\n")).scrollIntoView());
              return true;
            }
            if (!state.selection.empty && /^(https?:\/\/|mailto:)\S+$/.test(text.trim()) && state.selection.$from.sameParent(state.selection.$to)) {
              view.dispatch(state.tr.addMark(state.selection.from, state.selection.to, schema.marks["link"]!.create({ href: text.trim() })));
              return true;
            }
            if (/data-pm-slice/.test(html) || (html !== "" && !LOOKS_WRITTEN.test(text))) return false;
            const slice = hands().box ? lettersOf(schema, text, state.selection.$from.marks()) : sliceFrom(schema, text, hands().options);
            view.dispatch(state.tr.replaceSelection(slice).scrollIntoView());
            return true;
          },
          handleDrop: (view, event) => {
            const files = [...(event.dataTransfer?.files ?? [])];
            if (files.length === 0 || !view.editable) return false;
            hands().files(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
            return true;
          },
        },
      });
      return [
        clipboard,
        // Nothing typed into a message box is replaced: it is sent as typed.
        inputRules({ rules: hands().box ? [] : rules(schema) }),
        keymap(keys(schema, hands().box, () => hands().link())),
        overlay(hands().placeholder),
        history(),
        tableEditing(),
        gapCursor(),
        dropCursor({ color: "var(--color-focus)", width: 2 }),
      ];
    },
  });
}
