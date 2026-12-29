/** How the blocks that are more than text are drawn. What needs the app's state is left to React, in a portal. */
import { CHECKBOX_BOX } from "@reemoat/ui";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView, type NodeView, type NodeViewConstructor } from "@tiptap/pm/view";
import { CALLOUTS } from "./schema.js";

export interface Portal {
  key: string;
  dom: HTMLElement;
  kind: "mention" | "file" | "item";
  node: Node;
  pos(): number | undefined;
}

/** What the views take from the component holding them. */
export interface Around {
  show(portal: Portal): void;
  drop(key: string): void;
  /** A link that opens an attachment, asked when the picture is drawn. */
  fileUrl(id: string): Promise<string>;
}

let made = 0;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const out = document.createElement(tag);
  if (className !== undefined) out.className = className;
  if (text !== undefined) out.textContent = text;
  return out;
};

/** A view whose inside is React's. */
function held(around: Around, kind: Portal["kind"], node: Node, dom: HTMLElement, getPos: () => number | undefined): { show(next: Node): void; drop(): void } {
  const key = `p${(made += 1)}`;
  const show = (next: Node): void => around.show({ key, dom, kind, node: next, pos: getPos });
  show(node);
  return { show, drop: () => around.drop(key) };
}

const ATTACHMENT = /^attachment:\/\/([\w-]+)$/;

function chip(around: Around, kind: "mention" | "file"): NodeViewConstructor {
  return (node, _view, getPos) => {
    const dom = el("span", kind === "file" ? "te-file" : "te-mention");
    dom.contentEditable = "false";
    const portal = held(around, kind, node, dom, getPos);
    return {
      dom,
      update: (next) => (next.type === node.type ? (portal.show(next), true) : false),
      stopEvent: () => false,
      ignoreMutation: () => true,
      destroy: portal.drop,
    };
  };
}

/** A picture. Only one of the workspace's own is fetched: an address elsewhere would tell its owner who reads here. */
function picture(around: Around): NodeViewConstructor {
  return (first, view, getPos) => {
    let node = first;
    const dom = el("span", "te-picture");
    const image = el("img");
    const words = el("span", "te-alt");
    const grip = el("span", "te-grip");
    grip.setAttribute("aria-hidden", "true");
    dom.append(image, words, grip);
    let shown = "";
    const draw = (): void => {
      const { src, alt, width } = node.attrs as { src: string; alt: string; width: number | null };
      image.alt = alt;
      image.style.width = width === null ? "" : `${width}px`;
      const id = ATTACHMENT.exec(src)?.[1];
      words.textContent = alt || "image";
      dom.classList.toggle("te-away", id === undefined);
      if (id === undefined || shown === src) return;
      shown = src;
      around.fileUrl(id).then(
        (url) => void (image.src = url),
        () => {
          dom.classList.add("te-away");
          words.textContent = `${alt || "A picture"} is no longer here`;
        },
      );
    };
    draw();
    grip.addEventListener("pointerdown", (event) => {
      if (!view.editable) return;
      event.preventDefault();
      event.stopPropagation();
      grip.setPointerCapture(event.pointerId);
      const start = event.clientX;
      const from = image.getBoundingClientRect().width;
      const most = (dom.parentElement ?? view.dom).getBoundingClientRect().width;
      let width = from;
      const move = (next: PointerEvent): void => {
        width = Math.round(Math.min(most, Math.max(64, from + next.clientX - start)));
        image.style.width = `${width}px`;
      };
      const done = (): void => {
        grip.removeEventListener("pointermove", move);
        grip.removeEventListener("pointerup", done);
        const pos = getPos();
        if (pos !== undefined && width !== from) view.dispatch(view.state.tr.setNodeAttribute(pos, "width", width));
      };
      grip.addEventListener("pointermove", move);
      grip.addEventListener("pointerup", done);
    });
    return {
      dom,
      update: (next) => {
        if (next.type !== node.type) return false;
        node = next;
        draw();
        return true;
      },
      stopEvent: (event) => event.target === grip,
      ignoreMutation: () => true,
    };
  };
}

