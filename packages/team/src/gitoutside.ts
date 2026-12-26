import { BlockList, isIP } from "node:net";
import { GitFailure } from "./gitapi.js";
import { Outside, OutsideError, type OutsideHooks } from "./outside.js";

/** Every call to a Git server whose address a person gave. Private addresses are reached only where the owner of this server says so. */

const WAIT_MS = 10_000;
const ANSWER_BYTES = 2 * 1024 * 1024;

// Link-local, cloud metadata and IPv6 forms that carry an IPv4 address: no entry opens these.
const never = new BlockList();
for (const [address, bits] of [["0.0.0.0", 8], ["169.254.0.0", 16], ["224.0.0.0", 3], ["100.100.100.200", 32], ["168.63.129.16", 32]] as const) never.addSubnet(address, bits, "ipv4");
for (const [address, bits] of [["::", 128], ["fe80::", 10], ["ff00::", 8], ["fd00:ec2::254", 128], ["::ffff:0:0:0", 96], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["2001::", 32], ["2002::", 16]] as const) {
  never.addSubnet(address, bits, "ipv6");
}

const family = (address: string): "ipv4" | "ipv6" => (isIP(address) === 4 ? "ipv4" : "ipv6");
const bare = (host: string): string => host.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();

type Permit = (host: string, port: number, address: string) => boolean;

/** `host[:port]` and CIDRs; an entry that is neither stops the start. */
function permitted(list: string): Permit {
  const nets = new BlockList();
  const named: { host: string; port: number | null }[] = [];
  for (const entry of list.split(",").map((one) => one.trim()).filter((one) => one !== "")) {
    try {
      const slash = entry.indexOf("/");
      if (slash !== -1) {
        const [address, bits] = [entry.slice(0, slash), Number(entry.slice(slash + 1))];
        if (isIP(address) === 0 || !/^\d{1,3}$/.test(entry.slice(slash + 1))) throw new Error("not a CIDR");
        nets.addSubnet(address, bits, family(address));
        continue;
      }
      const v6 = isIP(entry) === 6 ? `[${entry}]` : entry;
      const read = /^(\[[^\]]+\]|[^:[\]]+)(?::(\d{1,5}))?$/.exec(v6);
      if (read === null) throw new Error("not a host");
      named.push({ host: bare(new URL(`http://${read[1]}`).hostname), port: read[2] === undefined ? null : Number(read[2]) });
    } catch {
      throw new Error(`REEMOAT_TEAM_GIT_ALLOW has an entry that is no host[:port] and no CIDR: ${entry}`);
    }
  }
  return (host, port, address) => {
    if (address.includes("%") || never.check(address, family(address))) return false;
    if (nets.check(address, family(address))) return true;
    return named.some((one) => (one.port === null || one.port === port) && (one.host === bare(host) || one.host === address));
  };
}

export class GitOutside {
  private constructor(private readonly outside: Outside) {}

  static create(allow: string | null | undefined, publicUrl: string | null | undefined, hooks: OutsideHooks | undefined): GitOutside {
    return new GitOutside(Outside.create({ hooks, publicUrl, permit: permitted(allow ?? "") }));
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

  /** A redirect is an answer like any other: the key never follows one. */
  async read(url: string, headers: Record<string, string>, ms = WAIT_MS): Promise<unknown> {
    const answer = await this.outside
      .send(url, { headers: { accept: "application/json", "user-agent": "reemoat", ...headers }, timeoutMs: ms, maxBytes: ANSWER_BYTES })
      .catch((error: unknown) => {
        throw GitOutside.failure(error);
      });
    if (answer.status === 401) throw new GitFailure("unauthorized", 401);
    if (answer.status === 429) throw new GitFailure("rate_limited", 429, 60_000);
    if (answer.status !== 200) throw new GitFailure("bad_answer", answer.status);
    try {
      return JSON.parse(answer.body.toString("utf8"));
    } catch {
      throw new GitFailure("bad_answer", answer.status);
    }
  }
}
