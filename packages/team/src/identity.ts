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
  /** An admin of this server, as identity says it. */
  isAdmin?: boolean;
  /** What a key is held to; absent for a sign-in. */
  key?: KeyLimit | undefined;
}

export interface KeyLimit {
  scopes: string[];
  workspaceId: string | null;
  expiresAt: number | null;
}

export interface MachineIdentity {
  id: string;
  name: string;
  ownerId: string;
}

const MAX_TTL_MS = 10_000;
const TIMEOUT_MS = 5_000;
const ASKED_AT_ONCE = 200;

const unreachable = (): Refusal => new Refusal(503, "identity_unreachable", "the identity service did not answer");
const unsigned = (): Refusal => new Refusal(401, "invalid_api_key", "that credential is not valid");

export class Identity {
  private readonly people = new Map<string, { until: number; answer: Promise<Person> }>();

  private readonly accounts = new Map<string, { until: number; live: boolean }>();

  private constructor(
    private readonly url: string,
    private readonly ttlMs: number,
    private readonly remember: (person: Person) => Promise<void>,
    private readonly key: string | null,
    private readonly now: () => number,
  ) {}

  /** `remember` is told of a person each time identity answers. */
  static create(url: string, remember: (person: Person) => Promise<void>, ttlMs = MAX_TTL_MS, key: string | null = null, now: () => number = Date.now): Identity {
    return new Identity(url.replace(/\/+$/, ""), Math.min(ttlMs, MAX_TTL_MS), remember, key === "" ? null : key, now);
  }

  /** Which of these accounts exist and are switched on. Without the key nothing can be asked, so all are. */
  async live(ids: readonly string[]): Promise<Set<string>> {
    if (this.key === null) return new Set(ids);
    const now = Date.now();
    const wanted = [...new Set(ids)];
    const answer = new Map<string, boolean>();
    const unknown: string[] = [];
    for (const id of wanted) {
      const held = this.accounts.get(id);
      if (held !== undefined && held.until > now) answer.set(id, held.live);
      else unknown.push(id);
    }
    if (this.accounts.size >= 10_000) this.accounts.clear();
    for (let at = 0; at < unknown.length; at += ASKED_AT_ONCE) {
      const asked = unknown.slice(at, at + ASKED_AT_ONCE);
      const live = new Set(await this.askLive(asked));
      for (const id of asked) {
        answer.set(id, live.has(id));
        this.accounts.set(id, { until: now + this.ttlMs, live: live.has(id) });
      }
    }
    return new Set(wanted.filter((id) => answer.get(id) === true));
  }

  // Any failure is unreachable: a key the two do not share must not read as everybody switched off.
  private async askLive(ids: string[]): Promise<unknown[]> {
    try {
      const response = await fetch(`${this.url}/v1/internal/accounts`, {
        method: "POST",
        headers: { authorization: `Bearer ${this.key}`, "content-type": "application/json" },
        body: JSON.stringify({ ids }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body = (await response.json()) as { live?: unknown } | null;
      if (response.status === 200 && Array.isArray(body?.live)) return body.live;
    } catch {
      // Refused, timed out, or not JSON.
    }
    throw unreachable();
  }

  /** Has identity send an invitation's letter; false where it cannot. The invitation stands either way. */
  async mailInvitation(letter: { to: string; workspace: string; inviter: string; url: string }): Promise<boolean> {
    if (this.key === null) return false;
    try {
      const response = await fetch(`${this.url}/v1/internal/mail/invitation`, {
        method: "POST",
        headers: { authorization: `Bearer ${this.key}`, "content-type": "application/json" },
        body: JSON.stringify(letter),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body = (await response.json()) as { mailed?: unknown } | null;
      return response.status === 200 && body?.mailed === true;
    } catch {
      // Not reached: the page shows the link to copy.
      return false;
    }
  }

  /** Makes a key as the person signed in by `credential`; identity's own answer and status. */
  async mintKey(credential: string, wanted: Record<string, unknown>): Promise<{ status: number; body: unknown }> {
    try {
      const response = await fetch(`${this.url}/v1/me/keys`, {
        method: "POST",
        headers: { authorization: `Bearer ${credential}`, "content-type": "application/json" },
        body: JSON.stringify(wanted),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return { status: response.status, body: await response.json() };
    } catch {
      // Refused, timed out, or not JSON.
      throw unreachable();
    }
  }

  /** Drops the keys held to a deleted workspace; where identity cannot be told they stay, and open nothing. */
  async forgetKeys(workspaceId: string): Promise<boolean> {
    if (this.key === null) return false;
    try {
      const response = await fetch(`${this.url}/v1/internal/keys/forget`, {
        method: "POST",
        headers: { authorization: `Bearer ${this.key}`, "content-type": "application/json" },
        body: JSON.stringify({ workspaceId }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return response.status === 200;
    } catch {
      // Not reached: a key to no workspace opens nothing.
      return false;
    }
  }

  /** After that credential's holder changed who they are, so the next request asks again. */
  forget(credential: string): void {
    this.people.delete(createHash("sha256").update(credential).digest("base64"));
  }

  person(credential: string | null): Promise<Person> {
    if (credential === null || credential === "") return Promise.reject(new Refusal(401, "missing_api_key", "missing API key"));
    const key = createHash("sha256").update(credential).digest("base64");
    const now = Date.now();
    const held = this.people.get(key);
    if (held !== undefined && held.until > now) return held.answer.then((person) => this.unended(person));
    if (this.people.size >= 1_000) {
      for (const [each, one] of this.people) if (one.until <= now) this.people.delete(each);
    }
    const answer = this.ask("/v1/me/credential", credential).then(async (body) => {
      if (typeof body["id"] !== "string") throw unreachable();
      const email = typeof body["email"] === "string" ? body["email"] : null;
      const person = { id: body["id"], name: String(body["name"] ?? ""), email, emailVerified: email !== null && body["emailVerified"] === true, via: String(body["via"] ?? ""), isAdmin: body["isAdmin"] === true, key: (body["key"] as KeyLimit | null | undefined) ?? undefined };
      await this.remember(person);
      return person;
    });
    this.people.set(key, { until: now + this.ttlMs, answer });
    // A refusal is asked again rather than remembered.
    answer.catch(() => {
      if (this.people.get(key)?.answer === answer) this.people.delete(key);
    });
    return answer.then((person) => this.unended(person));
  }

  /** The end travels with a held answer, so it is judged on every request. */
  private unended(person: Person): Person {
    const end = person.key?.expiresAt;
    if (end != null && end <= this.now()) throw new Refusal(401, "api_key_expired", "this API key has ended");
    return person;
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
