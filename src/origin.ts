// Which web pages may speak to this listener: only one served from this computer (Q1.655).
// A browser writes Origin itself and a page cannot forge it; a caller that sends none is a program and not a page.

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** `null` is what a sandboxed or file page sends, and is refused with every other foreign one. */
export function pageOriginAllowed(origin: string | undefined): boolean {
  if (origin === undefined) return true;
  // Such as Vite's page in development; no page from elsewhere can claim a loopback origin.
  try {
    const url = new URL(origin);
    return url.protocol === "http:" && url.origin === origin && LOOPBACK_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

/** A name rebound to this address keeps its own Host, and a same-origin GET carries no Origin to refuse. */
export function hostIsLoopback(host: string | undefined): boolean {
  if (host === undefined) return false;
  try {
    return LOOPBACK_HOSTS.has(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}

/** REEMOAT_HOST as configured: whether only this computer can reach the listener. */
export function bindIsLoopback(host: string): boolean {
  return host === "localhost" || host === "::1" || host === "[::1]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}
