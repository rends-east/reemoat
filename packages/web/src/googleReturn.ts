/** What the server put after the `#` on the way back from Google, taken out of the address before anything reads it. */

export interface GoogleReturn {
  kind: "signin" | "linked" | "proof" | "error";
  value: string;
}

const KINDS = { google: "signin", google_linked: "linked", google_proof: "proof", google_error: "error" } as const;

let held: (GoogleReturn & { at: number }) | null = null;

export function takeGoogleReturn(location: { hash: string; pathname: string; search: string }, history: { replaceState(data: unknown, unused: string, url: string): void }): void {
  if (!location.hash.startsWith("#google")) return;
  const read = new URLSearchParams(location.hash.slice(1));
  for (const [key, kind] of Object.entries(KINDS)) {
    const value = read.get(key);
    if (value !== null) held = { kind, value, at: Date.now() };
  }
  const to = read.get("to") ?? "";
  history.replaceState(null, "", `${location.pathname}${location.search}${to.startsWith("#/") ? to : "#/"}`);
}

// At import, so that it is out of the address before any bundle's router reads it.
if (typeof window !== "undefined" && window.location !== undefined && window.history !== undefined) takeGoogleReturn(window.location, window.history);

/** Taken once; `kinds` leaves another's for whoever handles it. */
export function googleReturn(...kinds: GoogleReturn["kind"][]): GoogleReturn | null {
  if (held === null || !kinds.includes(held.kind)) return null;
  const answer = held;
  held = null;
  return answer;
}

/** A proof is good for five minutes on the server; this only peeks, so that a form can say it has one. */
export const googleProof = (): string | null => (held !== null && held.kind === "proof" && Date.now() - held.at < 5 * 60_000 ? held.value : null);

export const spendGoogleProof = (): void => {
  if (held?.kind === "proof") held = null;
};

export function googleErrorText(code: string): string {
  switch (code) {
    case "email_unconfirmed":
      return "That address is not confirmed, so Google cannot sign in to it. Sign in with your password.";
    case "signup_prohibited":
      return "There is no account for that Google address, and this server does not make new ones for it.";
    case "google_taken":
      return "That Google account is linked to another account here.";
    case "google_other_account":
      return "That is not the Google account linked here.";
    case "google_cancelled":
      return "Google sign-in was cancelled.";
    case "google_unreachable":
      return "Google did not answer. Try again.";
    case "google_unavailable":
      return "This server has no Google sign-in.";
    default:
      return "Google sign-in did not work. Start again.";
  }
}
