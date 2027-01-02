interface Md {
  type: string;
  value?: string;
  url?: string;
  alt?: string;
  children?: Md[];
  data?: { hName?: string; hProperties?: Record<string, unknown> };
  position?: { start: { offset?: number }; end: { offset?: number } };
}

const TOGGLE_OPEN = /^<details( open(?:="")?)?>\s*<summary>([\s\S]*?)<\/summary>$/;
const TOGGLE_SHUT = /^<\/details>$/;
const CALLOUT = /^\[!(note|tip|important|warning|caution)\][ \t]*(?:\n|$)/i;
const PICTURE = /^<img((?:\s+[a-z]+="[^"]*")+)\s*\/?>$/i;
const HOLDERS = new Set(["paragraph", "heading", "emphasis", "strong", "delete", "link", "tableCell"]);

const words = (value: string): Md => ({ type: "text", value });

function picture(node: Md): Md {
  const tag = PICTURE.exec((node.value ?? "").trim());
  if (tag === null) return node;
  const attrs = Object.fromEntries([...tag[1]!.matchAll(/([a-z]+)="([^"]*)"/gi)].map((hit) => [hit[1]!.toLowerCase(), hit[2]!]));
  if (attrs["src"] === undefined) return node;
  return { type: "image", url: attrs["src"], alt: attrs["alt"] ?? "", data: { hProperties: /^\d+$/.test(attrs["width"] ?? "") ? { width: Number(attrs["width"]) } : {} } };
}

function marked(children: Md[]): Md[] {
  if (!children.some((one) => one.type === "text" && one.value!.includes("=="))) return children;
  const pieces: (Md | "sign")[] = [];
  for (const one of children) {
    if (one.type !== "text") pieces.push(one);
    else {
      one.value!.split(/(?<!=)==(?!=)/).forEach((part, index) => {
        if (index > 0) pieces.push("sign");
        if (part !== "") pieces.push(words(part));
      });
    }
  }
  const space = (one: Md | "sign" | undefined, end: boolean): boolean => one === undefined || one === "sign" ? one === undefined : one.type === "break" || (one.type === "text" && (end ? /\s$/ : /^\s/).test(one.value!));
  const out: Md[] = [];
  let open = -1;
  let from = 0;
  pieces.forEach((one, at) => {
    if (one !== "sign") return void out.push(one);
    if (open >= 0 && at > open + 1 && !space(pieces[at - 1], true)) {
      out.push({ type: "emphasis", data: { hName: "mark" }, children: out.splice(from + 1) });
      out.splice(from, 1);
      open = -1;
      return;
    }
    if (!space(pieces[at + 1], false)) {
      open = at;
      from = out.length;
    }
    out.push(words("=="));
  });
  return out;
}

function callout(node: Md): Md {
  const first = node.children?.[0];
  const lead = first?.type === "paragraph" ? first.children?.[0] : undefined;
  const found = lead?.type === "text" ? CALLOUT.exec(lead.value!) : null;
  if (found === null || found === undefined) return node;
  const kind = found[1]!.toLowerCase();
  const rest = lead!.value!.slice(found[0].length);
  const inline = [...(rest === "" ? [] : [words(rest)]), ...first!.children!.slice(1)];
  if (inline[0]?.type === "break") inline.shift();
  const head: Md = { type: "paragraph", data: { hName: "div", hProperties: { className: ["md-callout-head"] } }, children: [words(kind[0]!.toUpperCase() + kind.slice(1))] };
  return { ...node, data: { hName: "div", hProperties: { className: ["md-callout"], "data-kind": kind } }, children: [head, ...(inline.length > 0 ? [{ ...first!, children: inline }] : []), ...node.children!.slice(1)] };
}

function walk(node: Md, source: string): void {
  if (node.children === undefined) return;
  const list = node.children;
  const out: Md[] = [];
  for (let at = 0; at < list.length; at += 1) {
    let one = list[at]!;
    const opened = one.type === "html" ? TOGGLE_OPEN.exec(one.value!.trim()) : null;
    if (opened !== null) {
      let depth = 1;
      let shut = at;
      while (depth > 0 && ++shut < list.length) {
        const value = list[shut]!.type === "html" ? list[shut]!.value!.trim() : "";
        if (TOGGLE_SHUT.test(value)) depth -= 1;
        else if (TOGGLE_OPEN.test(value)) depth += 1;
      }
      if (depth === 0) {
        const body: Md = { type: "root", children: list.slice(at + 1, shut) };
        walk(body, source);
        const summary: Md = { type: "paragraph", data: { hName: "summary" }, children: [words(opened[2]!.trim())] };
        out.push({ type: "blockquote", data: { hName: "details", hProperties: { open: opened[1] !== undefined } }, children: [summary, ...body.children!] });
        at = shut;
        continue;
      }
    }
    const start = one.position?.start.offset;
    const end = one.position?.end.offset;
    const math = one.type === "paragraph" && start !== undefined && end !== undefined ? /^\$\$([\s\S]+)\$\$$/.exec(source.slice(start, end).trim()) : null;
    if (math !== null) {
      out.push({ type: "paragraph", data: { hName: "div", hProperties: { className: ["md-math"] } }, children: [words(math[1]!.replace(/^[ \t]*>[ \t]?/gm, "").trim())] });
      continue;
    }
    if (one.type === "html") one = picture(one);
    if (one.type === "blockquote") one = callout(one);
    walk(one, source);
    out.push(one);
  }
  node.children = HOLDERS.has(node.type) ? marked(out) : out;
}

export function remarkDrawn(): (tree: unknown, file: unknown) => void {
  return (tree, file) => walk(tree as Md, String((file as { value?: unknown }).value ?? ""));
}
