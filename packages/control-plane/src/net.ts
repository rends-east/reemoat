import { isIPv6 } from "node:net";

// The caller's address keys the throttles, so x-forwarded-for is believed only as far as REEMOAT_CP_TRUSTED_PROXY_HOPS says.

export const MAX_ADDRESS_CHARS = 64;

/** What a counter counts for an address: an IPv6 one by its /64, any other as it is. What is recorded and shown stays whole. */
export function countedAddress(address: string): string {
  const bare = address.split("%", 1)[0] ?? "";
  if (!isIPv6(bare)) return address;
  // The URL parser writes one spelling: lower case, no dotted tail, one "::".
  const [head = "", tail] = new URL(`http://[${bare}]`).hostname.slice(1, -1).split("::");
  const left = head === "" ? [] : head.split(":");
  const right = tail === undefined || tail === "" ? [] : tail.split(":");
  const groups = [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];
  // An IPv4 address written as an IPv6 one is that one address.
  if (groups.slice(0, 5).every((group) => group === "0") && groups[5] === "ffff") return groups.slice(6).join(":");
  return `${groups.slice(0, 4).join(":")}::/64`;
}

/** Zero ignores x-forwarded-for. Behind a TLS proxy that puts every caller in one throttle bucket, so install asks and main.ts warns. */
export const DEFAULT_TRUSTED_PROXY_HOPS = 0;

export function forwardingIgnored(forwardedFor: string | undefined, trustedHops: number): boolean {
  return trustedHops <= 0 && (forwardedFor ?? "").trim().length > 0;
}

/** The socket wins unless a hop count says otherwise; entries count from the right, the end your own proxy appends to. */
export function callerAddressOf(
  forwardedFor: string | undefined,
  remoteAddress: string | undefined,
  trustedHops: number = DEFAULT_TRUSTED_PROXY_HOPS,
): string {
  const chosen = trustedFrom(forwardedFor, trustedHops) ?? (remoteAddress ?? "").trim();
  if (chosen.length === 0) return "unknown";
  const unmapped = chosen.startsWith("::ffff:") ? chosen.slice("::ffff:".length) : chosen;
  return unmapped.slice(0, MAX_ADDRESS_CHARS);
}

function trustedFrom(forwardedFor: string | undefined, trustedHops: number): string | null {
  if (trustedHops <= 0) return null;
  const entries = (forwardedFor ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  // Fewer entries than hops: the request did not come through the configured chain.
  if (entries.length < trustedHops) return null;
  return entries[entries.length - trustedHops] ?? null;
}

/** http: or https: only, since a browser is handed it as it stands. */
export function isBrowserReachable(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}
