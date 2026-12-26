import { isTransportFailure, meansLater, type ApiError } from "./http";
import type { OfflineReason } from "./machine";
import { monotonicNow } from "./wake";

/** How long a message that may have arrived is asked again before its words go back to the box: a daemon restarting, a lift, a change of network. */
export const ASK_AGAIN_FOR_MS = 60_000;
/** How long one that never left waits for the link: what a request takes to time out, so a machine that is off is said to be no later than before. */
export const HOLD_UNSENT_FOR_MS = 15_000;
const ASK_AGAIN_AFTER_MS = [1_000, 2_000, 4_000];
const THEN_EVERY_MS = 5_000;

export interface ResendClock {
  now: () => number;
  wait: (ms: number) => Promise<void>;
}

const CLOCK: ResendClock = {
  now: monotonicNow,
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Asks until something answers. Once a request has died on the wire nobody can say whether it arrived, and the daemon knows the
 * send by its key (Q5.123); that failure is then what is thrown, since a later "not reachable" would claim the message never left.
 */
export async function askAgain<T>(ask: () => Promise<T>, arrived: () => boolean, clock: ResendClock = CLOCK): Promise<T> {
  let lost: unknown = null;
  let until = clock.now() + HOLD_UNSENT_FOR_MS;
  for (let tries = 0; ; tries += 1) {
    let failure: unknown;
    try {
      return await ask();
    } catch (error) {
      if (isTransportFailure(error)) {
        if (lost === null) until = clock.now() + ASK_AGAIN_FOR_MS;
        lost ??= error;
      } else if (!linkMayReturn(error)) {
        throw error;
      }
      failure = lost ?? error;
    }
    const after = ASK_AGAIN_AFTER_MS[tries] ?? THEN_EVERY_MS;
    if (arrived() || clock.now() + after > until) throw failure;
    await clock.wait(after);
    if (arrived()) throw failure;
  }
}

const LINK_REASONS: readonly OfflineReason[] = ["no_route", "cp_unreachable"];

/** Not a machine that waits on its owner or on this app: no link coming back changes those. */
function linkMayReturn(error: unknown): boolean {
  if (!meansLater(error)) return false;
  const reason = ((error as ApiError).detail as { reason?: OfflineReason } | null)?.reason;
  return reason === undefined || reason === null || LINK_REASONS.includes(reason);
}

/** Not `randomUUID`, which a page off a secure origin does not have. */
export function mintSendKey(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
