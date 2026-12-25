/** What a file is and, for a picture, how large, from its own bytes. */

export interface Look {
  type: string;
  width: number | null;
  height: number | null;
}

/** Up to `length` bytes from `at`; fewer at the end. */
export type Peek = (at: number, length: number) => Promise<Buffer>;

const HEAD = 64 * 1024;
const SEGMENTS = 200;

/** Text formats a browser would take for something else than their bytes say. */
const BY_NAME: Record<string, string> = {
  svg: "image/svg+xml",
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
  json: "application/json",
  wasm: "application/wasm",
};

const starts = (head: Buffer, bytes: string | number[], at = 0): boolean => {
  const want = Buffer.from(typeof bytes === "string" ? Buffer.from(bytes, "latin1") : bytes);
  return head.length >= at + want.length && head.subarray(at, at + want.length).equals(want);
};

const sized = (type: string, width: number | null = null, height: number | null = null): Look => ({ type, width, height });

/** The first frame header of a JPEG, found by walking its segments. */
async function jpeg(peek: Peek): Promise<Look> {
  let at = 2;
  for (let i = 0; i < SEGMENTS; i += 1) {
    const segment = await peek(at, 9);
    if (segment.length < 4 || segment[0] !== 0xff) break;
    const marker = segment[1] as number;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return segment.length < 9 ? sized("image/jpeg") : sized("image/jpeg", segment.readUInt16BE(7), segment.readUInt16BE(5));
    }
    if (marker === 0xda || marker === 0xd9) break;
    at += marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8) ? 2 : 2 + segment.readUInt16BE(2);
  }
  return sized("image/jpeg");
}

function webp(head: Buffer): Look {
  const chunk = head.toString("latin1", 12, 16);
  if (chunk === "VP8 " && head.length >= 30) return sized("image/webp", head.readUInt16LE(26) & 0x3fff, head.readUInt16LE(28) & 0x3fff);
  if (chunk === "VP8L" && head.length >= 25) {
    const bits = head.readUInt32LE(21);
    return sized("image/webp", (bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (chunk === "VP8X" && head.length >= 30) return sized("image/webp", head.readUIntLE(24, 3) + 1, head.readUIntLE(27, 3) + 1);
  return sized("image/webp");
}

async function binary(head: Buffer, peek: Peek): Promise<Look | null> {
  if (starts(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return head.length >= 24 ? sized("image/png", head.readUInt32BE(16), head.readUInt32BE(20)) : sized("image/png");
  }
  if (starts(head, [0xff, 0xd8, 0xff])) return jpeg(peek);
  if (starts(head, "GIF87a") || starts(head, "GIF89a")) return head.length >= 10 ? sized("image/gif", head.readUInt16LE(6), head.readUInt16LE(8)) : sized("image/gif");
  if (starts(head, "RIFF") && starts(head, "WEBP", 8)) return webp(head);
  if (starts(head, "RIFF") && starts(head, "WAVE", 8)) return sized("audio/wav");
  if (starts(head, "BM") && starts(head, [0, 0, 0, 0], 6)) return sized("image/bmp");
  if (starts(head, "%PDF-")) return sized("application/pdf");
  if (starts(head, "PK\u0003\u0004")) return sized("application/zip");
  if (starts(head, [0x1f, 0x8b, 0x08])) return sized("application/gzip");
  if (starts(head, "ftyp", 4)) return boxed(head);
  if (starts(head, [0x1a, 0x45, 0xdf, 0xa3])) return sized("video/webm");
  if (starts(head, "OggS")) return sized("audio/ogg");
  if (starts(head, "fLaC")) return sized("audio/flac");
  if (starts(head, "ID3") && (head[3] ?? 0xff) < 5) return sized("audio/mpeg");
  return null;
}

const HEIC = ["heic", "heix", "hevc", "hevx", "heim", "heis"];
const AVIF = ["avif", "avis"];

/** An `ftyp` box holds pictures and sound as well as video: its brands say which. */
function boxed(head: Buffer): Look {
  const brand = head.toString("latin1", 8, 12);
  if (HEIC.includes(brand)) return sized("image/heic");
  if (AVIF.includes(brand)) return sized("image/avif");
  if (brand === "mif1" || brand === "msf1") {
    // The compatible brands follow the minor version, to the end of the box.
    const end = Math.min(head.readUInt32BE(0), head.length);
    for (let at = 16; at + 4 <= end; at += 4) if (AVIF.includes(head.toString("latin1", at, at + 4))) return sized("image/avif");
    return sized("image/heic");
  }
  if (brand === "qt  ") return sized("video/quicktime");
  return sized(brand === "M4A " ? "audio/mp4" : "video/mp4");
}

/** UTF-8 or marked UTF-16 with no control bytes a text would not hold. */
function textual(head: Buffer, cut: boolean): boolean {
  if (starts(head, [0xff, 0xfe]) || starts(head, [0xfe, 0xff])) return true;
  for (const byte of head) if (byte < 0x20 && byte !== 9 && byte !== 10 && byte !== 12 && byte !== 13 && byte !== 27) return false;
  try {
    // A character cut in two by the end of what was read is not a fault.
    new TextDecoder("utf-8", { fatal: true }).decode(head, { stream: cut });
    return true;
  } catch {
    return false;
  }
}

export async function lookAt(peek: Peek, name: string): Promise<Look> {
  const head = await peek(0, HEAD);
  const known = await binary(head, peek);
  if (known !== null) return known;
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  if (Object.hasOwn(BY_NAME, extension)) return sized(BY_NAME[extension] as string);
  return sized(textual(head, head.length === HEAD) ? "text/plain" : "application/octet-stream");
}
