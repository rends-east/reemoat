import { createHash } from "node:crypto";
import type { ErrorStatus } from "../../../src/http.js";
import { Refusal } from "./refusal.js";

export interface Person {
  id: string;
  name: string;
  email: string | null;
  emailVerified: boolean;
  /** How this credential signs in: a session of the person's, or a key they made. */
  via?: string;
}

export interface MachineIdentity {
  id: string;
  name: string;
  ownerId: string;
}

const MAX_TTL_MS = 10_000;
const TIMEOUT_MS = 5_000;

const unreachable = (): Refusal => new Refusal(503, "identity_unreachable", "the identity service did not answer");
const unsigned = (): Refusal => new Refusal(401, "invalid_api_key", "that credential is not valid");

export class Identity {
  private readonly people = new Map<string, { until: number; answer: Promise<Person> }>();

  private constructor(
    private readonly url: string,
    private readonly ttlMs: number,
    private readonly remember: (person: Person) => Promise<void>,
  ) {}

  /** `remember` is told of a person each time identity answers. */
  static create(url: string, remember: (person: Person) => Promise<void>, ttlMs = MAX_TTL_MS): Identity {
    return new Identity(url.replace(/\/+$/, ""), Math.min(ttlMs, MAX_TTL_MS), remember);
  }

  person(credential: string | null): Promise<Person> {
    if (credential === null || credential === "") return Promise.reject(new Refusal(401, "missing_api_key", "missing API key"));
    const key = createHash("sha256").update(credential).digest("base64");
    const now = Date.now();
    const held = this.people.get(key);
    if (held !== undefined && held.until > now) return held.answer;
    if (this.people.size >= 1_000) {
      for (const [each, one] of this.people) if (one.until <= now) this.people.delete(each);
    }
    const answer = this.ask("/v1/me", credential).then(async (body) => {
      if (typeof body["id"] !== "string") throw unreachable();
      const email = typeof body["email"] === "string" ? body["email"] : null;
      const person = { id: body["id"], name: String(body["name"] ?? ""), email, emailVerified: email !== null && body["emailVerified"] === true, via: String(body["via"] ?? "") };
      await this.remember(person);
      return person;
    });
    this.people.set(key, { until: now + this.ttlMs, answer });
    // A refusal is asked again rather than remembered.
    answer.catch(() => {
      if (this.people.get(key)?.answer === answer) this.people.delete(key);
    });
    return answer;
  }

  async machine(key: string | null): Promise<MachineIdentity> {
    if (key === null || key === "") throw new Refusal(401, "invalid_machine_key", "missing machine key");
    const body = await this.ask("/v1/machine", key);
    const owner = body["owner"] as { id?: unknown } | null | undefined;
    if (typeof body["id"] !== "string") throw unreachable();
    if (typeof owner?.id !== "string") throw new Refusal(403, "machine_unowned", "this machine has no owner");
    return { id: body["id"], name: String(body["name"] ?? body["id"]), ownerId: owner.id };
  }

  private async ask(path: string, credential: string): Promise<Record<string, unknown>> {
    // What a header cannot carry is nobody's credential.
    if (!/^[\x21-\x7e]{1,1024}$/.test(credential)) throw unsigned();
    let status: number;
    let body: Record<string, unknown>;
    try {
      const response = await fetch(`${this.url}${path}`, { headers: { authorization: `Bearer ${credential}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      status = response.status;
      body = ((await response.json()) ?? {}) as Record<string, unknown>;
    } catch {
      // Refused, timed out, or not JSON.
      throw unreachable();
    }
    if (status === 200) return body;
    if (status === 401 || status === 403) {
      const error = body["error"] as { code?: string; message?: string } | undefined;
      throw new Refusal(status as ErrorStatus, error?.code ?? "unauthorized", error?.message ?? "refused");
    }
    throw unreachable();
  }
}
