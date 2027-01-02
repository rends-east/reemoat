import "./editor.css";
import { ActionMenu, Button, COARSE, Dock, Floating, ImageGlyph, TableGlyph, IconButton, Input, MENU_MAX_PX, menuRow, Text, useDismissible, useMedia, type DockItem, type MenuItem } from "@reemoat/ui";
import { Editor, Extension } from "@tiptap/core";
import { toggleMark } from "@tiptap/pm/commands";
import { NodeSelection, Plugin, Selection, TextSelection } from "@tiptap/pm/state";
import { addColumnAfter, addRowAfter, deleteColumn, deleteRow, isInTable } from "@tiptap/pm/tables";
import {
  AtSign, Bold, BookOpen, Bot, Check, Code, ChevronDown, FileText, Folder, GripVertical, Heading1, Heading2, Heading3, Highlighter, Italic, Link2, List, ListOrdered,
  ListPlus, ListTodo, MessageSquarePlus, Minus, MoreHorizontal, Paperclip, SquareCode, Strikethrough, TextQuote, Heading, Type, User, Users, Workflow, X, Info, ChevronRight, ListChecks,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type CSSProperties, type MutableRefObject, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { toast } from "../../ui/Toast";
import { copyText } from "../../ui/clipboard";
import { useApp } from "../context";
import { useDocs } from "../docs/hooks";
import { linkLabel, taskBox } from "../docs/model";
import { fileRefusal } from "../files";
import { openableHref } from "../../ui/links";
import { APP_LINKS, placeOf } from "../LinkedChip";
import { shareable, href } from "../route";
import { behaviour, overlayKey, tell, triggerAt, type Trigger } from "./behaviour";
import { Chips } from "./Chips";
import { bring } from "./bring";
import { parse, write } from "./codec";
import { colours } from "./colours";
import { addBlock, blockAt, caretKind, duplicateBlock, kindOf, moveBlock, removeBlock, slash, toggleList, topAt, turnInto, type Kind } from "./commands";
import { offered, type Offer } from "./mentions";
import { schemaExtensions } from "./schema";
import { headingsOf, locate, passageAt, readText, type Passage } from "./textView";
import { inside, nodeViews, type Portal } from "./views";
import type { EditorProps, Pictures } from "./types";

type Icon = ComponentType<{ size?: number | string }>;

interface Entry {
  kind: Kind | "image" | "file";
  label: string;
  sign: string;
  icon: Icon;
}

const BLOCKS: Entry[] = [
  { kind: "text", label: "Text", sign: "", icon: Type },
  { kind: "h1", label: "Heading 1", sign: "#", icon: Heading1 },
  { kind: "h2", label: "Heading 2", sign: "##", icon: Heading2 },
  { kind: "h3", label: "Heading 3", sign: "###", icon: Heading3 },
  { kind: "bullet", label: "Bulleted list", sign: "-", icon: List },
  { kind: "ordered", label: "Numbered list", sign: "1.", icon: ListOrdered },
  { kind: "task", label: "Checklist", sign: "[ ]", icon: ListTodo },
  { kind: "quote", label: "Quote", sign: ">", icon: TextQuote },
  { kind: "callout", label: "Callout", sign: "> [!NOTE]", icon: Info },
  { kind: "toggle", label: "Toggle", sign: "▸", icon: ChevronRight },
  { kind: "code", label: "Code", sign: "```", icon: SquareCode },
  { kind: "diagram", label: "Diagram", sign: "mermaid", icon: Workflow },
  { kind: "table", label: "Table", sign: "| |", icon: TableGlyph },
  { kind: "divider", label: "Divider", sign: "---", icon: Minus },
  { kind: "image", label: "Image", sign: "![]", icon: ImageGlyph },
  { kind: "file", label: "File", sign: "!file", icon: Paperclip },
];

const MORE: Entry["kind"][] = ["callout", "toggle", "code", "diagram", "divider", "file"];
const HEADINGS: Kind[] = ["h1", "h2", "h3"];
const entry = (kind: Entry["kind"]): Entry => BLOCKS.find((one) => one.kind === kind)!;

const OFFER_ICON: Record<Offer["kind"], Icon> = { agent: Bot, squad: Users, member: User, skill: BookOpen, all: AtSign, task: ListChecks, project: Folder, doc: FileText };
const OFFER_KIND: Record<Offer["kind"], string> = { agent: "Agent", squad: "Squad", member: "Person", skill: "Skill", all: "Everybody", task: "Task", project: "Project", doc: "Document" };

const unlink = (state: Editor["state"], dispatch: Editor["view"]["dispatch"]): boolean => {
  const { $from } = state.selection;
  const link = state.schema.marks["link"]!;
  const held = $from.marks().find((one) => one.type === link);
  if (held === undefined) return false;
  let from = $from.pos;
  let to = $from.pos;
  while (from > $from.start() && state.doc.rangeHasMark(from - 1, from, link)) from -= 1;
  while (to < $from.end() && state.doc.rangeHasMark(to, to + 1, link)) to += 1;
  dispatch(state.tr.removeMark(from, to, held));
  return true;
};

const chip = (address: string): boolean => APP_LINKS.takes(address);
const OPTIONS = { chip };

function chooseFiles(accept: string, take: (files: File[]) => void): void {
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.accept = accept;
  input.addEventListener("change", () => take([...(input.files ?? [])]));
  input.click();
}

function toEnd(editor: Editor, value: string): void {
  const { state, view } = editor;
  const tr = state.tr;
  const last = state.doc.lastChild!;
  if (/\n[ \t]*\n\s*$/.test(value) && !(last.type.name === "paragraph" && last.content.size === 0)) tr.insert(tr.doc.content.size, state.schema.nodes["paragraph"]!.create());
  view.dispatch(tr.setSelection(Selection.atEnd(tr.doc)).setMeta("outside", true).setMeta("addToHistory", false).scrollIntoView());
  view.focus();
}

function below(editor: Editor): void {
  const { state, view } = editor;
  const tr = state.tr;
  const last = state.doc.lastChild!;
  if (!(last.type.name === "paragraph" && last.content.size === 0)) tr.insert(tr.doc.content.size, state.schema.nodes["paragraph"]!.create());
  view.dispatch(tr.setSelection(Selection.atEnd(tr.doc)).setMeta("outside", true).setMeta("addToHistory", false).scrollIntoView());
  view.focus();
}

function boxBar(box: DOMRect, from: { left: number; top: number; bottom: number }, to: { left: number; bottom: number; top: number }): CSSProperties {
  const WIDE = 314;
  const middle = from.top === to.top ? (from.left + to.left) / 2 : from.left;
  const left = Math.min(Math.max(8, box.left, middle - WIDE / 2), window.innerWidth - 8 - WIDE) - box.left;
  const under = window.matchMedia(COARSE).matches && window.innerHeight - to.bottom > 140;
  const lift = window.matchMedia(COARSE).matches ? 56 : 8;
  return under ? { left, top: to.bottom - box.top + 8 } : { left, bottom: box.bottom - from.top + lift };
}

const addressOf = (typed: string): string => {
  const words = typed.trim();
  if (words === "" || /^(https?:|mailto:|mention:|attachment:|#\/)/i.test(words)) return words;
  return /^[^\s/@]+@[^\s/]+$/.test(words) ? `mailto:${words}` : `https://${words.replace(/^[a-z]+:/i, "")}`;
};

interface Bar {
  style: CSSProperties;
  marks: Set<string>;
  kind: Kind | null;
}

interface Ui {
  trigger: (Trigger & { at: CSSProperties }) | null;
  bar: Bar | null;
  handle: { index: number; top: number } | null;
  table: CSSProperties | null;
  link: { address: string; style: CSSProperties } | null;
  here: Kind | null;
}

const IDLE: Ui = { trigger: null, bar: null, handle: null, table: null, link: null, here: null };

export default function EditorView({ focused: takes, dock = null, ...props }: EditorProps & { focused?: MutableRefObject<boolean> }): ReactNode {
  const { store, state } = useApp();
  const docs = useDocs();
  const touch = useMedia(COARSE);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [portals, setPortals] = useState<readonly Portal[]>([]);
  const [ui, setUi] = useState<Ui>(IDLE);
  const [chosen, setChosen] = useState(0);
  const [address, setAddress] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ index: number; at: { x: number; y: number } } | null>(null);
  const [kinds, setKinds] = useState<{ x: number; y: number } | null>(null);
  const [drop, setDrop] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement | null>(null);
  const host = useRef<HTMLDivElement | null>(null);
  const anchor = useRef<HTMLDivElement | null>(null);
  const emitted = useRef(props.value);
  const dismissed = useRef<number | null>(null);
  const pressing = useRef(false);
  const caret = useRef(false);
  const docked = useRef<HTMLDivElement | null>(null);
  const [under, setUnder] = useState(false);
  const [picker, setPicker] = useState<{ which: "heading" | "more"; anchor: { current: Element | null } } | null>(null);
  const latest = useRef({ props, state, ui, chosen, address, rows: [] as { run(): void }[] });
  latest.current.props = props;
  latest.current.state = state;
  latest.current.ui = ui;
  latest.current.chosen = chosen;
  latest.current.address = address;
  const editable = props.readOnly !== true && props.onChange !== undefined;
  const small = props.box === true;
  const plain = small && props.rich !== true;

  const upload = (instance: Editor, files: File[], pos?: number, keep?: Pictures["keep"]): void => {
    const w = latest.current.state.workspace?.id;
    if (w === undefined || !instance.isEditable) return;
    let at = pos ?? instance.state.selection.to;
    for (const file of files) {
      const id = `u${Math.random().toString(36).slice(2)}`;
      tell(instance.view, { add: { id, pos: at, name: file.name } });
      (keep === undefined ? store.client.docs.keep(w, file, file.name) : keep(file)).then(
        (kept) => {
          if (instance.isDestroyed) return;
          const place = overlayKey.getState(instance.state)?.uploads.find((one) => one.id === id)?.pos ?? instance.state.doc.content.size;
          tell(instance.view, { remove: id });
          const { schema } = instance.state;
          const source = `attachment://${kept.id}`;
          const node = kept.type.startsWith("image/")
            ? schema.nodes["image"]!.create({ src: source, alt: linkLabel(kept.name) })
            : schema.nodes["file"]!.create({ href: source, name: linkLabel(kept.name) });
          const $at = instance.state.doc.resolve(Math.min(place, instance.state.doc.content.size));
          const line = $at.parent.inlineContent && $at.parent.type.spec.code !== true;
          const tr = line ? instance.state.tr.insert($at.pos, node) : instance.state.tr.insert($at.depth === 0 ? $at.pos : $at.after(1), schema.nodes["paragraph"]!.create(null, node));
          instance.view.dispatch(tr.scrollIntoView());
        },
        (cause) => {
          if (!instance.isDestroyed) tell(instance.view, { remove: id });
          toast("error", `${file.name}: ${fileRefusal(cause)}`);
        },
      );
    }
  };

  useLayoutEffect(() => {
    let instance: Editor;
    const hands = () => ({
      options: OPTIONS,
      placeholder: latest.current.props.placeholder ?? "",
      box: latest.current.props.box === true && latest.current.props.rich !== true,
      quiet: latest.current.props.rich === true,
      link: (): boolean => {
        if (!instance.isEditable) return false;
        const { selection, doc, schema } = instance.state;
        if (selection.empty) return false;
        const held = doc.nodeAt(selection.from)?.marks.find((one) => one.type === schema.marks["link"]);
        setAddress((held?.attrs["href"] as string | undefined) ?? "");
        return true;
      },
      files: (files: File[], pos?: number): void => {
        const own = latest.current.props.pictures;
        if (own === undefined) return void (latest.current.props.box !== true && upload(instance, files, pos));
        const shown = files.filter((one) => one.type.startsWith("image/") && one.type !== "image/svg+xml");
        const rest = files.filter((one) => !shown.includes(one));
        if (shown.length > 0) upload(instance, shown, pos, own.keep);
        if (rest.length > 0) own.rest(rest);
      },
      keys: (event: KeyboardEvent): boolean => {
        const { ui: now, rows, chosen: at, props: held } = latest.current;
        const chord = event.metaKey || event.ctrlKey;
        if (held.box === true && chord && /^[bi]$/i.test(event.key)) event.stopPropagation();
        if (event.key === "Enter" && chord && !event.isComposing && held.onKeys?.(event) === true) return true;
        const rest = (): boolean => {
          if (event.isComposing || held.onKeys?.(event) !== true) return false;
          event.stopPropagation();
          return true;
        };
        if (event.key === "Escape" && now.trigger === null && now.bar !== null) {
          instance.view.dispatch(instance.state.tr.setSelection(Selection.near(instance.state.selection.$to)));
          return true;
        }
        if (now.trigger === null || event.isComposing) return rest();
        if (event.key === "Escape") {
          dismissed.current = now.trigger.from;
          setUi((one) => ({ ...one, trigger: null }));
          event.stopPropagation();
          return true;
        }
        if (rows.length === 0) return rest();
        if (event.key === "ArrowDown") return (setChosen((at + 1) % rows.length), true);
        if (event.key === "ArrowUp") return (setChosen((at + rows.length - 1) % rows.length), true);
        if (event.key === "Enter" || event.key === "Tab") return (rows[at]?.run(), true);
        return rest();
      },
    });
    const hold = new Plugin({ filterTransaction: (tr) => latest.current.props.held !== true || !tr.docChanged || tr.getMeta("outside") === true });
    const own = Extension.create({ name: "drawing", addProseMirrorPlugins: () => [inside, colours, hold] });
    const shown = new Map<string, Portal>();
    let queued = false;
    const flush = (): void => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        setPortals([...shown.values()]);
      });
    };

    const place = (): void => {
      if (instance === undefined || instance.isDestroyed || wrap.current === null) return;
      const { view } = instance;
      const { selection, doc } = view.state;
      const box = wrap.current.getBoundingClientRect();
      const focused = view.hasFocus();
      let trigger = instance.isEditable && focused ? triggerAt(view.state) : null;
      if (latest.current.props.box === true && latest.current.props.rich !== true && trigger?.sign === "/") trigger = null;
      if (trigger === null) dismissed.current = null;
      else if (dismissed.current === trigger.from) trigger = null;
      let located: Ui["trigger"] = null;
      if (trigger !== null) {
        const at = view.coordsAtPos(trigger.from);
        located = { ...trigger, at: { left: at.left - box.left, top: at.top - box.top, height: at.bottom - at.top } };
      }
      let bar: Bar | null = null;
      const literal = selection.$from.parent.type.spec.code === true || selection.$to.parent.type.spec.code === true;
      if (instance.isEditable && !selection.empty && !(selection instanceof NodeSelection) && !literal && !pressing.current && doc.textBetween(selection.from, selection.to, " ", " ").trim() !== "") {
        const from = view.coordsAtPos(selection.from, 1);
        const to = view.coordsAtPos(selection.to, -1);
        const scroller = wrap.current.closest("[data-scroll]")?.getBoundingClientRect().top ?? 0;
        const below = window.matchMedia(COARSE).matches || from.top - scroller < 64;
        const left = Math.max(0, Math.min((from.top === to.top ? (from.left + to.left) / 2 : from.left) - box.left - 180, box.width - 420));
        const style: CSSProperties = below ? { left, top: to.bottom - box.top + 8 } : { left, bottom: box.bottom - from.top + 8 };
        const marks = new Set<string>();
        for (const [name, type] of Object.entries(view.state.schema.marks)) if (doc.rangeHasMark(selection.from, selection.to, type)) marks.add(name);
        bar = { style: latest.current.props.box === true ? boxBar(box, from, to) : style, marks, kind: kindOf(topAt(doc, selection.from).node) };
      }
      let table: CSSProperties | null = null;
      if ((latest.current.props.box !== true || latest.current.props.rich === true) && instance.isEditable && focused && selection.empty && isInTable(view.state)) {
        const depth = [...Array(selection.$from.depth).keys()].map((at) => at + 1).find((at) => selection.$from.node(at).type.name === "table");
        const dom = depth === undefined ? null : (view.nodeDOM(selection.$from.before(depth)) as HTMLElement | null);
        if (dom !== null) {
          const at = dom.getBoundingClientRect();
          table = { left: at.left - box.left, top: at.bottom - box.top + 4 };
        }
      }
      let link: Ui["link"] = null;
      const held = selection.empty && focused ? selection.$from.marks().find((one) => one.type.name === "link") : undefined;
      if (held !== undefined) {
        const at = view.coordsAtPos(selection.from);
        const side = { left: Math.max(0, Math.min(at.left - box.left - 40, box.width - 280)) };
        link = { address: held.attrs["href"] as string, style: latest.current.props.box === true ? { ...side, bottom: box.bottom - at.top + 4 } : { ...side, top: at.bottom - box.top + 4 } };
      }
      let handle = latest.current.ui.handle;
      if (latest.current.props.box === true) handle = null;
      else if (instance.isEditable && window.matchMedia(COARSE).matches) handle = focused ? handleAt(topAt(doc, selection.from).index) : handle;
      else if (handle !== null) handle = handle.index < doc.childCount ? handleAt(handle.index) : null;
      setUi({ trigger: located, bar, handle, table, link, here: caret.current ? caretKind(view.state) : null });
    };
    const handleAt = (index: number): Ui["handle"] => {
      if (wrap.current === null || index >= instance.state.doc.childCount) return null;
      const dom = instance.view.nodeDOM(blockAt(instance.state.doc, index).start);
      if (!(dom instanceof HTMLElement)) return null;
      return { index, top: dom.getBoundingClientRect().top - wrap.current.getBoundingClientRect().top };
    };

    const read = (value: string): Record<string, unknown> => parse(value, OPTIONS).toJSON() as Record<string, unknown>;
    emitted.current = latest.current.props.value;
    instance = new Editor({
      element: host.current!,
      extensions: [...schemaExtensions, behaviour(hands), own],
      content: read(emitted.current),
      editable: latest.current.props.readOnly !== true && latest.current.props.onChange !== undefined,
      injectCSS: false,
      enableInputRules: false,
      enablePasteRules: false,
      editorProps: {
        attributes: {
          role: "textbox",
          "aria-multiline": "true",
          "aria-label": latest.current.props.label ?? "Text",
          class: "te-text",
          ...(latest.current.props.box === true ? { spellcheck: "false", autocorrect: "off" } : { spellcheck: "true" }),
        },
        ...(latest.current.props.box !== true && { scrollMargin: { top: 8, bottom: 96, left: 0, right: 0 }, scrollThreshold: { top: 8, bottom: 96, left: 0, right: 0 } }),
        handleClick: (view, pos, event) => {
          const passage = (event.target as HTMLElement).closest?.("[data-passage]")?.getAttribute("data-passage");
          if (passage !== null && passage !== undefined) latest.current.props.onPassage?.(passage);
          const link = view.state.doc.nodeAt(pos)?.marks.find((one) => one.type.name === "link");
          const to = placeOf(String(link?.attrs["href"] ?? ""));
          if (to === null || !view.editable || (!event.metaKey && !event.ctrlKey)) return false;
          window.location.hash = to;
          return true;
        },
        handleDOMEvents: {
          keydown: (view, event) => {
            const { ui: now, props: held } = latest.current;
            if (held.box !== true || event.key !== "Escape" || view.composing || now.trigger !== null || now.bar !== null) return false;
            if (held.onKeys?.(event) === true) {
              event.preventDefault();
              event.stopPropagation();
            }
            return true;
          },
          mouseup: (view, event) => {
            const last = view.dom.lastElementChild;
            if (latest.current.props.box === true || !view.editable || event.target !== view.dom || !view.state.selection.empty || last === null || event.clientY <= last.getBoundingClientRect().bottom) return false;
            window.setTimeout(() => !view.isDestroyed && below(instance));
            return false;
          },
          click: (view, event) => {
            const anchor = (event.target as HTMLElement).closest?.("a[href]");
            const to = placeOf(anchor?.getAttribute("href") ?? "");
            if (view.editable || to === null) return false;
            event.preventDefault();
            window.location.hash = to;
            return true;
          },
        },
      },
      onUpdate: ({ editor: now, transaction }) => {
        if (transaction.getMeta("outside") === true) return;
        const written = write(now.state.doc, OPTIONS);
        if (written === emitted.current) return;
        emitted.current = written;
        if (latest.current.props.box === true) flushSync(() => latest.current.props.onChange?.(written));
        else latest.current.props.onChange?.(written);
      },
      onTransaction: ({ transaction }) => {
        if (transaction.docChanged) setChosen(0);
        queueMicrotask(place);
      },
      onFocus: () => {
        caret.current = true;
        queueMicrotask(place);
      },
      onBlur: ({ event }) => {
        if (event.relatedTarget instanceof HTMLInputElement || event.relatedTarget instanceof HTMLTextAreaElement) {
          caret.current = false;
          queueMicrotask(place);
        }
        if (wrap.current?.contains(event.relatedTarget as globalThis.Node | null) !== true) queueMicrotask(place);
      },
    });
    instance.view.setProps({
      nodeViews: nodeViews({
        show: (portal) => {
          shown.set(portal.key, portal);
          flush();
        },
        drop: (key) => {
          shown.delete(key);
          flush();
        },
        fileUrl: async (id) => {
          const w = latest.current.state.workspace?.id ?? "";
          return store.client.contentUrl(w, id, await store.tickets.get(w, id), false);
        },
      }),
    });
    const pointerDown = (): void => void (pressing.current = true);
    const pointerUp = (): void => {
      if (!pressing.current) return;
      pressing.current = false;
      window.setTimeout(place);
    };
    instance.view.dom.addEventListener("pointerdown", pointerDown);
    window.addEventListener("pointerup", pointerUp);
    window.addEventListener("resize", place);
    const watch = new ResizeObserver(place);
    watch.observe(wrap.current!);
    setEditor(instance);
    const pressed = latest.current.props.caret;
    if (pressed !== undefined) {
      const { view } = instance;
      const box = view.dom.getBoundingClientRect();
      const found = pressed === null ? null : view.posAtCoords({ left: box.left + pressed.x, top: box.top + pressed.y });
      const to = found === null ? Selection.atEnd(view.state.doc) : TextSelection.near(view.state.doc.resolve(found.pos));
      view.dispatch(view.state.tr.setSelection(to).setMeta("outside", true).setMeta("addToHistory", false));
      view.focus();
    } else if (latest.current.props.box === true) {
      if (latest.current.props.autoFocus === true || takes?.current === true) toEnd(instance, emitted.current);
    } else if (latest.current.props.autoFocus === true) instance.view.focus();
    return () => {
      watch.disconnect();
      window.removeEventListener("pointerup", pointerUp);
      window.removeEventListener("resize", place);
      instance.destroy();
      setEditor(null);
    };
  }, [store]);

  useEffect(() => {
    if (editor === null || editor.isEditable === editable) return;
    editor.setEditable(editable, false);
    for (const box of editor.view.dom.querySelectorAll<HTMLInputElement>(".te-box > input")) box.disabled = !editable;
  }, [editor, editable]);

  useEffect(() => {
    if (editor === null || props.value === emitted.current) return;
    emitted.current = props.value;
    bring(editor, parse(props.value, OPTIONS).toJSON());
  }, [editor, props.value]);

  useEffect(() => {
    if (editor === null) return;
    tell(editor.view, { placeholder: props.placeholder ?? "" });
    editor.view.dom.setAttribute("aria-label", props.label ?? "Text");
  }, [editor, props.placeholder, props.label]);

  useEffect(() => {
    if (editor !== null) tell(editor.view, { passages: props.passages ?? [] });
  }, [editor, props.passages, props.value]);
  const told = useRef<string | null>(null);
  useEffect(() => {
    if (editor === null) return;
    const read = readText(editor.state.doc);
    const found = (props.passages ?? []).filter((one) => locate(read, one) !== null).map((one) => one.id);
    const key = found.join();
    if (props.passages !== undefined && key !== told.current) latest.current.props.onFound?.(new Set(found));
    told.current = key;
    latest.current.props.onHeadings?.(headingsOf(editor.state.doc));
  }, [editor, props.passages, props.value]);
  const sought = useRef<string | null>(null);
  useEffect(() => {
    if (editor === null || props.heading === undefined || sought.current === props.heading) return;
    const at = headingsOf(editor.state.doc).find((one) => one.slug === props.heading);
    if (at === undefined) return;
    sought.current = props.heading;
    (editor.view.nodeDOM(at.pos) as HTMLElement | null)?.scrollIntoView({ block: "start" });
  }, [editor, props.heading, props.value]);
  useEffect(() => {
    if (editor !== null) tell(editor.view, { lit: props.lit ?? null });
  }, [editor, props.lit]);

  useEffect(() => {
    const handle = props.handle;
    if (handle === undefined || editor === null) return;
    handle.current = {
      focus: (where) => {
        if (where === "line") return toEnd(editor, emitted.current);
        if (where === "below") return below(editor);
        const { doc, tr } = editor.state;
        editor.view.dispatch(tr.setSelection(where === "start" ? Selection.atStart(doc) : Selection.atEnd(doc)).scrollIntoView());
        editor.view.focus();
      },
      headings: () => headingsOf(editor.state.doc),
      show: (pos) => (editor.view.nodeDOM(pos) as HTMLElement | null)?.scrollIntoView({ block: "start", behavior: "smooth" }),
      reveal: (id) => editor.view.dom.querySelector(`[data-passage="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }),
      selection: () => passageAt(readText(editor.state.doc), editor.state.selection.from, editor.state.selection.to),
    };
    return () => void (handle.current = null);
  }, [editor, props.handle]);

  const take = (run: () => void): void => {
    dismissed.current = null;
    run();
  };
  const pickFile = (onlyImages: boolean): void => {
    chooseFiles(onlyImages ? "image/*" : "", (files) => editor !== null && upload(editor, files));
  };
  const trigger = ui.trigger;
  let rows: { key: string; icon: Icon; label: string; sign: string; run(): void }[] = [];
  if (editor !== null && trigger !== null) {
    if (trigger.sign === "/") {
      const needle = trigger.query.toLowerCase();
      rows = BLOCKS.filter((one) => `${one.label} ${one.kind}`.toLowerCase().includes(needle)).map((one) => ({
        key: one.kind,
        icon: one.icon,
        label: one.label,
        sign: one.sign,
        run: () =>
          take(() => {
            if (one.kind !== "image" && one.kind !== "file") return slash(editor, trigger, one.kind);
            editor.view.dispatch(editor.state.tr.delete(trigger.from, trigger.to));
            editor.view.focus();
            pickFile(one.kind === "image");
          }),
      }));
    } else {
      rows = offered(state, docs.docs, trigger.sign, trigger.query, plain).map((one) => ({
        key: one.href,
        icon: OFFER_ICON[one.kind],
        label: one.name,
        sign: one.note ?? OFFER_KIND[one.kind],
        run: () =>
          take(() => {
            const { schema, tr } = editor.state;
            editor.view.dispatch(tr.replaceWith(trigger.from, trigger.to, [schema.nodes["mention"]!.create({ href: one.href, label: one.label }), schema.text(" ")]).scrollIntoView());
            editor.view.focus();
          }),
      }));
    }
  }
  latest.current.rows = rows;
  const at = Math.min(chosen, Math.max(0, rows.length - 1));
  const listed = trigger !== null && rows.length > 0;
  useEffect(() => {
    const dom = editor?.view.dom;
    if (dom === undefined || !small) return;
    dom.setAttribute("aria-expanded", String(listed));
    if (listed) dom.setAttribute("aria-activedescendant", `te-row-${at}`);
    else dom.removeAttribute("aria-activedescendant");
  }, [editor, small, listed, at]);

  useEffect(() => {
    document.getElementById(`te-row-${at}`)?.scrollIntoView({ block: "nearest" });
  }, [at, trigger?.query]);

  const run = (command: (state: Editor["state"], dispatch: Editor["view"]["dispatch"]) => boolean): void => {
    if (editor === null) return;
    command(editor.state, editor.view.dispatch);
    editor.view.focus();
  };
  const mark = (name: string): void => run(toggleMark(editor!.schema.marks[name]!));
  const apply = (): void => {
    if (editor === null || address === null) return;
    const { from, to } = editor.state.selection;
    const link = editor.schema.marks["link"]!;
    const to_ = addressOf(address);
    const tr = editor.state.tr.removeMark(from, to, link);
    if (to_ !== "" && !/^\s*(javascript|data|vbscript):/i.test(address)) tr.addMark(from, to, link.create({ href: to_ }));
    editor.view.dispatch(tr);
    setAddress(null);
    editor.view.focus();
  };
  const selected = (): Passage | null => (editor === null ? null : passageAt(readText(editor.state.doc), editor.state.selection.from, editor.state.selection.to));

  const itemTask = (portal: Portal): void => {
    if (editor === null) return;
    const pos = portal.pos();
    if (pos === undefined) return;
    let k = 0;
    editor.state.doc.descendants((node, here) => {
      if (node.type.name === "listItem" && node.attrs["checked"] !== null && here < pos) k += 1;
    });
    const value = emitted.current;
    const lines = value.split("\n").flatMap((_line, index) => (taskBox(value, index + 1) === null ? [] : [index + 1]));
    const line = lines[k];
    if (line !== undefined) latest.current.props.onTask?.({ kind: "item", line, text: taskBox(value, line)!.text });
  };

  const hover = (y: number): void => {
    if (editor === null || small || !editor.isEditable || touch || menu !== null || drop !== null || wrap.current === null) return;
    const top = wrap.current.getBoundingClientRect().top;
    const blocks = editor.view.dom.children;
    let index = 0;
    let seen = -1;
    for (const block of blocks) {
      if (block.classList.contains("te-upload") || block.classList.contains("ProseMirror-widget")) continue;
      seen += 1;
      if (block.getBoundingClientRect().top <= y) index = seen;
    }
    const dom = editor.view.nodeDOM(blockAt(editor.state.doc, Math.min(index, editor.state.doc.childCount - 1)).start) as HTMLElement;
    const next = dom.getBoundingClientRect().top - top;
    setUi((now) => (now.handle?.index === index && now.handle.top === next ? now : { ...now, handle: { index, top: next } }));
  };

  const grab = (event: React.PointerEvent<HTMLElement>): void => {
    if (editor === null || ui.handle === null) return;
    event.preventDefault();
    const button = event.currentTarget;
    const index = ui.handle.index;
    const start = event.clientY;
    button.setPointerCapture(event.pointerId);
    let target: number | null = null;
    let dragged = false;
    const boxes = (): DOMRect[] => Array.from({ length: editor.state.doc.childCount }, (_, i) => (editor.view.nodeDOM(blockAt(editor.state.doc, i).start) as HTMLElement).getBoundingClientRect());
    const move = (next: PointerEvent): void => {
      dragged ||= Math.abs(next.clientY - start) > 4;
      if (!dragged) return;
      const all = boxes();
      const found = all.findIndex((one) => next.clientY < one.top + one.height / 2);
      target = found < 0 ? all.length : found;
      const top = wrap.current!.getBoundingClientRect().top;
      setDrop((found < 0 ? all.at(-1)!.bottom + 4 : all[found]!.top - 4) - top);
      const scroller = wrap.current!.closest("[data-scroll]");
      const edge = scroller?.getBoundingClientRect();
      if (edge !== undefined && next.clientY > edge.bottom - 40) scroller!.scrollTop += 12;
      else if (edge !== undefined && next.clientY < edge.top + 40) scroller!.scrollTop -= 12;
    };
    const up = (next: PointerEvent): void => {
      button.removeEventListener("pointermove", move);
      button.removeEventListener("pointerup", up);
      button.removeEventListener("pointercancel", up);
      setDrop(null);
      if (dragged && target !== null) run(moveBlock(index, target));
      else if (!dragged && next.type === "pointerup") {
        const at_ = button.getBoundingClientRect();
        setMenu({ index, at: { x: at_.left, y: at_.bottom + 4 } });
      }
    };
    button.addEventListener("pointermove", move);
    button.addEventListener("pointerup", up);
    button.addEventListener("pointercancel", up);
  };

  const turn = (index: number): MenuItem[] =>
    BLOCKS.filter((one) => one.kind !== "image" && one.kind !== "file" && one.kind !== "divider" && one.kind !== "table").map((one) => ({
      kind: "act",
      label: one.label,
      icon: one.icon,
      onPick: () => {
        if (editor === null) return;
        const { start } = blockAt(editor.state.doc, index);
        editor.view.dispatch(editor.state.tr.setSelection(TextSelection.near(editor.state.doc.resolve(start + 1), 1)));
        run(turnInto(one.kind as Kind));
      },
    }));
  const blockItems = (index: number): MenuItem[] => {
    if (editor === null || index >= editor.state.doc.childCount) return [];
    const { node, start } = blockAt(editor.state.doc, index);
    const heading = node.type.name === "heading" ? headingsOf(editor.state.doc).find((one) => one.pos === start) : undefined;
    return [
      { kind: "sub", label: "Turn into", items: turn(index) },
      { kind: "act", label: "Duplicate", onPick: () => run(duplicateBlock(index)) },
      ...(heading !== undefined && latest.current.props.docId !== undefined
        ? [{ kind: "act" as const, label: "Copy link", onPick: () => void copyText(shareable(`${href.doc(latest.current.props.docId!)}/${heading.slug}`)).then((ok) => toast(ok ? "ok" : "error", ok ? "Link copied" : "Could not copy the link")) }]
        : []),
      { kind: "line" },
      { kind: "act", label: "Delete", danger: true, onPick: () => run(removeBlock(index)) },
    ];
  };

  const put = (kind: Entry["kind"]): void => {
    if (editor === null || !editor.isEditable) return;
    const had = caret.current;
    if (kind !== "image" && kind !== "file") {
      addBlock(kind, had)(editor.state, editor.view.dispatch);
      editor.view.focus();
      return;
    }
    const { state: now } = editor;
    const top = had ? topAt(now.doc, now.selection.empty ? now.selection.from : now.selection.to - 1) : topAt(now.doc, now.doc.content.size);
    const empty = top.node.type.name === "paragraph" && top.node.content.size === 0;
    const pos = empty ? top.start + 1 : top.start + top.node.nodeSize;
    chooseFiles(kind === "image" ? "image/*" : "", (files) => !editor.isDestroyed && upload(editor, files, pos));
  };
  const open = (which: "heading" | "more", anchor: HTMLButtonElement): void => setPicker({ which, anchor: { current: anchor } });
  const sign = (kind: Entry["kind"], more: Partial<DockItem> = {}): DockItem => {
    const one = entry(kind);
    const typed = kind === "image" || kind === "table" ? "" : one.sign;
    return { key: kind, label: one.label, icon: one.icon, on: ui.here === kind, onPress: () => put(kind), ...(typed !== "" && { sign: typed }), ...more };
  };
  const heading = ui.here !== null && HEADINGS.includes(ui.here);
  const signs: DockItem[] = [
    sign("text"),
    { key: "heading", label: "Heading", sign: "#", icon: Heading, on: heading, expanded: picker?.which === "heading", onPress: (anchor) => open("heading", anchor) },
    sign("bullet"),
    sign("ordered"),
    sign("task"),
    sign("quote"),
    sign("table"),
    sign("image"),
    { key: "more", label: "More blocks", icon: MoreHorizontal, on: MORE.includes(ui.here as Entry["kind"]), expanded: picker?.which === "more", onPress: (anchor) => open("more", anchor) },
  ];
  const picked: MenuItem[] = (picker?.which === "heading" ? HEADINGS : MORE).map((kind) => {
    const one = entry(kind as Entry["kind"]);
    return { kind: "act", label: one.label, icon: one.icon, onPick: () => put(one.kind) };
  });

  useLayoutEffect(() => {
    const own = docked.current?.getBoundingClientRect();
    const over = own !== undefined && [...(wrap.current?.querySelectorAll(".te-bar") ?? [])].some((one) => {
      const box = one.getBoundingClientRect();
      return box.bottom > own.top && box.top < own.bottom && box.right > own.left && box.left < own.right;
    });
    setUnder(over);
  }, [ui, address]);

  const bar = ui.bar;
  useDismissible("menu", () => {
    if (address !== null) setAddress(null);
    else if (editor !== null) editor.view.dispatch(editor.state.tr.setSelection(Selection.near(editor.state.selection.$to)));
    editor?.view.focus();
  }, bar !== null);
  const handleStyle: CSSProperties = { top: ui.handle?.top ?? 0 };
  const dropStyle: CSSProperties = { top: drop ?? 0 };
  const listBox = (
    <div className="te-list" role="listbox" aria-label={trigger?.sign === "/" ? "Blocks" : "Mentions"}>
      {rows.map((one, index) => (
        <div
          key={one.key}
          id={`te-row-${index}`}
          role="option"
          aria-selected={index === at}
          className={menuRow("center")}
          onPointerMove={() => index !== at && setChosen(index)}
          onPointerDown={(event) => event.preventDefault()}
          onClick={one.run}
        >
          <span className="te-mark">
            <one.icon size={16} />
          </span>
          <span className="te-name">
            <Text truncate>{one.label}</Text>
          </span>
          <Text role="caption" tone="faint">
            {one.sign}
          </Text>
        </div>
      ))}
    </div>
  );

  return (
    <div
      ref={wrap}
      className={small ? "te te-in" : editable ? (dock !== null ? "te te-writing te-docked" : "te te-writing") : "te"}
      onPointerMove={(event) => hover(event.clientY)}
      onPointerLeave={() => !touch && menu === null && drop === null && setUi((now) => ({ ...now, handle: null }))}
    >
      <div ref={host} className={small ? "te-scroll overflow-y-auto" : undefined} />
      <Chips portals={portals} onItem={editable && props.onTask !== undefined ? itemTask : undefined} />
      <div ref={anchor} className="te-anchor" style={trigger?.at} />
      {trigger !== null && rows.length > 0 && (
        <Floating key={trigger.from} anchor={anchor} role="dialog" label={trigger.sign === "/" ? "Blocks" : "Mentions"} sheet={false} cap={MENU_MAX_PX} initialFocus={() => null} onClose={() => setUi((now) => ({ ...now, trigger: null }))}>
          {listBox}
        </Floating>
      )}

      {editable && ui.handle !== null && (
        <div className="te-handle" style={handleStyle}>
          <span
            className="te-grab"
            role="button"
            tabIndex={0}
            aria-label="Block actions"
            aria-haspopup="menu"
            onPointerDown={grab}
            onKeyDown={(event) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              const at_ = event.currentTarget.getBoundingClientRect();
              setMenu({ index: ui.handle!.index, at: { x: at_.left, y: at_.bottom + 4 } });
            }}
          >
            <GripVertical size={14} />
          </span>
        </div>
      )}
      {drop !== null && <div className="te-dropline" style={dropStyle} />}
      {menu !== null && <ActionMenu at={menu.at} label="Block actions" items={blockItems(menu.index)} onClose={() => setMenu(null)} />}

      {editable && !small && dock !== null &&
        createPortal(<Dock label="Blocks" items={signs} hidden={under || (trigger !== null && rows.length > 0)} onLeave={() => editor?.view.focus()} ref={(node) => void (docked.current = node)} />, dock)}
      {picker !== null && <ActionMenu anchor={picker.anchor} label={picker.which === "heading" ? "Heading" : "More blocks"} items={picked} onClose={() => setPicker(null)} />}

      {bar !== null && (
        <div className="te-bar" role="toolbar" aria-label="Selected words" style={bar.style} onMouseDown={(event) => (event.target as HTMLElement).tagName !== "INPUT" && event.preventDefault()}>
          {address !== null ? (
            <>
              <span className="te-address">
                <Input
                  label="Link address"
                  value={address}
                  onChange={setAddress}
                  placeholder="https://"
                  size="sm"
                  autoFocus
                  verbatim
                  onKeyDown={(event) => {
                    if (event.key === "Enter") (event.preventDefault(), apply());
                    if (event.key === "Escape") {
                      event.stopPropagation();
                      setAddress(null);
                      editor?.view.focus();
                    }
                  }}
                />
              </span>
              <IconButton icon={Check} label="Set the link" size="sm" onClick={apply} />
              <IconButton icon={X} label="Cancel" size="sm" onClick={() => (setAddress(null), editor?.view.focus())} />
            </>
          ) : (
            <>
              <IconButton icon={Bold} label="Bold" size="sm" active={bar.marks.has("bold")} onClick={() => mark("bold")} />
              <IconButton icon={Italic} label="Italic" size="sm" active={bar.marks.has("italic")} onClick={() => mark("italic")} />
              <IconButton icon={Strikethrough} label="Strike" size="sm" active={bar.marks.has("strike")} onClick={() => mark("strike")} />
              <IconButton icon={Code} label="Code" size="sm" active={bar.marks.has("code")} onClick={() => mark("code")} />
              {small && <IconButton icon={SquareCode} label="Code block" size="sm" onClick={() => run(turnInto("code"))} />}
              {!small && <IconButton icon={Highlighter} label="Highlight" size="sm" active={bar.marks.has("highlight")} onClick={() => mark("highlight")} />}
              <IconButton icon={Link2} label="Link" size="sm" active={bar.marks.has("link")} onClick={() => setAddress((editor?.state.doc.nodeAt(editor.state.selection.from)?.marks.find((one) => one.type.name === "link")?.attrs["href"] as string | undefined) ?? "")} />
              {!small && (
                <span onClick={(event) => {
                  const at_ = event.currentTarget.getBoundingClientRect();
                  setKinds({ x: at_.left, y: at_.bottom + 4 });
                }}>
                  <IconButton icon={ChevronDown} label="Kind of block" size="sm" haspopup="menu" expanded={kinds !== null} />
                </span>
              )}
              <IconButton icon={List} label="Bulleted list" size="sm" active={bar.kind === "bullet"} onClick={() => run(toggleList("bullet"))} />
              {!small && <IconButton icon={ListOrdered} label="Numbered list" size="sm" active={bar.kind === "ordered"} onClick={() => run(toggleList("ordered"))} />}
              <IconButton icon={ListTodo} label="Checklist" size="sm" active={bar.kind === "task"} onClick={() => run(toggleList("task"))} />
              <IconButton icon={TextQuote} label="Quote" size="sm" active={bar.kind === "quote"} onClick={() => run(turnInto(bar.kind === "quote" ? "text" : "quote"))} />
              {props.onTask !== undefined && (
                <IconButton
                  icon={ListPlus}
                  label="Create task"
                  title="Create task"
                  size="sm"
                  onClick={() => {
                    const one = selected();
                    if (one !== null) latest.current.props.onTask?.({ kind: "selection", text: one.quote });
                  }}
                />
              )}
              {props.onComment !== undefined && (
                <IconButton
                  icon={MessageSquarePlus}
                  label="Comment"
                  title="Comment"
                  size="sm"
                  onClick={() => {
                    const one = selected();
                    if (one === null) return;
                    editor?.view.dom.blur();
                    latest.current.props.onComment?.(one);
                  }}
                />
              )}
            </>
          )}
        </div>
      )}
      {kinds !== null && editor !== null && <ActionMenu at={kinds} label="Kind of block" items={turn(topAt(editor.state.doc, editor.state.selection.from).index)} onClose={() => setKinds(null)} />}

      {ui.link !== null && editor !== null && (
        <div className="te-bar" role="toolbar" aria-label="Link" style={ui.link.style} onMouseDown={(event) => (event.target as HTMLElement).tagName !== "A" && event.preventDefault()}>
          {openableHref(ui.link.address) !== null || placeOf(ui.link.address) !== null ? (
            <a className="te-go" href={placeOf(ui.link.address) ?? ui.link.address} {...(placeOf(ui.link.address) === null && { target: "_blank", rel: "noopener noreferrer" })}>
              {ui.link.address}
            </a>
          ) : (
            <span className="te-go">{ui.link.address}</span>
          )}
          {editable && <Button size="sm" kind="quiet" onClick={() => run(unlink)}>Remove link</Button>}
        </div>
      )}

      {ui.table !== null && editor !== null && (
        <div className="te-bar" role="toolbar" aria-label="Table" style={ui.table} onMouseDown={(event) => event.preventDefault()}>
          <Button size="sm" kind="quiet" onClick={() => run(addRowAfter)}>Add row</Button>
          <Button size="sm" kind="quiet" onClick={() => run(deleteRow)}>Remove row</Button>
          <Button size="sm" kind="quiet" onClick={() => run(addColumnAfter)}>Add column</Button>
          <Button size="sm" kind="quiet" onClick={() => run(deleteColumn)}>Remove column</Button>
        </div>
      )}
    </div>
  );
}
