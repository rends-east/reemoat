import { randomBytes } from "node:crypto";

const TTL_MS = 30_000;

/** One use each; held in memory, so a restart spends them all. */
export class Tickets<T> {
  private readonly held = new Map<string, { until: number; value: T }>();

  mint(value: T): string {
    const now = Date.now();
    for (const [ticket, one] of this.held) {
      if (one.until > now) break;
      this.held.delete(ticket);
    }
    const ticket = randomBytes(24).toString("base64url");
    this.held.set(ticket, { until: now + TTL_MS, value });
    return ticket;
  }

  take(ticket: string | null): T | null {
    if (ticket === null) return null;
    const one = this.held.get(ticket);
    this.held.delete(ticket);
    return one === undefined || one.until < Date.now() ? null : one.value;
  }
}
