import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { serve } from "@hono/node-server";
import { createControlPlaneApp, drainDeferred } from "../packages/control-plane/src/app.js";
import { mintEmailToken } from "../packages/control-plane/src/emails.js";
import { newApiKey, newId } from "../packages/control-plane/src/keys.js";
import { hashPassword } from "../packages/control-plane/src/password.js";
import { mintSession } from "../packages/control-plane/src/sessions.js";
import { writeSetting } from "../packages/control-plane/src/settings.js";
import { applyControlPlaneSchema } from "../packages/control-plane/src/store.js";
import { base32, fromBase32, totpCode, totpStep } from "../packages/control-plane/src/totp.js";
import { relyingParty } from "../packages/control-plane/src/webauthn.js";
import { Front } from "../packages/team/src/front.js";
import { Identity } from "../packages/team/src/identity.js";

export interface SecondFactorContext {
  issuer: string;
  check: (name: string, got: unknown, want: unknown) => void;
}

const PASSWORD = "the owner's own password";
const ORIGIN = "https://team.example";
const CLIENT = "client-1.apps.example";

// The software authenticator's CBOR writer: what a browser hands over, and nothing more.
function cbor(value: unknown): Buffer {
  const head = (major: number, n: number): Buffer =>
    n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
  if (typeof value === "number") return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === "string") return Buffer.concat([head(3, Buffer.byteLength(value)), Buffer.from(value)]);
  if (Buffer.isBuffer(value)) return Buffer.concat([head(2, value.length), value]);
  const entries = [...(value as Map<unknown, unknown>)];
  return Buffer.concat([head(5, entries.length), ...entries.flatMap(([k, v]) => [cbor(k), cbor(v)])]);
}

interface Forge {
  origin?: string;
  rpId?: string;
  type?: string;
  challenge?: string;
  flags?: number;
  counter?: number;
  signWith?: KeyObject;
  userHandle?: string;
}

export class Authenticator {
  counter = 0;
  readonly id = randomBytes(16).toString("base64url");
  private readonly pair;

  constructor(readonly algorithm: -7 | -8 | -257 = -7) {
    this.pair =
      algorithm === -7
        ? generateKeyPairSync("ec", { namedCurve: "P-256" })
        : algorithm === -8
          ? generateKeyPairSync("ed25519")
          : generateKeyPairSync("rsa", { modulusLength: 2048 });
  }

  private data(challenge: string, type: string, forge: Forge, attested: boolean): { authData: Buffer; clientData: Buffer } {
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(forge.counter ?? this.counter);
    const parts: Buffer<ArrayBufferLike>[] = [
      createHash("sha256").update(forge.rpId ?? "team.example").digest(),
      Buffer.from([forge.flags ?? (attested ? 0x45 : 0x05)]),
      counter,
    ];
    if (attested) {
      const jwk = this.pair.publicKey.export({ format: "jwk" });
      const b = (text: string | undefined): Buffer<ArrayBufferLike> => Buffer.from(text ?? "", "base64url");
      const key: [number, unknown][] =
        this.algorithm === -7
          ? [[1, 2], [3, -7], [-1, 1], [-2, b(jwk.x)], [-3, b(jwk.y)]]
          : this.algorithm === -8
            ? [[1, 1], [3, -8], [-1, 6], [-2, b(jwk.x)]]
            : [[1, 3], [3, -257], [-1, b(jwk.n)], [-2, b(jwk.e)]];
      const id = Buffer.from(this.id, "base64url");
      parts.push(Buffer.alloc(16), Buffer.from([0, id.length]), id, cbor(new Map(key)));
    }
    const clientData = Buffer.from(JSON.stringify({ type: forge.type ?? type, challenge: forge.challenge ?? challenge, origin: forge.origin ?? ORIGIN }));
    return { authData: Buffer.concat(parts), clientData };
  }

  create(challenge: string, forge: Forge = {}): object {
    const { authData, clientData } = this.data(challenge, "webauthn.create", forge, true);
    const attestation = cbor(new Map<unknown, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]));
    return { id: this.id, response: { clientDataJSON: clientData.toString("base64url"), attestationObject: attestation.toString("base64url") } };
  }

  get(challenge: string, forge: Forge = {}): object {
    if (forge.counter === undefined) this.counter += 1;
    const { authData, clientData } = this.data(challenge, "webauthn.get", forge, false);
    const signed = Buffer.concat([authData, createHash("sha256").update(clientData).digest()]);
    const signature = sign(this.algorithm === -8 ? null : "sha256", signed, forge.signWith ?? this.pair.privateKey);
    return {
      id: this.id,
      response: {
        clientDataJSON: clientData.toString("base64url"),
        authenticatorData: authData.toString("base64url"),
        signature: signature.toString("base64url"),
        ...(forge.userHandle !== undefined && { userHandle: Buffer.from(forge.userHandle).toString("base64url") }),
      },
    };
  }
}

