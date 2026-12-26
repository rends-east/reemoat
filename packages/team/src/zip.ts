import { inflateRawSync } from "node:zlib";

/** A ZIP archive read from memory: stored and deflated entries only, no ZIP64. */

export interface ZipEntry {
  name: string;
  /** What the archive says it unpacks to. */
  size: number;
  /** A symbolic link, as a Unix archive marks one: what it unpacks to is a path. */
  link: boolean;
  /** Throws `TooBig` past `max` bytes, and `Unreadable` for what cannot be unpacked. */
  read(max: number): Buffer;
}

export class Unreadable extends Error {}
export class TooBig extends Error {}

const END = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const END_BYTES = 22;
const COMMENT_MAX = 0xffff;

function unpack(bytes: Buffer, at: number, packed: number, method: number, flags: number, max: number): Buffer {
  if ((flags & 1) !== 0 || at + 30 > bytes.length || bytes.readUInt32LE(at) !== LOCAL) throw new Unreadable();
  const from = at + 30 + bytes.readUInt16LE(at + 26) + bytes.readUInt16LE(at + 28);
  if (from + packed > bytes.length) throw new Unreadable();
  const data = bytes.subarray(from, from + packed);
  if (method === 0) {
    if (data.length > max) throw new TooBig();
    return data;
  }
  if (method !== 8) throw new Unreadable();
  try {
    return inflateRawSync(data, { maxOutputLength: max + 1 });
  } catch (error) {
    if ((error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") throw new TooBig();
    throw new Unreadable();
  }
}

/** Null for what is not such an archive, or has more than `most` entries. */
export function zipEntries(bytes: Buffer, most: number): ZipEntry[] | null {
  let end = bytes.length - END_BYTES;
  const floor = Math.max(0, end - COMMENT_MAX);
  while (end >= floor && bytes.readUInt32LE(end) !== END) end -= 1;
  if (end < floor || end < 0) return null;
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  if (count > most) return null;
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i += 1) {
    if (at + 46 > bytes.length || bytes.readUInt32LE(at) !== CENTRAL) return null;
    const flags = bytes.readUInt16LE(at + 8);
    const method = bytes.readUInt16LE(at + 10);
    const packed = bytes.readUInt32LE(at + 20);
    const size = bytes.readUInt32LE(at + 24);
    const nameBytes = bytes.readUInt16LE(at + 28);
    const local = bytes.readUInt32LE(at + 42);
    if (packed === 0xffffffff || size === 0xffffffff || local === 0xffffffff) return null;
    const name = bytes.toString("utf8", at + 46, at + 46 + nameBytes);
    const link = ((bytes.readUInt32LE(at + 38) >>> 16) & 0o170000) === 0o120000;
    entries.push({ name, size, link, read: (max) => unpack(bytes, local, packed, method, flags, max) });
    at += 46 + nameBytes + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  return entries;
}
