let lookup: (id: string) => string | undefined = () => undefined;

export const setShortcutKeys = (next: (id: string) => string | undefined): void => {
  lookup = next;
};

export function shortcutAttrs(id: string | undefined): { "data-shortcut"?: string; "aria-keyshortcuts"?: string } {
  if (id === undefined) return {};
  const keys = lookup(id);
  return { "data-shortcut": id, ...(keys !== undefined && { "aria-keyshortcuts": keys }) };
}
