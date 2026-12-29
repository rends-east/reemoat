/** Code coloured by its language, as decorations: the text itself stays plain. */
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { LANGUAGES, resolveLanguage } from "../../ui/fenceLanguage.js";

type Span = { from: number; to: number; class: string };

const loaded = new Map<string, Promise<unknown>>();
const known = new WeakMap<Node, Span[]>();
const key = new PluginKey<DecorationSet>("colours");

async function spans(language: string, source: string): Promise<Span[]> {
  const { default: highlight } = await import("highlight.js/lib/core");
  let wanted = loaded.get(language);
  if (wanted === undefined) loaded.set(language, (wanted = LANGUAGES[language]!().then((found) => highlight.registerLanguage(language, found.default as never))));
  await wanted;
  const box = document.createElement("template");
  box.innerHTML = highlight.highlight(source, { language, ignoreIllegals: true }).value;
  const out: Span[] = [];
  let at = 0;
  const walk = (node: globalThis.Node, classes: string): void => {
    if (node.nodeType === 3) {
      const size = node.textContent!.length;
      if (classes !== "") out.push({ from: at, to: at + size, class: classes });
      at += size;
      return;
    }
    const own = node instanceof Element ? node.getAttribute("class") : null;
    node.childNodes.forEach((child) => walk(child, own === null ? classes : `${classes} ${own}`.trim()));
  };
  walk(box.content, "");
  return out;
}

function paint(doc: Node): DecorationSet {
  const out: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== "codeBlock") return !node.isTextblock;
    for (const one of known.get(node) ?? []) out.push(Decoration.inline(pos + 1 + one.from, pos + 1 + one.to, { class: one.class }));
    return false;
  });
  return DecorationSet.create(doc, out);
}

export const colours = new Plugin<DecorationSet>({
  key,
  state: {
    init: (_config, state) => paint(state.doc),
    apply: (tr, held) => (tr.getMeta(key) === true ? paint(tr.doc) : held.map(tr.mapping, tr.doc)),
  },
  props: { decorations: (state) => key.getState(state) },
  view: (view) => {
    let live = true;
    const look = (): void => {
      view.state.doc.descendants((node) => {
        if (node.type.name !== "codeBlock") return !node.isTextblock;
        const language = resolveLanguage(((node.attrs["lang"] as string) ?? "").split(" ")[0]!);
        if (known.has(node) || language === null || language === undefined || LANGUAGES[language] === undefined || node.textContent.length > 20_000) return false;
        known.set(node, []);
        void spans(language, node.textContent).then((found) => {
          known.set(node, found);
          if (live) view.dispatch(view.state.tr.setMeta(key, true).setMeta("addToHistory", false));
        });
        return false;
      });
    };
    look();
    return { update: look, destroy: () => void (live = false) };
  },
});
