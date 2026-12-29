import { BlockList, isIP } from "node:net";
import { GitFailure } from "./gitapi.js";
import { Outside, OutsideError, type OutsideHooks, type Permit } from "./outside.js";

/** Every call to a Git server whose address a person gave. Private addresses are reached only where an admin of this server says so. */

const WAIT_MS = 10_000;
const ANSWER_BYTES = 2 * 1024 * 1024;
const RESET_MAX_MS = 5 * 60_000;

// Link-local, cloud metadata and IPv6 forms that carry an IPv4 address: no entry opens these.
const never = new BlockList();
for (const [address, bits] of [["0.0.0.0", 8], ["169.254.0.0", 16], ["224.0.0.0", 3], ["100.100.100.200", 32], ["168.63.129.16", 32]] as const) never.addSubnet(address, bits, "ipv4");
for (const [address, bits] of [["::", 128], ["fe80::", 10], ["ff00::", 8], ["fd00:ec2::254", 128], ["::ffff:0:0:0", 96], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["2001::", 32], ["2002::", 16]] as const) {
  never.addSubnet(address, bits, "ipv6");
}

const family = (address: string): "ipv4" | "ipv6" => (isIP(address) === 4 ? "ipv4" : "ipv6");
const bare = (host: string): string => host.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();

type Entry = { entry: string; net: [string, number] } | { entry: string; host: string; port: number | null };

/** `host[:port]` or a CIDR, spelled one way; null for neither. */
function entryOf(text: string): Entry | null {
  try {
    const slash = text.indexOf("/");
    if (slash !== -1) {
      const [address, bits] = [text.slice(0, slash).toLowerCase(), Number(text.slice(slash + 1))];
      if (isIP(address) === 0 || !/^\d{1,3}$/.test(text.slice(slash + 1))) return null;
      new BlockList().addSubnet(address, bits, family(address));
      return { entry: `${address}/${bits}`, net: [address, bits] };
    }
    const v6 = isIP(text) === 6 ? `[${text}]` : text;
    const read = /^(\[[^\]]+\]|[^:[\]]+)(?::(\d{1,5}))?$/.exec(v6);
    if (read === null) return null;
    const host = bare(new URL(`http://${read[1]}`).hostname);
    const port = read[2] === undefined ? null : Number(read[2]);
    if (host === "" || (port !== null && port > 65_535)) return null;
    return { entry: port === null ? host : `${host.includes(":") ? `[${host}]` : host}:${port}`, host, port };
  } catch {
    return null;
  }
}

/** A person's entry: nothing but an address in it, and not one that stays shut whatever is written. */
export function allowEntry(value: unknown): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  if (text === "" || text.length > 255 || /[@?#\\\s,%]/.test(text)) return null;
  const read = entryOf(text);
  if (read === null) return null;
  const address = "net" in read ? read.net[0] : read.host;
  return isIP(address) !== 0 && never.check(address, family(address)) ? null : read.entry;
}

/** The variable's entries; one that is neither stops the start. */
function settingsEntries(list: string): Entry[] {
  return list
    .split(",")
    .map((one) => one.trim())
    .filter((one) => one !== "")
    .map((one) => {
      const read = entryOf(one);
      if (read === null) throw new Error(`REEMOAT_TEAM_GIT_ALLOW has an entry that is no host[:port] and no CIDR: ${one}`);
      return read;
    });
}

function permitted(entries: Entry[]): Permit {
  const nets = new BlockList();
  const named: { host: string; port: number | null }[] = [];
  for (const one of entries) {
    if ("net" in one) nets.addSubnet(one.net[0], one.net[1], family(one.net[0]));
    else named.push(one);
  }
  return (host, port, address) => {
    if (address.includes("%") || never.check(address, family(address))) return false;
    if (nets.check(address, family(address))) return true;
    return named.some((one) => (one.port === null || one.port === port) && (one.host === bare(host) || one.host === address));
  };
}

export class GitOutside {
  private readonly outside: Outside;
  private permit: Permit;

  private constructor(private readonly variable: Entry[], publicUrl: string | null | undefined, hooks: OutsideHooks | undefined) {
    this.permit = permitted(variable);
    this.outside = Outside.create({ hooks, publicUrl, permit: (host, port, address) => this.permit(host, port, address) });
  }

  static create(allow: string | null | undefined, publicUrl: string | null | undefined, hooks: OutsideHooks | undefined): GitOutside {
    return new GitOutside(settingsEntries(allow ?? ""), publicUrl, hooks);
  }

  /** What the variable says, each spelled as an entry from the page would be. */
  get fromSettings(): string[] {
    return this.variable.map((one) => one.entry);
  }

  /** The page's entries beside the variable's, from now on. */
  allow(entries: string[]): void {
    this.permit = permitted([...this.variable, ...entries.flatMap((one) => entryOf(one) ?? [])]);
  }

  private static failure(error: unknown): unknown {
    if (!(error instanceof OutsideError)) return error;
    if (error.code === "refused") return new GitFailure("address_not_allowed");
    return new GitFailure(error.certificate ? "untrusted_certificate" : "unreachable");
  }

  async check(url: string): Promise<void> {
    await this.outside.check(url).catch((error: unknown) => {
      throw GitOutside.failure(error);
    });
  }

  async read(url: string, headers: Record<string, string>, ms = WAIT_MS): Promise<unknown> {
    return (await this.page(url, headers, ANSWER_BYTES, ms)).body;
  }

  /** A redirect is an answer like any other: the key never follows one. */
  async page(url: string, headers: Record<string, string>, maxBytes: number, ms = WAIT_MS): Promise<{ body: unknown; headers: Record<string, unknown> }> {
    const answer = await this.outside
      .send(url, { headers: { accept: "application/json", "user-agent": "reemoat", ...headers }, timeoutMs: ms, maxBytes })
      .catch((error: unknown) => {
        throw GitOutside.failure(error);
      });
    if (answer.status === 401) throw new GitFailure("unauthorized", 401);
    if (answer.status === 429) {
      const after = Number(answer.headers["retry-after"] ?? "");
      throw new GitFailure("rate_limited", 429, after > 0 ? Math.min(after * 1_000, RESET_MAX_MS) : 60_000);
    }
    if (answer.status !== 200) throw new GitFailure("bad_answer", answer.status);
    try {
      return { body: JSON.parse(answer.body.toString("utf8")), headers: answer.headers };
    } catch {
      throw new GitFailure("bad_answer", answer.status);
    }
  }
}
