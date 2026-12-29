import { createHash } from "node:crypto";
import type { Context } from "hono";
import type pg from "pg";
import { badRequest, Refusal } from "./refusal.js";

/** A picture of one's own, as an agent's and a squad's are kept and answered. */

export const AVATAR_BYTES = 256 * 1024;

export function imageType(bytes: Buffer): string | null {
  const starts = (at: number, ...wanted: number[]): boolean => wanted.every((byte, i) => bytes[at + i] === byte);
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (starts(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (bytes.subarray(0, 6).toString("latin1") === "GIF87a" || bytes.subarray(0, 6).toString("latin1") === "GIF89a") return "image/gif";
  if (bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

export async function keepImage(db: pg.PoolClient, table: "agent_avatars" | "squad_avatars", key: "agent_id" | "squad_id", id: string, bytes: Buffer): Promise<void> {
  if (bytes.length > AVATAR_BYTES) throw new Refusal(413, "payload_too_large", "an avatar is at most 256 KiB");
  const type = imageType(bytes);
  if (type === null) throw badRequest("an avatar is a PNG, JPEG, GIF or WebP image");
  const etag = createHash("sha256").update(bytes).digest("hex").slice(0, 32);
  await db.query(`INSERT INTO ${table} (${key}, type, etag, bytes) VALUES ($1, $2, $3, $4) ON CONFLICT (${key}) DO UPDATE SET type = $2, etag = $3, bytes = $4`, [id, type, etag, bytes]);
}

export function imageAnswer(c: Context<any>, found: { type: string; etag: string; bytes: Buffer }): Response {
  const headers = { etag: `"${found.etag}"`, "cache-control": "private, no-cache", "x-content-type-options": "nosniff" };
  if (c.req.header("if-none-match") === headers.etag) return c.body(null, 304, headers);
  return c.body(new Uint8Array(found.bytes), 200, { ...headers, "content-type": found.type });
}
