import { Fault } from "./types.js";

/** What the messengers' adapters share on the wire. */

export function parsed(data: unknown): any {
  try {
    return JSON.parse(String(data));
  } catch {
    return null;
  }
}

export async function capped(response: Response, max: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (response.body as AsyncIterable<Uint8Array> | null) ?? []) {
    size += chunk.length;
    if (size > max) throw new Fault("too_large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export const escaped = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
