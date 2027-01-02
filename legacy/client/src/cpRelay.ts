// Taken out of cp.ts: a device saying for another. cp.ts's `forgetDevice` also called `dropTrust(currentDevice())`, and registering a new device `startTrust(id)`.
import type { Asking, MadeVouch, SentVouch } from "./approvals";

export interface ApprovalsAnswer {
  approved: boolean | null;
  waiting: Asking[];
  made: MadeVouch[];
}

/** Who waits to be said for, and what this device has already said. Empty to a device that is waiting itself (Q1.668). */
export function approvals(): Promise<ApprovalsAnswer> {
  return cpFetch<ApprovalsAnswer>("/v1/me/approvals");
}

export function approve(ref: string, publicKey: string, vouches: readonly SentVouch[]): Promise<{ approved: true; kept: number }> {
  return cpFetch<{ approved: true; kept: number }>("/v1/me/approvals", { method: "POST", body: JSON.stringify({ ref, publicKey, vouches }) });
}

