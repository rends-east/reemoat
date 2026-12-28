/** The person's own order of projects; no React. */

/** What the person ordered, in their order, then the rest as they came. */
export function ordered<T extends { id: string }>(items: readonly T[], order: readonly string[]): T[] {
  const at = new Map(order.map((id, index) => [id, index]));
  const known = items.filter((one) => at.has(one.id)).sort((a, b) => at.get(a.id)! - at.get(b.id)!);
  return [...known, ...items.filter((one) => !at.has(one.id))];
}

/** The whole order after a shelf's projects were put in `next`: they come first, everything else keeps its relative place. */
export function withShelf(order: readonly string[], next: readonly string[]): string[] {
  const put = new Set(next);
  return [...next, ...order.filter((id) => !put.has(id))];
}
