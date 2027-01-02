export const MAX_MARKDOWN_DEPTH = 48;

const PILED = /^(?:[ \t]*(?:>|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t]))){200}/m;

export function piledUp(text: string): boolean {
  return PILED.test(text);
}

interface MdNode {
  type?: string;
  value?: unknown;
  position?: { start?: { offset?: number }; end?: { offset?: number } };
  children?: unknown[];
}

const BLOCKS = new Set(["blockquote", "list", "table", "heading", "paragraph", "code", "footnoteDefinition"]);
const SENTENCES = new Set(["paragraph", "heading", "tableCell", "emphasis", "strong", "delete", "link"]);

export function remarkShallow() {
  return (tree: unknown, file: unknown): undefined => {
    const held = (file as { value?: unknown } | null)?.value;
    const source = typeof held === "string" ? held : String(file);
    const walk: { node: MdNode; depth: number }[] = [{ node: tree as MdNode, depth: 0 }];
    for (let next = walk.pop(); next !== undefined; next = walk.pop()) {
      const { node, depth } = next;
      if (!Array.isArray(node.children)) continue;
      const sentence = SENTENCES.has(node.type ?? "");
      node.children = node.children.map((value) => {
        const child = value as MdNode;
        if (sentence && child.type === "html" && /^<br\s*\/?>$/i.test(String(child.value))) return { type: "break" };
        if (depth < MAX_MARKDOWN_DEPTH || !Array.isArray(child.children)) return child;
        const text = { type: "text", value: source.slice(child.position?.start?.offset ?? 0, child.position?.end?.offset ?? 0) };
        if (child.type === "listItem") return { ...child, children: [{ type: "paragraph", children: [text] }] };
        return BLOCKS.has(child.type ?? "") ? { type: "paragraph", children: [text] } : text;
      });
      if (depth < MAX_MARKDOWN_DEPTH) for (const child of node.children) walk.push({ node: child as MdNode, depth: depth + 1 });
    }
    return undefined;
  };
}