function item(around: Around): NodeViewConstructor {
  return (first, view, getPos) => {
    let node = first;
    const task = node.attrs["checked"] !== null;
    const dom = el("li", task ? "te-task" : undefined);
    if (!task) return { dom, contentDOM: dom, update: (next) => next.type === node.type && next.attrs["checked"] === null };
    const box = el("input", `tap ${CHECKBOX_BOX}`);
    box.type = "checkbox";
    const hit = el("label", "te-box");
    hit.contentEditable = "false";
    hit.append(box);
    const body = el("div", "te-item");
    const tail = el("span", "te-make");
    tail.contentEditable = "false";
    dom.append(hit, body, tail);
    const portal = held(around, "item", node, tail, getPos);
    const draw = (): void => {
      box.checked = node.attrs["checked"] === true;
      box.disabled = !view.editable;
      box.setAttribute("aria-label", node.firstChild?.textContent || "Task");
    };
    draw();
    box.addEventListener("change", () => {
      if (!view.editable) return draw();
      const pos = getPos();
      if (pos !== undefined) view.dispatch(view.state.tr.setNodeAttribute(pos, "checked", box.checked));
    });
    return {
      dom,
      contentDOM: body,
      update: (next) => {
        if (next.type !== node.type || next.attrs["checked"] === null) return false;
        node = next;
        draw();
        portal.show(next);
        return true;
      },
      stopEvent: (event) => hit.contains(event.target as globalThis.Node) || tail.contains(event.target as globalThis.Node),
      ignoreMutation: (mutation) => mutation.type !== "selection" && !body.contains(mutation.target),
      destroy: portal.drop,
    };
  };
}

/** Unfolding is looking, not writing: the text keeps what it said. */
const toggle: NodeViewConstructor = (node) => {
  const dom = el("div", "te-toggle");
  const button = el("button", "te-fold");
  button.type = "button";
  button.contentEditable = "false";
  const body = el("div", "te-toggle-body");
  dom.append(button, body);
  const set = (open: boolean): void => {
    dom.classList.toggle("te-open", open);
    button.setAttribute("aria-expanded", String(open));
    button.setAttribute("aria-label", open ? "Fold" : "Unfold");
  };
  set(node.attrs["open"] === true);
  button.addEventListener("click", () => set(!dom.classList.contains("te-open")));
  button.addEventListener("mousedown", (event) => event.preventDefault());
  return {
    dom,
    contentDOM: body,
    update: (next) => next.type === node.type,
    stopEvent: (event) => event.target === button,
    ignoreMutation: (mutation) => mutation.type !== "selection" && !body.contains(mutation.target),
  };
};

const CALLOUT_NAME: Record<string, string> = { note: "Note", tip: "Tip", important: "Important", warning: "Warning", caution: "Caution" };

const callout: NodeViewConstructor = (first, view, getPos) => {
  let node = first;
  const dom = el("div", "te-callout");
  const head = el("button", "te-callout-head");
  head.type = "button";
  head.contentEditable = "false";
  const body = el("div");
  dom.append(head, body);
  const draw = (): void => {
    const kind = node.attrs["kind"] as string;
    dom.dataset["kind"] = kind;
    head.textContent = CALLOUT_NAME[kind] ?? kind;
    head.disabled = !view.editable;
  };
  draw();
  // A press goes to the next of the five.
  head.addEventListener("click", () => {
    const pos = getPos();
    const next = CALLOUTS[(CALLOUTS.indexOf(node.attrs["kind"] as (typeof CALLOUTS)[number]) + 1) % CALLOUTS.length]!;
    if (pos !== undefined) view.dispatch(view.state.tr.setNodeAttribute(pos, "kind", next));
  });
  return {
    dom,
    contentDOM: body,
    update: (next) => {
      if (next.type !== node.type) return false;
      node = next;
      draw();
      return true;
    },
    stopEvent: (event) => event.target === head,
    ignoreMutation: (mutation) => mutation.type !== "selection" && !body.contains(mutation.target),
  };
};

let diagrams = 0;

async function diagram(source: string, into: HTMLElement): Promise<void> {
  const { default: mermaid } = await import("mermaid");
  const dark = document.documentElement.dataset["theme"] === "dark";
  mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "neutral", fontFamily: "inherit" });
  const id = `te-diagram-${(diagrams += 1)}`;
  try {
    const { svg } = await mermaid.render(id, source);
    into.innerHTML = svg;
  } finally {
    document.getElementById(`d${id}`)?.remove();
  }
}

