/** A chosen or dropped folder as one stored ZIP; no React. The limits are the server's. */
export const MAX_ARCHIVE = 16 * 1024 * 1024;
export const MAX_FILE = 1024 * 1024;
export const MAX_FILES = 512;

export interface PackFile {
  /** Its path inside the folder, the folder's own name left out. */
  path: string;
  data: Uint8Array;
}

const TABLE = Array.from({ length: 256 }, (_, at) => {
  let value = at;
  for (let bit = 0; bit < 8; bit += 1) value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

const head = (bytes: number, fields: readonly (readonly [at: number, width: 2 | 4, value: number])[]): Uint8Array => {
  const out = new Uint8Array(bytes);
  const view = new DataView(out.buffer);
  for (const [at, width, value] of fields) width === 2 ? view.setUint16(at, value, true) : view.setUint32(at, value, true);
  return out;
};

export function packZip(files: readonly PackFile[]): Blob {
  const parts: BlobPart[] = [];
  const central: BlobPart[] = [];
  let at = 0;
  let listed = 0;
  for (const file of files) {
    const name = new TextEncoder().encode(file.path);
    const crc = crc32(file.data);
    const size = file.data.length;
    // Stored, names in UTF-8, dated 1 January 1980.
    parts.push(head(30, [[0, 4, 0x04034b50], [4, 2, 20], [6, 2, 0x0800], [12, 2, 0x21], [14, 4, crc], [18, 4, size], [22, 4, size], [26, 2, name.length]]) as BlobPart, name as BlobPart, file.data as BlobPart);
    central.push(head(46, [[0, 4, 0x02014b50], [4, 2, 20], [6, 2, 20], [8, 2, 0x0800], [14, 2, 0x21], [16, 4, crc], [20, 4, size], [24, 4, size], [28, 2, name.length], [42, 4, at]]) as BlobPart, name as BlobPart);
    at += 30 + name.length + size;
    listed += 46 + name.length;
  }
  const end = head(22, [[0, 4, 0x06054b50], [8, 2, files.length], [10, 2, files.length], [12, 4, listed], [16, 4, at]]);
  return new Blob([...parts, ...central, end as BlobPart], { type: "application/zip" });
}

/** Why a folder cannot be sent, or null. */
export function packRefusal(files: readonly { path: string; size: number }[]): string | null {
  if (files.length === 0) return "That folder is empty.";
  if (files.length > MAX_FILES) return `A package holds up to ${MAX_FILES} files.`;
  const big = files.find((one) => one.size > MAX_FILE);
  if (big !== undefined) return `${big.path} is over 1 MB.`;
  return files.reduce((sum, one) => sum + one.size, 0) > MAX_ARCHIVE ? "A package holds up to 16 MB." : null;
}

/** Paths as the system gives them begin with the folder's own name; dot files are not part of a package. */
export function inside(paths: readonly string[]): (string | null)[] {
  return paths.map((path) => {
    const parts = path.replace(/^\/+/, "").split("/");
    const rest = parts.length > 1 ? parts.slice(1) : parts;
    return rest.some((part) => part.startsWith(".") || part === "__MACOSX") ? null : rest.join("/");
  });
}
