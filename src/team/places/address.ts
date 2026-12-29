/** An address a machine fetches from, checked here whatever the server let through. */
export interface Address {
  /** As given, for git. */
  url: string;
  /** As it may be kept in a config: no password. */
  stored: string;
  /** `host/owner/name`, the same for every spelling of one repository. */
  name: string;
  /** The last part of the name, as a folder. */
  dir: string;
}

const PORTS: Record<string, string> = { http: "80", https: "443", ssh: "22", git: "9418" };
const URL_FORM = /^(https?|ssh|git):\/\/(?:([^/@]*)@)?(\[[0-9a-fA-F:.]+\]|[^/:?#[\]@]+)(?::(\d{1,5}))?\/(.+)$/i;
const SCP_FORM = /^([^/@:]+)@(\[[0-9a-fA-F:.]+\]|[^/:@[\]]+):(.+)$/;
const HOST = /^(?:\[[0-9a-fA-F:.]+\]|[A-Za-z0-9][A-Za-z0-9._-]*)$/;

function folderOf(path: string): string {
  return (path.split("/").at(-1) ?? "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[.-]+|[.-]+$/g, "").slice(0, 64) || "repository";
}

/** Null for anything else. `local` lets `file:` through, which only a proof sets. */
export function readAddress(url: string, local = false): Address | null {
  if (url.length === 0 || url.length > 2_048 || url.startsWith("-") || /[\s\p{Cc}\\]/u.test(url)) return null;
  if (local && url.startsWith("file:///")) {
    const path = url.slice("file://".length).replace(/\/+$/, "").replace(/\.git$/, "");
    return { url, stored: url, name: `local${path}`, dir: folderOf(path) };
  }
  const full = URL_FORM.exec(url);
  const scp = full === null && !url.includes("://") ? SCP_FORM.exec(url) : null;
  if (full === null && scp === null) return null;
  const scheme = full === null ? "ssh" : full[1]!.toLowerCase();
  const user = full === null ? scp![1]! : (full[2] ?? "");
  let host = (full === null ? scp![2]! : full[3]!).toLowerCase();
  let port = full?.[4] ?? "";
  const path = (full === null ? scp![3]! : full[5]!).replace(/^\/+|\/+$/g, "");
  if (user.startsWith("-") || !HOST.test(host) || path === "") return null;
  if (path.split("/").some((part) => part.startsWith("-") || part === "." || part === "..")) return null;
  if (host === "ssh.github.com") host = "github.com";
  if (port === PORTS[scheme] || host === "github.com") port = "";
  let bare = path.replace(/\.git$/, "");
  if (host === "github.com") bare = bare.toLowerCase();
  const stored = scheme.startsWith("http") ? url.replace(/^(https?:\/\/)[^/@]*@/i, "$1") : url;
  return { url, stored, name: `${host}${port === "" ? "" : `:${port}`}/${bare}`, dir: folderOf(path.replace(/\.git$/, "")) };
}
