import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

export type Needs = Readonly<Record<string, number>>;

export const sameNeeds = (a: Needs, b: Needs): boolean => Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([id, width]) => b[id] === width);

function naturalWidths(table: HTMLTableElement, ids: readonly string[], nominal: number): Needs | null {
  const full = (row: HTMLTableRowElement): boolean => row.cells.length >= ids.length;
  const head = [...(table.tHead?.rows ?? [])].find(full);
  const row = [...table.tBodies].flatMap((body) => [...body.rows]).find(full) ?? head;
  if (row === undefined) return null;
  const sized = [table, ...table.querySelectorAll<HTMLElement>("col, th")];
  const held = sized.map((node) => [node, node.getAttribute("style")] as const);
  for (const node of sized) node.style.width = "";
  table.style.setProperty("--pad", `${nominal / 2}px`);
  table.style.tableLayout = "auto";
  table.style.width = "max-content";
  const range = document.createRange();
  const needs = Object.fromEntries(
    ids.flatMap((id, at) => {
      const heading = head?.cells[at];
      if (heading !== undefined) range.selectNodeContents(heading);
      return [
        [id, Math.max(0, (row.cells[at]?.getBoundingClientRect().width ?? 0) - nominal + 0.05)],
        [`~${id}`, heading === undefined ? 0 : range.getBoundingClientRect().width],
      ];
    }),
  );
  for (const [node, style] of held) {
    if (style === null) node.removeAttribute("style");
    else node.setAttribute("style", style);
  }
  return needs;
}

export function useColumnNeeds(table: RefObject<HTMLTableElement | null>, ids: readonly string[], inset?: number): Needs {
  const [needs, setNeeds] = useState<Needs>({});
  const [letters, setLetters] = useState(0);
  const seen = useRef("");
  useEffect(() => {
    const again = (): void => setLetters((count) => count + 1);
    void document.fonts?.ready.then(again);
    document.fonts?.addEventListener("loadingdone", again);
    return () => document.fonts?.removeEventListener("loadingdone", again);
  }, []);
  useLayoutEffect(() => {
    const node = table.current;
    if (node === null) return;
    const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const nominal = inset ?? root;
    const style = getComputedStyle(node);
    const sign = [ids.join(), root, nominal, letters, style.fontFamily, style.letterSpacing, node.getElementsByTagName("*").length, node.textContent].join("|");
    if (sign === seen.current) return;
    const next = naturalWidths(node, ids, nominal);
    if (next === null) return;
    seen.current = sign;
    setNeeds((before) => (sameNeeds(before, next) ? before : next));
  });
  return needs;
}
