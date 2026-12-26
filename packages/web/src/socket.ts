export const CLOSE_REDIAL = 4990;

/** Smaller than TOKEN_RENEW_MARGIN_MS, so the token is already fresh when the socket rotates. */
export const SOCKET_ROTATE_MARGIN_MS = 60_000;

export function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    const out = new Uint8Array(binary.length);
    for (let at = 0; at < binary.length; at += 1) out[at] = binary.charCodeAt(at);
    return out;
  } catch {
    return null;
  }
}

/** The WebSocket members the app uses, typed with DOM events so a real WebSocket satisfies it; only a run's attach sends (Q5.122). */
export interface StreamSocket {
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
  send(data: string): void;
  close(): void;
}

export function closeQuietly(socket: StreamSocket | null): void {
  if (socket === null) return;
  socket.onmessage = null;
  socket.onclose = null;
  socket.onerror = null;
  try {
    socket.close();
  } catch {
    // Already closing or closed.
  }
}
