const OPENABLE = new Set(["http:", "https:", "mailto:"]);

export function openableHref(href: string | undefined): string | null {
  if (href === undefined) return null;
  const trimmed = href.trim();
  if (trimmed.length === 0) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  return OPENABLE.has(parsed.protocol) ? trimmed : null;
}

const FILE_ENDINGS = new Set(["cc", "md", "mov", "pl", "ps", "py", "rs", "sh", "so", "zip"]);
const NAMES_A_SITE = /^(https?:\/\/)?((?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+(\p{L}{2,}))(?::\d+)?(?=[/?#]|$)/iu;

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

export const BOARD_DOCS_URL = "https://reemoat.com/docs/board";
