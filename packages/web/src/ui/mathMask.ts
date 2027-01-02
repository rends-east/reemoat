import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

interface Node {
  type: string;
  children?: Node[] | undefined;
  position?: { start: { offset?: number | undefined }; end: { offset?: number | undefined } } | undefined;
}

const plain = unified().use(remarkParse).use(remarkGfm);
const from = (node: Node): number => node.position!.start.offset!;
const to = (node: Node): number => node.position!.end.offset!;
const lf = (text: string): string => text.replace(/\r\n?/g, "\n");

export const FORMULA = "reemoatformula";

export function fencedMath(source: string): string {
  const { masked, math } = maskMath(source, (text) => plain.parse(text) as Node);
  let out = "";
  let done = 0;
  for (const [start, text] of [...math].sort((a, b) => a[0] - b[0])) {
    const end = masked.indexOf("?>", start) + 2;
    const fence = "~".repeat(Math.max(3, ...[...text.matchAll(/~+/g)].map((hit) => hit[0].length + 1)));
    out += `${source.slice(done, start)}${fence}${FORMULA}\n${text}\n${fence}`;
    done = end;
  }
  return out + source.slice(done);
}

export function maskMath(source: string, parse: (text: string) => Node): { masked: string; math: Map<number, string> } {
  if (!/^\$\$/m.test(source)) return { masked: source, math: new Map() };
  let found = hideMath(source, source, parse);
  if ([...found.math.values()].some((text) => /```|~~~/.test(text))) found = hideMath(source, found.masked, parse);
  return found;
}

function hideMath(source: string, seen: string, parse: (text: string) => Node): { masked: string; math: Map<number, string> } {
  const math = new Map<number, string>();
  const code: [number, number][] = [];
  const walk = (node: Node): void => {
    if (node.type === "code" || node.type === "html") code.push([from(node), to(node)]);
    else node.children?.forEach(walk);
  };
  walk(parse(seen));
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
