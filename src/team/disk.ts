import { statfsSync } from "node:fs";

import type { TeamDisk } from "@reemoat/protocol";

const GIB = 1024 ** 3;
const EVERY_MS = 60_000;
/** Under the smaller of the two the disk is low, or full. */
const LOW = { bytes: 30 * GIB, part: 0.15 };
const FULL = { bytes: 5 * GIB, part: 0.05 };
/** A full disk takes runs again only this far above where it stopped. */
const BACK = 1.25;

export interface Space {
  free: number;
  total: number;
}

export interface DiskOptions {
  /** A folder on each disk to watch. */
  paths: readonly string[];
  /** The disk has become low or full. */
  onLow?: () => void;
  onWarning?: (detail: string) => void;
  space?: (path: string) => Space;
}

function spaceOf(path: string): Space {
  const found = statfsSync(path);
  return { free: found.bavail * found.bsize, total: found.blocks * found.bsize };
}

const limit = (line: { bytes: number; part: number }, total: number): number => Math.min(line.bytes, total * line.part);

export class Disk {
  private readonly full = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private state: TeamDisk | null = null;
  private low = false;
  private timer: NodeJS.Timeout | null = null;

  private constructor(private readonly options: DiskOptions) {}

  static start(options: DiskOptions): Disk {
    const disk = new Disk(options);
    disk.look();
    disk.timer = setInterval(() => disk.look(), EVERY_MS);
    disk.timer.unref();
    return disk;
  }

  /** Null while nothing could be read, which holds nothing back. */
  view(): TeamDisk | null {
    return this.state;
  }

  get held(): boolean {
    return this.state?.held === true;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  look(): void {
    let worst: (Space & { left: number }) | null = null;
    let low = false;
    for (const path of this.options.paths) {
      let found: Space;
      try {
        found = (this.options.space ?? spaceOf)(path);
      } catch (error) {
        this.options.onWarning?.(`the free space at ${path} could not be read: ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      const stop = limit(FULL, found.total);
      if (found.free < stop) this.full.add(path);
      else if (found.free >= stop * BACK) this.full.delete(path);
      low ||= found.free < limit(LOW, found.total) || this.full.has(path);
      const left = found.free / Math.max(1, stop) - (this.full.has(path) ? Number.MAX_SAFE_INTEGER : 0);
      if (worst === null || left < worst.left) worst = { ...found, left };
    }
    if (worst === null) return;
    const before = this.state;
    const wasLow = this.low;
    this.low = low;
    this.state = { free: Math.floor(worst.free), total: Math.floor(worst.total), held: this.full.size > 0 };
    if (low && (!wasLow || (this.state.held && before?.held !== true))) this.options.onLow?.();
    for (const listener of this.listeners) listener();
  }

  /** Whether the disk is under the line where the machine cleans at once. */
  get isLow(): boolean {
    return this.low;
  }

  close(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.listeners.clear();
  }
}
