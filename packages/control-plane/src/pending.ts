/** Short-lived, single-use values held in memory: a restart ends what was in flight, and the cap bounds an anonymous flood. */
export class Pending<T> {
  private readonly held = new Map<string, { until: number; value: T }>();

  private constructor(
    private readonly ttlMs: number,
    private readonly max: number,
    private readonly now: () => number,
  ) {}

  static create<T>(ttlMs: number, now: () => number = Date.now, max = 5000): Pending<T> {
    return new Pending<T>(ttlMs, max, now);
  }

  put(key: string, value: T): number {
    const now = this.now();
    // One lifetime for all, so insertion order is expiry order.
    for (const [id, one] of this.held) {
      if (one.until > now && this.held.size < this.max) break;
      this.held.delete(id);
    }
    this.held.set(key, { until: now + this.ttlMs, value });
    return now + this.ttlMs;
  }

  /** Looks and leaves it there, for what is tried more than once. */
  peek(key: string): T | null {
    const found = this.held.get(key);
    if (found === undefined) return null;
    if (found.until <= this.now()) {
      this.held.delete(key);
      return null;
    }
    return found.value;
  }

  take(key: string): T | null {
    const value = this.peek(key);
    this.held.delete(key);
    return value;
  }

  drop(key: string): void {
    this.held.delete(key);
  }
}