/** Google's two endpoints, signing with a key of its own. */
export async function standInGoogle(): Promise<{
  url: string;
  close: () => void;
  grant: (claims: Record<string, unknown>, challenge: string, signer?: KeyObject) => string;
}> {
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const codes = new Map<string, { claims: Record<string, unknown>; challenge: string; signer: KeyObject }>();
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += String(chunk)));
    request.on("end", () => {
      const answer = (status: number, value: unknown): void => void response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
      if (request.url === "/certs") return answer(200, { keys: [{ ...pair.publicKey.export({ format: "jwk" }), kid: "g1", alg: "RS256" }] });
      const form = new URLSearchParams(body);
      const held = codes.get(form.get("code") ?? "");
      codes.delete(form.get("code") ?? "");
      const verified = held !== undefined && createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url") === held.challenge;
      if (!verified || form.get("client_secret") !== "s3cret") return answer(400, { error: "invalid_grant" });
      const part = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");
      const signed = `${part({ alg: "RS256", kid: "g1" })}.${part(held.claims)}`;
      answer(200, { id_token: `${signed}.${sign("sha256", Buffer.from(signed), held.signer).toString("base64url")}` });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => server.close(),
    grant: (claims, challenge, signer = pair.privateKey) => {
      const code = randomBytes(8).toString("hex");
      codes.set(code, { claims, challenge, signer });
      return code;
    },
  };
}

export interface Answer {
  status: number;
  code: string;
  body: Record<string, unknown>;
  detail: Record<string, unknown>;
  location: string;
  cookie: string;
}

