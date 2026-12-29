import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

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

/** The same kind of archive, written: deflated entries, names in UTF-8. */
export function makeZip(files: { name: string; data: Buffer }[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, "utf8");
    const packed = deflateRawSync(file.data);
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(0x0800, 2);
    shared.writeUInt16LE(8, 4);
    // 1 January 1980: a package says nothing of when it was made.
    shared.writeUInt16LE(0x21, 8);
    shared.writeUInt32LE(crc32(file.data), 10);
    shared.writeUInt32LE(packed.length, 14);
    shared.writeUInt32LE(file.data.length, 18);
    shared.writeUInt16LE(name.length, 22);
    const local = Buffer.alloc(4);
    local.writeUInt32LE(LOCAL, 0);
    parts.push(local, shared, name, packed);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(CENTRAL, 0);
    entry.writeUInt16LE(20, 4);
    shared.copy(entry, 6, 0, 26);
    entry.writeUInt32LE(at, 42);
    central.push(entry, name);
    at += 30 + name.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(END_BYTES);
  end.writeUInt32LE(END, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, directory, end]);
}
