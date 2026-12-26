/** The subset of CBOR that WebAuthn writes: integers, byte and text strings, arrays, maps and the three simple values. */
export type Cbor = number | string | boolean | null | Buffer | Cbor[] | Map<Cbor, Cbor>;

const MAX_DEPTH = 8;
const MAX_ITEMS = 64;

export class CborError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CborError";
  }
}

/** One value from the start of `bytes`, and where it ended. */
export function decodeCbor(bytes: Buffer, start = 0): { value: Cbor; end: number } {
  let at = start;
  const take = (count: number): Buffer => {
    if (count > bytes.length - at) throw new CborError("cut short");
    at += count;
    return bytes.subarray(at - count, at);
  };
  const read = (depth: number): Cbor => {
    if (depth > MAX_DEPTH) throw new CborError("nested too deeply");
    const head = take(1)[0] as number;
    const major = head >> 5;
    const info = head & 31;
    let length = info;
    if (info === 24) length = take(1).readUInt8();
    else if (info === 25) length = take(2).readUInt16BE();
    else if (info === 26) length = take(4).readUInt32BE();
    else if (info >= 27) throw new CborError("a length this reader does not take");
    if (major === 0) return length;
    if (major === 1) return -1 - length;
    if (major === 2) return Buffer.from(take(length));
    if (major === 3) return take(length).toString("utf8");
    if (major === 4 || major === 5) {
      if (length > MAX_ITEMS) throw new CborError("too many items");
      if (major === 4) return Array.from({ length }, () => read(depth + 1));
      const map = new Map<Cbor, Cbor>();
      for (let i = 0; i < length; i += 1) map.set(read(depth + 1), read(depth + 1));
      return map;
    }
    if (major === 7 && info === 20) return false;
    if (major === 7 && info === 21) return true;
    if (major === 7 && info === 22) return null;
    throw new CborError("a type this reader does not take");
  };
  const value = read(0);
  return { value, end: at };
}