export async function secondFactor(ctx: SecondFactorContext): Promise<void> {
  const { issuer, check } = ctx;
  process.stdout.write("\nGoogle, a second factor, passkeys, a name and a picture\n");

  const db = new DatabaseSync(":memory:");
  applyControlPlaneSchema(db);
  writeSetting(db, "mail.public_url", ORIGIN, null);
  writeSetting(db, "registration.enabled", "true", null);
  const google = await standInGoogle();
  let offset = 0;
  const clock = (): number => Date.now() + offset;
  const options = {
    db,
    issuer,
    tokenTtlSeconds: 300,
    trustedProxyHops: 1,
    secretKey: "k".repeat(40),
    passkeys: true,
    now: clock,
    google: {
      clientId: CLIENT,
      clientSecret: "s3cret",
      endpoints: { authorize: `${google.url}/auth`, token: `${google.url}/token`, keys: `${google.url}/certs`, issuers: ["https://accounts.google.com"] },
    },
  };
  const app = createControlPlaneApp(options);
  const hash = await hashPassword(PASSWORD, "authenticated");

  let visitor = 0;
  const ask = async (method: string, path: string, token: string | null, body?: unknown, extra: Record<string, string> = {}, on = app): Promise<Answer> => {
    const response = await on.request(path, {
      method,
      headers: {
        "x-forwarded-for": `10.0.${Math.floor(visitor / 250)}.${visitor % 250}`,
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...extra,
      },
      ...(body === undefined ? {} : { body: body instanceof Uint8Array ? body : JSON.stringify(body) }),
    });
    const text = await response.text();
    let read: Record<string, unknown> = {};
    if ((response.headers.get("content-type") ?? "").includes("json")) read = JSON.parse(text) as Record<string, unknown>;
    const error = read["error"] as { code?: string; detail?: Record<string, unknown> } | undefined;
    return {
      status: response.status,
      code: error?.code ?? "ok",
      body: read,
      detail: error?.detail ?? {},
      location: response.headers.get("location") ?? "",
      cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "",
    };
  };
  const said = (answer: Answer): [number, string] => [answer.status, answer.code];
  /** A new visitor, so one case's wrong tries are not the next one's throttle. */
  const elsewhere = (): void => void (visitor += 1);

  const account = (name: string, more: { password?: boolean; email?: string; verified?: boolean; admin?: boolean } = {}): { id: string; token: string } => {
    const id = newId("u");
    db.prepare("INSERT INTO users (id, name, is_admin, created_at) VALUES (?, ?, ?, ?)").run(id, name, more.admin === true ? 1 : 0, Date.now());
    if (more.password !== false) db.prepare("INSERT INTO user_passwords (user_id, hash, updated_at) VALUES (?, ?, ?)").run(id, hash, Date.now());
    if (more.email !== undefined) {
      db.prepare("INSERT INTO user_emails (user_id, email, email_folded, verified_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
        id, more.email, more.email, more.verified === false ? null : Date.now(), Date.now(),
      );
    }
    return { id, token: mintSession(db, id, { ip: null, userAgent: null }, null).token };
  };
  const login = (name: string): Promise<Answer> => ask("POST", "/v1/login", null, { name, password: PASSWORD });
  const proofOf = { kind: "password", password: PASSWORD };

  // ---- an authenticator app
  const ada = account("ada");
  const bare = createControlPlaneApp({ db, issuer, tokenTtlSeconds: 300, });
  check(
    "without REEMOAT_CP_SECRET_KEY codes are not offered",
    [said(await ask("POST", "/v1/me/two-factor/totp", ada.token, { proof: proofOf }, {}, bare)), (await ask("GET", "/v1/me/security", ada.token, undefined, {}, bare)).body["twoFactor"]],
    [[409, "two_factor_unavailable"], { available: false, on: false, totp: false, recoveryLeft: 0, methods: [] }],
  );
  const key = newApiKey();
  db.prepare("INSERT INTO api_keys (id, user_id, prefix, key_hash, created_at) VALUES (?, ?, ?, ?, ?)").run(newId("ak"), ada.id, key.prefix, key.hash, Date.now());
  check("an API key sets nothing up", said(await ask("POST", "/v1/me/two-factor/totp", key.key, { proof: proofOf })), [403, "session_required"]);
  check(
    "nor does a sign-in without the password",
    [said(await ask("POST", "/v1/me/two-factor/totp", ada.token, {})), said(await ask("POST", "/v1/me/two-factor/totp", ada.token, { proof: { kind: "password", password: "wrong wrong wrong" } }))],
    [[403, "proof_required"], [401, "invalid_password"]],
  );
  const begun = await ask("POST", "/v1/me/two-factor/totp", ada.token, { proof: proofOf });
  const secret = String(begun.body["secret"]);
  check("the secret comes with its otpauth address", [begun.status, String(begun.body["uri"]).startsWith("otpauth://totp/team.example:ada?secret="), secret.length], [200, true, 32]);
  check("base32 goes there and back", base32(fromBase32(secret)), secret);
  check("the RFC's own vector", totpCode(base32(Buffer.from("12345678901234567890")), totpStep(59_000)), "287082");
  const codeAt = (steps = 0): string => totpCode(secret, totpStep(clock()) + steps);
  const unused = (): string => ["000000", "111111", "222222", "333333"].find((one) => ![-1, 0, 1].some((step) => codeAt(step) === one)) as string;
  check("nothing is on before a right code", [said(await ask("POST", "/v1/me/two-factor/totp/confirm", ada.token, { code: unused() })), said(await login("ada"))], [[403, "invalid_code"], [200, "ok"]]);
  const confirmed = await ask("POST", "/v1/me/two-factor/totp/confirm", ada.token, { code: codeAt(-1) });
  const recovery = confirmed.body["recoveryCodes"] as string[];
  check("then it is on, with ten recovery codes shown once", [confirmed.status, recovery.length, new Set(recovery).size], [200, 10, 10]);
  const stored = JSON.stringify([db.prepare("SELECT * FROM user_totp").all(), db.prepare("SELECT * FROM user_recovery_codes").all()]);
  check("neither the secret nor a code is stored as written", [stored.includes(secret), stored.includes(recovery[0] as string), stored.includes((recovery[0] as string).replace("-", ""))], [false, false, false]);

  const step = async (): Promise<string> => String((await login("ada")).detail["challenge"]);
  const second = (challenge: string, method: string, more: object): Promise<Answer> => ask("POST", "/v1/login/second", null, { challenge, method, ...more });
  const asked = await login("ada");
  check("the password alone now answers with a second step", [said(asked), asked.detail["methods"], "token" in asked.body], [[403, "two_factor_required"], ["totp", "recovery"], false]);
  offset += 120_000;
  const first = codeAt();
  const through = await second(await step(), "totp", { code: first });
  check("a right code gives the session", [through.status, String(through.body["token"]).slice(0, 3)], [200, "rs_"]);
  check("and the same code is not taken again", said(await second(await step(), "totp", { code: first })), [403, "invalid_code"]);
  elsewhere();
  offset += 300_000;
  check("two steps behind is too old", said(await second(await step(), "totp", { code: codeAt(-2) })), [403, "invalid_code"]);
  check("two ahead too early", said(await second(await step(), "totp", { code: codeAt(2) })), [403, "invalid_code"]);
  check("one behind is taken", (await second(await step(), "totp", { code: codeAt(-1) })).status, 200);
  check("and one ahead", (await second(await step(), "totp", { code: codeAt(1) })).status, 200);
  elsewhere();
  const five = await step();
  const tries: [number, string][] = [];
  offset += 300_000;
  for (let i = 0; i < 5; i += 1) tries.push(said(await second(five, "totp", { code: unused() })));
  check("five wrong codes on one attempt", tries, Array.from({ length: 5 }, () => [403, "invalid_code"]));
  check("and the sixth finds it ended, the right code too", said(await second(five, "totp", { code: codeAt() })), [403, "two_factor_challenge_expired"]);
  const again = await step();
  await second(again, "totp", { code: unused() });
  const blocked = await second(again, "totp", { code: codeAt() });
  check("the account's throttle then holds across attempts", said(blocked), [429, "too_many_attempts"]);

  // A fresh app over the same database, so the throttle above is not the next case's.
  const calm = createControlPlaneApp(options);
  const signStep = async (name: string, on = calm): Promise<string> => String((await ask("POST", "/v1/login", null, { name, password: PASSWORD }, {}, on)).detail["challenge"]);
  elsewhere();
  const late = await signStep("ada");
  offset += 11 * 60_000;
  check("an attempt lasts ten minutes", said(await ask("POST", "/v1/login/second", null, { challenge: late, method: "totp", code: codeAt() }, {}, calm)), [403, "two_factor_challenge_expired"]);
  const spare = recovery[1] as string;
  const once = await ask("POST", "/v1/login/second", null, { challenge: await signStep("ada"), method: "recovery", code: spare.toUpperCase().replace("-", " ") }, {}, calm);
  const twice = await ask("POST", "/v1/login/second", null, { challenge: await signStep("ada"), method: "recovery", code: spare }, {}, calm);
  check("a recovery code works once", [once.status, said(twice)], [200, [403, "invalid_code"]]);

  // ---- turning it off, a reset, and the admin
  const off = (token: string, proof: unknown): Promise<Answer> => ask("POST", "/v1/me/two-factor/disable", token, { proof }, {}, calm);
  check("the password does not turn it off", said(await off(ada.token, proofOf)), [403, "proof_required"]);
  db.prepare("INSERT INTO user_emails (user_id, email, email_folded, verified_at, updated_at) VALUES (?, 'ada@example.com', 'ada@example.com', ?, ?)").run(ada.id, Date.now(), Date.now());
  const reset = mintEmailToken(db, ada.id, "reset", "ada@example.com", 60_000);
  const after = await ask("POST", "/v1/reset", null, { token: reset.token, newPassword: PASSWORD }, {}, calm);
  check("a reset password gives no session past it, and leaves it on", [said(after), "token" in after.body, said(await ask("POST", "/v1/login", null, { name: "ada", password: PASSWORD }, {}, calm))], [[403, "two_factor_required"], false, [403, "two_factor_required"]]);
  const adaAgain = mintSession(db, ada.id, { ip: null, userAgent: null }, null).token;
  const renewed = await ask("POST", "/v1/me/two-factor/recovery-codes", adaAgain, { proof: { kind: "recovery", code: recovery[2] } }, {}, calm);
  check("new codes with a factor, and the old ones die", [(renewed.body["recoveryCodes"] as string[]).length, said(await off(adaAgain, { kind: "recovery", code: recovery[3] }))], [10, [403, "invalid_code"]]);
  check("a factor turns it off", [said(await off(adaAgain, { kind: "recovery", code: (renewed.body["recoveryCodes"] as string[])[0] })), (await ask("POST", "/v1/login", null, { name: "ada", password: PASSWORD }, {}, calm)).status], [[200, "ok"], 200]);

  const root = account("root", { admin: true });
  const lost = account("lost");
  db.prepare("INSERT INTO user_totp (user_id, sealed, last_step, created_at) VALUES (?, 'v1.a.b.c', 0, 0)").run(lost.id);
  const listed = (await ask("GET", "/v1/admin/users", root.token)).body["users"] as { name: string; twoFactor: boolean }[];
  check("the admin sees who has one", listed.filter((one) => one.twoFactor).map((one) => one.name), ["lost"]);
  check("and nobody else may turn it off", said(await ask("DELETE", `/v1/admin/users/${lost.id}/two-factor`, adaAgain)), [403, "forbidden"]);
  const forced = await ask("DELETE", `/v1/admin/users/${lost.id}/two-factor`, root.token);
  check("turned off by the admin it signs the person out", [forced.body["sessionsRevoked"], said(await ask("GET", "/v1/me", lost.token)), (await ask("POST", "/v1/login", null, { name: "lost", password: PASSWORD }, {}, calm)).status], [1, [401, "session_revoked"], 200]);

  // ---- passkeys
  check(
    "passkeys where the address is https with a name, or localhost",
    ["https://team.example", "http://localhost:7890", "http://team.example", "https://10.0.0.1", "http://127.0.0.1:7890"].map((url) => relyingParty(url, null)?.rpId ?? null),
    ["team.example", "localhost", null, null, null],
  );
  check(
    "an override only widens to a parent",
    ["example.com", "other.com", "com"].map((override) => relyingParty("https://team.a.example.com", override)?.rpId),
    ["example.com", "team.a.example.com", "team.a.example.com"],
  );
  const kit = account("kit");
  elsewhere();
  const register = async (token: string, device: Authenticator, proof: unknown, forge: Forge = {}, name = "Laptop"): Promise<Answer> => {
    const start = await ask("POST", "/v1/me/passkeys/begin", token, { proof }, {}, calm);
    if (start.status !== 200) return start;
    const challenge = String((start.body["options"] as { challenge: string }).challenge);
    return ask("POST", "/v1/me/passkeys", token, { ceremony: start.body["ceremony"], name, credential: device.create(challenge, forge) }, {}, calm);
  };
  check(
    "a wrong origin, relying party, type or challenge registers nothing",
    [
      said(await register(kit.token, new Authenticator(), proofOf, { origin: "https://evil.example" })),
      said(await register(kit.token, new Authenticator(), proofOf, { rpId: "evil.example" })),
      said(await register(kit.token, new Authenticator(), proofOf, { type: "webauthn.get" })),
      said(await register(kit.token, new Authenticator(), proofOf, { challenge: "AAAA" })),
      said(await register(kit.token, new Authenticator(), proofOf, { flags: 0x41 })),
    ],
    Array.from({ length: 5 }, () => [403, "passkey_failed"]),
  );
  const laptop = new Authenticator(-7);
  const made = await register(kit.token, laptop, proofOf);
  check("the first passkey is a second factor, with recovery codes", [made.status, (made.body["recoveryCodes"] as string[]).length], [201, 10]);
  check("so the password now asks for it", (await ask("POST", "/v1/login", null, { name: "kit", password: PASSWORD }, {}, calm)).detail["methods"], ["passkey", "recovery"]);

  // ---- passkeys switched off, over the same rows
  {
    const { passkeys: _on, ...without } = options;
    const off = createControlPlaneApp(without);
    elsewhere();
    check("switched off, the page is offered none", ((await ask("GET", "/v1/instance", null, undefined, {}, off)).body["signIn"] as { passkeys?: true } | undefined)?.passkeys ?? null, null);
    check(
      "none can be begun, by anybody",
      [
        said(await ask("POST", "/v1/passkey/begin", null, undefined, {}, off)),
        said(await ask("POST", "/v1/me/proof/passkey", kit.token, undefined, {}, off)),
        said(await ask("POST", "/v1/me/passkeys/begin", kit.token, { proof: proofOf }, {}, off)),
      ],
      Array.from({ length: 3 }, () => [409, "passkeys_unavailable"]),
    );
    elsewhere();
    const shut = await ask("POST", "/v1/login", null, { name: "kit", password: PASSWORD }, {}, off);
    check("the password alone still does not sign in, and only a recovery code is asked for", [...said(shut), shut.detail["methods"]], [403, "two_factor_required", ["recovery"]]);
    const spare = (made.body["recoveryCodes"] as string[])[9];
    check("which signs in", (await ask("POST", "/v1/login/second", null, { challenge: shut.detail["challenge"], method: "recovery", code: spare }, {}, off)).status, 200);
    check("and the passkey is kept for when they are back on", (db.prepare("SELECT count(*) AS n FROM user_passkeys WHERE user_id = ?").get(kit.id) as { n: number }).n, 1);
    elsewhere();
  }

  const begin = async (path = "/v1/passkey/begin", body?: unknown, token: string | null = null): Promise<{ ceremony: string; challenge: string }> => {
    const start = await ask("POST", path, token, body, {}, calm);
    return { ceremony: String(start.body["ceremony"]), challenge: String((start.body["options"] as { challenge: string }).challenge) };
  };
  const finish = (ceremony: string, credential: object): Promise<Answer> => ask("POST", "/v1/passkey/finish", null, { ceremony, credential }, {}, calm);
  const signIn = async (device: Authenticator, forge: Forge = {}): Promise<Answer> => {
    const { ceremony, challenge } = await begin();
    return finish(ceremony, device.get(challenge, forge));
  };
  const alone = await begin();
  const answer = laptop.get(alone.challenge, { userHandle: kit.id });
  const signed = await finish(alone.ceremony, answer);
  check("a passkey alone signs in, with no name, password or second step", [signed.status, (signed.body["user"] as { name: string }).name], [200, "kit"]);
  check("and its challenge is not taken twice", said(await finish(alone.ceremony, answer)), [403, "passkey_failed"]);
  elsewhere();
  check(
    "wrong origin, relying party, signature, handle or an unverified person",
    [
      said(await signIn(laptop, { origin: "https://evil.example" })),
      said(await signIn(laptop, { rpId: "evil.example" })),
      said(await signIn(laptop, { signWith: generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey })),
      said(await signIn(laptop, { userHandle: ada.id })),
      said(await signIn(laptop, { flags: 0x01 })),
    ],
    Array.from({ length: 5 }, () => [403, "passkey_failed"]),
  );
  check("a counter that went back is refused", said(await signIn(laptop, { counter: 1 })), [403, "passkey_failed"]);
  elsewhere();
  const outcomes: number[] = [];
  for (const algorithm of [-8, -257] as const) {
    const other = new Authenticator(algorithm);
    const start = await begin("/v1/me/proof/passkey", undefined, kit.token);
    await register(kit.token, other, { kind: "passkey", ceremony: start.ceremony, credential: laptop.get(start.challenge) }, {}, `alg ${algorithm}`);
    other.counter = -1;
    outcomes.push((await signIn(other)).status, (await signIn(other, { counter: 0 })).status);
  }
  check("EdDSA and RS256 work, and a key that does not count stays at zero", outcomes, [200, 200, 200, 200]);

  const halfway = await signStep("kit");
  const forSecond = await begin("/v1/login/second/passkey", { challenge: halfway });
  const stranger = await begin();
  check(
    "a ceremony begun for something else is no second factor",
    said(await ask("POST", "/v1/login/second", null, { challenge: halfway, method: "passkey", ceremony: stranger.ceremony, credential: laptop.get(stranger.challenge) }, {}, calm)),
    [403, "passkey_failed"],
  );
  check(
    "one begun for this attempt is",
    (await ask("POST", "/v1/login/second", null, { challenge: halfway, method: "passkey", ceremony: forSecond.ceremony, credential: laptop.get(forSecond.challenge) }, {}, calm)).status,
    200,
  );
  const security = (await ask("GET", "/v1/me/security", kit.token, undefined, {}, calm)).body["passkeys"] as { list: { id: string; name: string }[] };
  const [head] = security.list;
  check("they are listed and renamed", [security.list.map((one) => one.name), (await ask("PATCH", `/v1/me/passkeys/${head?.id}`, kit.token, { name: "Desk" }, {}, calm)).body["name"]], [["Laptop", "alg -8", "alg -257"], "Desk"]);
  check("one of another account's is not found", said(await ask("PATCH", `/v1/me/passkeys/${head?.id}`, adaAgain, { name: "Mine" }, {}, calm)), [404, "passkey_not_found"]);
  check("removing one takes a factor, not the password", said(await ask("DELETE", `/v1/me/passkeys/${head?.id}`, kit.token, { proof: proofOf }, {}, calm)), [403, "proof_required"]);

  // ---- Google
  elsewhere();
  const g = createControlPlaneApp(options);
  const claimsFor = (sub: string, email: string, nonce: string, more: object = {}): Record<string, unknown> => ({
    iss: "https://accounts.google.com", aud: CLIENT, sub, email, email_verified: true, nonce, exp: Math.floor(Date.now() / 1000) + 600, ...more,
  });
  const start = async (): Promise<{ state: string; nonce: string; challenge: string; cookie: string }> => {
    const begunAt = await ask("GET", "/v1/google/start?to=%23%2Fwork", null, undefined, {}, g);
    const url = new URL(begunAt.location);
    return { state: url.searchParams.get("state") ?? "", nonce: url.searchParams.get("nonce") ?? "", challenge: url.searchParams.get("code_challenge") ?? "", cookie: begunAt.cookie };
  };
  const fragment = (answer: Answer): URLSearchParams => new URLSearchParams(answer.location.slice(2));
  const back = async (sub: string, email: string, more: object = {}, signer?: KeyObject): Promise<{ answer: Answer; cookie: string; state: string }> => {
    const flow = await start();
    const code = google.grant(claimsFor(sub, email, flow.nonce, more), flow.challenge, signer);
    return { answer: await ask("GET", `/v1/google/callback?state=${flow.state}&code=${code}`, null, undefined, { cookie: flow.cookie }, g), cookie: flow.cookie, state: flow.state };
  };
  const refusal = async (sub: string, email: string, more: object = {}, signer?: KeyObject): Promise<string | null> => fragment((await back(sub, email, more, signer)).answer).get("google_error");
  const finishGoogle = (code: string | null, cookie: string): Promise<Answer> => ask("POST", "/v1/google/finish", null, { code }, { cookie }, g);

  check("the page is told what is offered", (await ask("GET", "/v1/instance", null, undefined, {}, g)).body["signIn"], { google: true, passkeys: true });
  const offered = await ask("GET", "/v1/google/start", null, undefined, {}, g);
  const to = new URL(offered.location);
  check("Google is asked with state, nonce and PKCE S256, back to the public address", [to.searchParams.get("code_challenge_method"), to.searchParams.get("redirect_uri"), (to.searchParams.get("state") ?? "").length, (to.searchParams.get("nonce") ?? "").length], ["S256", `${ORIGIN}/v1/google/callback`, 43, 43]);

  const mia = account("mia", { email: "mia@example.com" });
  const linked = await back("g-mia", "mia@example.com");
  const code = fragment(linked.answer).get("google");
  check("the confirmed address finds its account, and no session is in the address", [linked.answer.status, fragment(linked.answer).get("to"), /rs_/.test(linked.answer.location), code !== null], [302, "#/work", false, true]);
  check("another browser cannot spend the code", said(await finishGoogle(code, "")), [403, "token_unusable"]);
  const finished = await finishGoogle(code, linked.cookie);
  check("this one gets the session", [finished.status, (finished.body["user"] as { id: string }).id], [200, mia.id]);
  check("once", said(await finishGoogle(code, linked.cookie)), [403, "token_unusable"]);
  check("linked from then on, whatever the address says", ((await finishGoogle(fragment((await back("g-mia", "else@example.com")).answer).get("google"), "")).status), 403);
  const later = await back("g-mia", "else@example.com");
  check("by its sub", ((await finishGoogle(fragment(later.answer).get("google"), later.cookie)).body["user"] as { id: string }).id, mia.id);
  const slow = await back("g-mia", "mia@example.com");
  offset += 61_000;
  check("the code lasts a minute", said(await finishGoogle(fragment(slow.answer).get("google"), slow.cookie)), [403, "token_unusable"]);

  const flow = await start();
  const grant = google.grant(claimsFor("g-mia", "mia@example.com", flow.nonce), flow.challenge);
  const other = await start();
  check("another browser's state is refused", fragment(await ask("GET", `/v1/google/callback?state=${flow.state}&code=${grant}`, null, undefined, { cookie: other.cookie }, g)).get("google_error"), "google_state");
  check("and no cookie at all", fragment(await ask("GET", `/v1/google/callback?state=${other.state}&code=${grant}`, null, undefined, {}, g)).get("google_error"), "google_state");
  const replayed = await back("g-mia", "mia@example.com");
  check("a state is used once", fragment(await ask("GET", `/v1/google/callback?state=${replayed.state}&code=x`, null, undefined, { cookie: replayed.cookie }, g)).get("google_error"), "google_state");
  const stale = await start();
  offset += 16 * 60_000;
  check("and lasts fifteen minutes", fragment(await ask("GET", `/v1/google/callback?state=${stale.state}&code=x`, null, undefined, { cookie: stale.cookie }, g)).get("google_error"), "google_state");
  elsewhere();
  check(
    "wrong nonce, audience, issuer, expiry or signature, and a spent code",
    [
      await refusal("g-mia", "mia@example.com", { nonce: "other" }),
      await refusal("g-mia", "mia@example.com", { aud: "somebody-else" }),
      await refusal("g-mia", "mia@example.com", { iss: "https://evil.example" }),
      await refusal("g-mia", "mia@example.com", { exp: Math.floor(Date.now() / 1000) - 3600 }),
      await refusal("g-mia", "mia@example.com", {}, generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey),
      fragment(await ask("GET", `/v1/google/callback?state=${(await start()).state}&code=nope`, null, undefined, {}, g)).get("google_error"),
    ],
    ["google_refused", "google_refused", "google_refused", "google_refused", "google_refused", "google_state"],
  );
  check("an address Google has not verified signs nobody in", await refusal("g-x", "mia@example.com", { email_verified: false }), "email_unconfirmed");
  account("claimer", { email: "victim@example.com", verified: false });
  check("an account whose address is not confirmed is not taken over", [await refusal("g-victim", "victim@example.com"), db.prepare("SELECT COUNT(*) AS n FROM google_links WHERE sub = 'g-victim'").get()?.["n"]], ["email_unconfirmed", 0]);
  writeSetting(db, "registration.email_domains", "example.com", null);
  check("a domain that is not allowed makes nobody", await refusal("g-out", "out@elsewhere.org"), "signup_prohibited");
  writeSetting(db, "registration.enabled", "false", null);
  check("nor does a closed registration", await refusal("g-new", "new@example.com"), "signup_prohibited");
  writeSetting(db, "registration.enabled", "true", null);
  const fresh = await back("g-new", "new@example.com");
  const newcomer = await finishGoogle(fragment(fresh.answer).get("google"), fresh.cookie);
  const newToken = String(newcomer.body["token"]);
  const newMe = (await ask("GET", "/v1/me", newToken, undefined, {}, g)).body;
  check("otherwise one is made, confirmed and without a password", [newMe["name"], newMe["emailVerified"], newMe["hasPassword"]], ["new", true, false]);
  check(
    "which is set with Google's proof, never by the session alone",
    [said(await ask("POST", "/v1/me/password", newToken, { newPassword: PASSWORD }, {}, g)), said(await ask("POST", "/v1/me/keys", newToken, {}, {}, g))],
    [[403, "proof_required"], [403, "proof_required"]],
  );
  check("the last way in cannot be removed", said(await ask("DELETE", "/v1/me/google", newToken, {}, {}, g)), [409, "last_way_in"]);

  // A round trip that proves the person, for an account with neither password nor passkey.
  const round = async (token: string, purpose: "link" | "proof", sub: string, body: object = {}): Promise<URLSearchParams> => {
    const begunAt = await ask("POST", "/v1/me/google/start", token, { purpose, to: "#/settings/account", ...body }, {}, g);
    if (begunAt.status !== 200) return new URLSearchParams({ refused: begunAt.code });
    const url = new URL(String(begunAt.body["url"]));
    const granted = google.grant(claimsFor(sub, `${sub}@example.com`, url.searchParams.get("nonce") ?? ""), url.searchParams.get("code_challenge") ?? "");
    return fragment(await ask("GET", `/v1/google/callback?state=${url.searchParams.get("state")}&code=${granted}`, null, undefined, { cookie: begunAt.cookie }, g));
  };
  check("a passkey cannot be added on the session alone", said(await ask("POST", "/v1/me/passkeys/begin", newToken, {}, {}, g)), [403, "proof_required"]);
  check("another Google account proves nothing", (await round(newToken, "proof", "g-mia")).get("google_error"), "google_other_account");
  const proof = (await round(newToken, "proof", "g-new")).get("google_proof");
  const googled = await ask("POST", "/v1/me/passkeys/begin", newToken, { proof: { kind: "google", code: proof } }, {}, g);
  check("a fresh Google sign-in does, once", [googled.status, said(await ask("POST", "/v1/me/passkeys/begin", newToken, { proof: { kind: "google", code: proof } }, {}, g))], [200, [403, "proof_required"]]);
  check("linking takes a proof too", (await round(adaAgain, "link", "g-ada")).get("refused"), "proof_required");
  check("and then links", [(await round(adaAgain, "link", "g-ada", { proof: proofOf })).get("google_linked"), ((await ask("GET", "/v1/me/security", adaAgain, undefined, {}, g)).body["google"] as { linked: unknown }).linked], ["1", { email: "g-ada@example.com" }]);
  check("one Google account is one account's", (await round(mia.token, "link", "g-ada", { proof: proofOf })).get("google_error"), "google_taken");
  check("unlinked with the password", said(await ask("DELETE", "/v1/me/google", adaAgain, { proof: proofOf }, {}, g)), [200, "ok"]);

  db.prepare("INSERT INTO user_recovery_codes (user_id, code_hash) VALUES (?, 'x')").run(mia.id);
  db.prepare("INSERT INTO user_totp (user_id, sealed, last_step, created_at) VALUES (?, 'v1.a.b.c', 0, 0)").run(mia.id);
  const factored = await back("g-mia", "mia@example.com");
  check("Google asks for the second factor too", said(await finishGoogle(fragment(factored.answer).get("google"), factored.cookie)), [403, "two_factor_required"]);

  // ---- through the team server's front, which is how a browser reaches all of this
  {
    const identity = serve({ fetch: g.fetch, hostname: "127.0.0.1", port: 0 });
    await new Promise<void>((resolve) => identity.once("listening", () => resolve()));
    const warnings: string[] = [];
    const front = await Front.create({ identityUrl: `http://127.0.0.1:${(identity.address() as AddressInfo).port}`, pageDir: null, trustedProxyHops: 0, onWarning: (line) => warnings.push(line) });
    const server = createServer((request, response) => front.handle(request, response));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const out = await fetch(`${base}/v1/google/start`, { redirect: "manual" });
    const cookie = (out.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const url = new URL(out.headers.get("location") ?? "http://none");
    const granted = google.grant(claimsFor("g-new", "new@example.com", url.searchParams.get("nonce") ?? ""), url.searchParams.get("code_challenge") ?? "");
    const returned = await fetch(`${base}/v1/google/callback?state=${url.searchParams.get("state")}&code=${granted}`, { redirect: "manual", headers: { cookie } });
    const once = new URLSearchParams((returned.headers.get("location") ?? "").slice(2)).get("google");
    const done = await fetch(`${base}/v1/google/finish`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ code: once }) });
    check(
      "the front passes the redirects and the cookie both ways",
      [out.status, /HttpOnly/.test(out.headers.get("set-cookie") ?? "") && /Secure/.test(out.headers.get("set-cookie") ?? "") && /SameSite=Lax/.test(out.headers.get("set-cookie") ?? ""), returned.status, done.status, warnings],
      [302, true, 302, 200, []],
    );
    server.close();
    identity.close();
  }

  // ---- the name and the picture
  const namer = account("namer");
  const rename = (name: string): Promise<Answer> => ask("PATCH", "/v1/me", namer.token, { name, proof: proofOf }, {}, g);
  check("a taken name, a case of one, and a bad one are refused", [said(await rename("ada")), said(await rename("ADA")), said(await rename("no spaces"))], [[409, "name_taken"], [409, "name_taken"], [400, "bad_request"]]);
  check("three changes a day", [said(await rename("one")), said(await rename("two")), said(await rename("three")), said(await rename("four"))], [[200, "ok"], [200, "ok"], [200, "ok"], [429, "too_many_attempts"]]);
  check("the sign-in goes on and the old name is free", [(await ask("GET", "/v1/me", namer.token, undefined, {}, g)).body["name"], said(await ask("PATCH", "/v1/me", account("heir").token, { name: "namer", proof: proofOf }, {}, g))], ["three", [200, "ok"]]);
  offset += 25 * 60 * 60_000;
  check("and a day later, again", said(await rename("four")), [200, "ok"]);

  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(300_000)]);
  const put = (bytes: Buffer): Promise<Answer> => ask("PUT", "/v1/me/picture", namer.token, new Uint8Array(bytes), { "content-type": "image/png" }, g);
  const kept = await put(png);
  const version = Number(kept.body["picture"]);
  check("a picture past the common body limit is taken", [kept.status, version > 0], [200, true]);
  check("by its bytes, not its name, and at most 1 MiB", [said(await put(Buffer.from("<svg onload=alert(1)>"))), said(await put(Buffer.concat([png, randomBytes(1024 * 1024)])))], [[400, "bad_request"], [413, "payload_too_large"]]);
  const got = await g.request(`/v1/users/${namer.id}/picture?v=${version}`, { headers: { authorization: `Bearer ${mia.token}` } });
  check("another signed in reads it", [got.status, got.headers.get("content-type"), got.headers.get("x-content-type-options"), Buffer.from(await got.arrayBuffer()).equals(png)], [200, "image/png", "nosniff", true]);
  check("nobody without a sign-in", (await g.request(`/v1/users/${namer.id}/picture?v=${version}`)).status, 401);
  check("asked by id, only those with one are named", (await ask("GET", `/v1/pictures?ids=${namer.id},${mia.id},u_none`, mia.token, undefined, {}, g)).body["pictures"], { [namer.id]: version });
  await ask("DELETE", "/v1/me/picture", namer.token, undefined, {}, g);
  check("and it goes", (await g.request(`/v1/users/${namer.id}/picture`, { headers: { authorization: `Bearer ${namer.token}` } })).status, 404);

  await ask("DELETE", `/v1/admin/users/${mia.id}`, root.token, undefined, {}, g);
  check(
    "a deleted account leaves none of it behind",
    ["user_totp", "user_recovery_codes", "user_passkeys", "google_links", "user_pictures", "user_name_changes"].map((table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`).get(mia.id)?.["n"]),
    [0, 0, 0, 0, 0, 0],
  );

  // ---- what the team server asks, having no credential of the people it asks about
  const teamKey = "t".repeat(64);
  const keyed = createControlPlaneApp({ ...options, teamKey });
  const asking = (token: string | null, ids: unknown, on = keyed): Promise<Answer> => ask("POST", "/v1/internal/accounts", token, { ids }, {}, on);
  const gone = account("gone");
  db.prepare("UPDATE users SET disabled_at = ? WHERE id = ?").run(Date.now(), gone.id);
  check("only the live ones are named", (await asking(teamKey, [namer.id, gone.id, "u_none"])).body["live"], [namer.id]);
  check(
    "with the key alone, and there is no route without one",
    [said(await asking(null, [])), said(await asking(namer.token, [])), said(await asking(teamKey, [], g)), said(await asking(teamKey, Array.from({ length: 201 }, () => "u")))],
    [[401, "invalid_api_key"], [401, "invalid_api_key"], [404, "not_found"], [400, "bad_request"]],
  );
  {
    const served = serve({ fetch: keyed.fetch, hostname: "127.0.0.1", port: 0 });
    await new Promise<void>((resolve) => served.once("listening", () => resolve()));
    const identityUrl = `http://127.0.0.1:${(served.address() as AddressInfo).port}`;
    const front = await Front.create({ identityUrl, pageDir: null, trustedProxyHops: 0, onWarning: () => {} });
    const server = createServer((request, response) => front.handle(request, response));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const through = async (path: string): Promise<number> =>
      (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { method: "POST", headers: { authorization: `Bearer ${teamKey}`, "content-type": "application/json" }, body: "{\"ids\":[]}" })).status;
    check("the front closes it to everybody outside", [await through("/v1/internal/accounts"), await through("/v1/Internal/accounts"), await through("/v1/%69nternal/accounts")], [404, 404, 404]);
    const identity = Identity.create(identityUrl, async () => {}, 60_000, teamKey);
    const ids = [namer.id, gone.id];
    check("the team server's reader answers the live ones", [...(await identity.live(ids))], [namer.id]);
    db.prepare("UPDATE users SET disabled_at = ? WHERE id = ?").run(Date.now(), namer.id);
    check("and holds an answer for its while", [...(await identity.live(ids))], [namer.id]);
    check("without a key everybody is", [...(await Identity.create(identityUrl, async () => {}).live(ids))], ids);
    const wrong = await Identity.create(identityUrl, async () => {}, 0, "another".repeat(8)).live(ids).then(() => "answered", (error: { code?: string }) => error.code);
    check("a key the two do not share is no answer, never everybody gone", wrong, "identity_unreachable");
    server.close();
    served.close();
  }

  drainDeferred();
  google.close();
  db.close();
}