async function formula(source: string, into: HTMLElement): Promise<void> {
  const [{ default: katex }] = await Promise.all([import("katex"), import("katex/dist/katex.min.css")]);
  katex.render(source, into, { displayMode: true, throwOnError: true, trust: false });
}

/** A code block; a diagram or a formula is drawn under its source, which shows while the caret is in it. */
function literal(around: "code" | "math"): NodeViewConstructor {
  return (first, view, getPos): NodeView => {
    let node = first;
    const dom = el("div", "te-code");
    const lang = el("input", "te-lang");
    lang.setAttribute("aria-label", "Language");
    lang.placeholder = "language";
    lang.spellcheck = false;
    lang.autocapitalize = "off";
    const pre = el("pre", "overflow-x-auto");
    const code = el("code");
    code.spellcheck = false;
    pre.append(code);
    const drawn = el("div", "te-drawn overflow-x-auto");
    drawn.contentEditable = "false";
    dom.append(pre, drawn);
    if (around === "code") dom.append(lang);
    let last: string | null = null;
    let waiting = 0;
    const draw = (): void => {
      const language = (node.attrs["lang"] as string | undefined) ?? "";
      if (document.activeElement !== lang) lang.value = language;
      lang.disabled = !view.editable;
      const kind = around === "math" ? "math" : language === "mermaid" ? "mermaid" : null;
      dom.classList.toggle("te-graph", kind !== null);
      const source = node.textContent;
      dom.classList.toggle("te-blank", source.trim() === "");
      const wanted = kind === null ? null : `${kind}\n${source}`;
      if (wanted === last) return;
      last = wanted;
      window.clearTimeout(waiting);
      if (kind === null || source.trim() === "") return void drawn.replaceChildren();
      waiting = window.setTimeout(() => {
        const box = el("div");
        (kind === "math" ? formula(source, box) : diagram(source, box)).then(
          () => {
            if (last === wanted) drawn.replaceChildren(box);
          },
          (cause) => {
            if (last !== wanted) return;
            drawn.replaceChildren(el("p", "te-wrong", cause instanceof Error ? cause.message.split("\n")[0]! : "This cannot be drawn."));
          },
        );
      }, 200);
    };
    draw();
    lang.addEventListener("change", () => {
      const pos = getPos();
      if (pos !== undefined) view.dispatch(view.state.tr.setNodeAttribute(pos, "lang", lang.value.trim()));
    });
    lang.addEventListener("keydown", (event) => {
      if (event.key === "Enter") view.focus();
    });
    drawn.addEventListener("mousedown", (event) => {
      const pos = getPos();
      if (!view.editable || pos === undefined) return;
      event.preventDefault();
      view.dispatch(view.state.tr.setSelection((view.state.selection.constructor as unknown as { near(at: ReturnType<typeof view.state.doc.resolve>): typeof view.state.selection }).near(view.state.doc.resolve(pos + 1))));
      view.focus();
    });
    return {
      dom,
      contentDOM: code,
      update: (next) => {
        if (next.type !== node.type) return false;
        node = next;
        draw();
        return true;
      },
      stopEvent: (event) => event.target === lang,
      ignoreMutation: (mutation) => mutation.type !== "selection" && !code.contains(mutation.target),
      destroy: () => window.clearTimeout(waiting),
    };
  };
}

export function nodeViews(around: Around): Record<string, NodeViewConstructor> {
  return {
    mention: chip(around, "mention"),
    file: chip(around, "file"),
    image: picture(around),
    listItem: item(around),
    toggle,
    callout,
    codeBlock: literal("code"),
    mathBlock: literal("math"),
  };
}

/** Marks the blocks the caret stands in: a drawn source shows itself, a folded block opens. */
export const inside = new Plugin({
  key: new PluginKey("inside"),
  props: {
    decorations: (state: EditorState) => {
      const { $from } = state.selection;
      const out: Decoration[] = [];
      for (let depth = 1; depth <= $from.depth; depth += 1) {
        const name = $from.node(depth).type.name;
        const opens = name === "toggle" && $from.index(depth) > 0;
        if (opens || name === "codeBlock" || name === "mathBlock") out.push(Decoration.node($from.before(depth), $from.after(depth), { class: opens ? "te-open" : "te-within" }));
      }
      return out.length === 0 ? null : DecorationSet.create(state.doc, out);
    },
  },
});

export type { EditorView };
