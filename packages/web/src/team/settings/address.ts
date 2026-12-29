/** A setting's address: the section, its tab where it has tabs, then the row's own words. */
export const slugOf = (title: string): string => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");

/** Sections whose third part may name a tab, and sections whose third part names one item. */
const TABS: Partial<Record<string, readonly string[]>> = { labels: ["properties"], access: ["log", "keys"], members: ["all", "members", "guests", "invitations", "links"] };
const ITEMS = new Set(["processes", "quick-actions", "mcp"]);
/** Sections that hold both rows and pages of their own, and how a page's part is known. */
const PAGES: Partial<Record<string, RegExp>> = { labels: /^p-.+$/, code: /^(account|token|repo(-\d+)?|a-.+|c-.+)$/, "server-settings": /^(github|git)$/, messaging: /^(connect(-[a-z]+)?|b_.+)$/ };

export function splitSetting(section: string, id: string | null, sub: string | undefined): { tab: string | null; row: string | null } {
  if (id === null) return { tab: null, row: null };
  if (TABS[section]?.includes(id) === true) return { tab: id, row: sub ?? null };
  return ITEMS.has(section) || PAGES[section]?.test(id) === true ? { tab: id, row: null } : { tab: null, row: id };
}
