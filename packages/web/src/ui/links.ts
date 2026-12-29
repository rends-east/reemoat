// Not `markdown.ts`: that would collide with `Markdown.tsx` on a case-insensitive filesystem.

/** Any other scheme would launch a program named by an agent-chosen string. */
const OPENABLE = new Set(["http:", "https:", "mailto:"]);

/**
 * Relative links, which react-markdown passes through, draw as text: an agent's path means nothing on this origin.
 * `null` rather than `""`, which would navigate to the current page.
 */
export function openableHref(href: string | undefined): string | null {
  if (href === undefined) return null;
  const trimmed = href.trim();
  if (trimmed.length === 0) return null;
  let parsed: URL;
  try {
    // No base, so anything relative throws — which is the branch that matters.
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  return OPENABLE.has(parsed.protocol) ? trimmed : null;
}

/** Endings that are a file's name far more often than a site's. */
const FILE_ENDINGS = new Set(["cc", "md", "mov", "pl", "ps", "py", "rs", "sh", "so", "zip"]);
const NAMES_A_SITE = /^(https?:\/\/)?((?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+(\p{L}{2,}))(?::\d+)?(?=[/?#]|$)/iu;

/** The site a link goes to, where its own words name another one; null where they name none, or that one (Q3.774). */
export function otherSite(label: string, target: string): string | null {
  const named = NAMES_A_SITE.exec(label.trim());
  if (named === null) return null;
  const said = named[2]!.toLowerCase();
  if (named[1] === undefined && !said.startsWith("www.") && FILE_ENDINGS.has(named[3]!.toLowerCase())) return null;
  let to: URL;
  let from: URL;
  try {
    to = new URL(target);
    from = new URL(`https://${said}`);
  } catch {
    return null;
  }
  if (to.protocol === "mailto:") return null;
  const bare = (host: string): string => host.replace(/^www\./, "");
  return bare(from.hostname) === bare(to.hostname) ? null : to.host;
}

/** The board's documentation, linked from Edit board before the page exists, on the owner's word (Q3.743, Q7.165). */
export const BOARD_DOCS_URL = "https://reemoat.com/docs/board";
