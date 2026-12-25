import { randomBytes } from "node:crypto";

const TTL_MS = 30_000;

/** Held in memory, so a restart spends them all. */
export class Tickets<T> {
  private readonly held = new Map<string, { until: number; value: T }>();

  constructor(private readonly ttlMs = TTL_MS) {}

  mint(value: T): string {
    const now = Date.now();
    for (const [ticket, one] of this.held) {
      if (one.until > now) break;
      this.held.delete(ticket);
    }
    const ticket = randomBytes(24).toString("base64url");
    this.held.set(ticket, { until: now + this.ttlMs, value });
    return ticket;
  }

  /** For a ticket good for many uses. */
  peek(ticket: string): T | null {
    const one = this.held.get(ticket);
    return one === undefined || one.until < Date.now() ? null : one.value;
  }

  /** For a ticket good once. */
  take(ticket: string | null): T | null {
    if (ticket === null) return null;
    const one = this.held.get(ticket);
    this.held.delete(ticket);
    return one === undefined || one.until < Date.now() ? null : one.value;
  }
}
