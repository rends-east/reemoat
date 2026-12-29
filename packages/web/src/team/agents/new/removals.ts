/** A conversation thrown away waits a moment on this page, so that it can be taken back. */
const UNDO_MS = 8_000;
const held = new Map<string, ReturnType<typeof setTimeout>>();

export const leaving = (id: string): boolean => held.has(id);

export function removeLater(id: string, remove: () => Promise<unknown>): void {
  held.set(
    id,
    setTimeout(() => void remove().finally(() => held.delete(id)), UNDO_MS),
  );
}

export function keep(id: string): void {
  clearTimeout(held.get(id));
  held.delete(id);
}
