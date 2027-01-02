import { at, round, type Parts, type View } from "./parts/timeline";

export const PAGE_END = 1056;

export function edgeParts(view: View, opacity: number): Parts {
  const edge = (on: boolean): Parts[string] => ({ move: at(view.x, view.y, ` scale(${round(view.w / 460, 10000)})`), opacity: on ? opacity : 0 });
  return { "edge.left": edge(view.x > 4), "edge.right": edge(view.x + view.w < PAGE_END - 4) };
}
