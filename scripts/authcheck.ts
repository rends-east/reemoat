#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  ALL_SCOPES,
  AUTH_LEEWAY_MS,
  CompositeVerifier,
  NO_CHANNEL,
  SharedSecretVerifier,
  SignedTokenVerifier,
  enrollmentIgnored,
  type ChannelIdentity,
} from "../src/auth.js";
import { generateStaticKey } from "@reemoat/protocol";
import { codeFingerprint, enroll, EnrollError, parseEnrollResponse } from "../src/enroll.js";
import { weighAnnouncement, type KeysetHeld } from "../src/keyset.js";
import { openStores, type StoredIdentity } from "../src/store/sqlite.js";
import { tmp } from "./tmp.js";
import {
  KEYSET_HEADER,
  KEYSET_ROOT_HEADER,
  KEYSET_VERSION_HEADER,
  formatKeysetPing,
  parseKeysetPing,
  parseKeysetVersion,
  readKeysetHeaders,
} from "../src/relay/protocol.js";
import {
  KEYSET_TYP,
  ROOT_TYP,
  TOKEN_TYP,
  jwkThumbprint,
  publicKeyToJwk,
  signCompact,
  signToken,
  x25519Jwk,
  type TokenClaims,
} from "../src/token.js";

// Offline driver for token verification and enrollment: keys are generated in process and `now` is passed in.

let failures = 0;

function check(name: string, got: unknown, want: unknown): void {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) {
    process.stdout.write(`  ok    ${name}\n`);
    return;
  }
  failures += 1;
  process.stdout.write(`  FAIL  ${name}\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}\n`);
}

function codeOf(result: { ok: boolean; code?: string }): string {
  return result.ok ? "(accepted)" : (result.code ?? "?");
}

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const attacker = generateKeyPairSync("ed25519");
const kid = "k_authcheck";
const identity = {
  machineId: "m_self",
  issuer: "reemoat-cp",
  keys: [{ kid, jwk: publicKeyToJwk(publicKey) }],
};

// A fixed instant, so every boundary below is exact rather than approximate.
const now = 1_800_000_000_000;
const iat = Math.floor(now / 1000);
const aliceDevice = generateStaticKey();
const malloryDevice = generateStaticKey();
const aliceThumbprint = jwkThumbprint(x25519Jwk(aliceDevice.publicKey));
const malloryThumbprint = jwkThumbprint(x25519Jwk(malloryDevice.publicKey));
const aliceChannel: ChannelIdentity = { peerKeyThumbprint: aliceThumbprint };

const claims: TokenClaims = {
  iss: "reemoat-cp",
  sub: "u_alice",
  aud: "m_self",
  jti: "t_1",
  iat,
  nbf: iat,
  exp: iat + 300,
  scp: ["session:read", "session:write", "not:a:real:scope"],
  cnf: { jkt: aliceThumbprint },
  dev: "dv_alice",
};

const skews: string[] = [];
const signed = new SignedTokenVerifier({ identity, onSuspectedClockSkew: (detail) => skews.push(detail) });
const good = signToken(claims, kid, privateKey);

process.stdout.write("\nsigned tokens\n");
const accepted = signed.verify(good, now, aliceChannel);
check("a well-formed token is accepted", accepted.ok, true);
if (accepted.ok) {
  check("subject is carried through", accepted.principal.subject, "u_alice");
  check("unknown scopes are dropped, not fatal", accepted.principal.scopes, ["session:read", "session:write"]);
  check("expiry is exposed in ms", accepted.principal.expiresAt, (iat + 300) * 1000);
  check("jti is carried through", accepted.principal.tokenId, "t_1");
}

process.stdout.write("\nforgery\n");
check(
  "a token for another machine is refused",
  codeOf(signed.verify(signToken({ ...claims, aud: "m_other" }, kid, privateKey), now)),
  "wrong_machine",
);
check(
  "a token from another issuer is refused",
  codeOf(signed.verify(signToken({ ...claims, iss: "somebody-else" }, kid, privateKey), now)),
  "wrong_issuer",
);
check(
  "a token signed by another key is refused",
  codeOf(signed.verify(signToken(claims, kid, attacker.privateKey), now)),
  "bad_signature",
);
check(
  "a token naming an unknown key is refused",
  codeOf(signed.verify(signToken(claims, "k_unknown", privateKey), now)),
  "unknown_key",
);

const b64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");
const payload = b64(claims);
check(
  'alg:"none" is refused',
  codeOf(signed.verify(`${b64({ alg: "none", typ: "reemoat+jwt", kid })}.${payload}.`, now)),
  "malformed_token",
);
check(
  "an HMAC alg is refused",
  codeOf(signed.verify(`${b64({ alg: "HS256", typ: "reemoat+jwt", kid })}.${payload}.AAAA`, now)),
  "malformed_token",
);
check(
  "a foreign typ is refused",
  codeOf(signed.verify(`${b64({ alg: "EdDSA", typ: "JWT", kid })}.${payload}.AAAA`, now)),
  "malformed_token",
);
// Non-canonical base64url would make one token a family sharing one signature, and jti meaningless.
check(
  "padded base64url is refused",
  codeOf(signed.verify(`${b64({ alg: "EdDSA", typ: "reemoat+jwt", kid })}==.${payload}.AA`, now)),
  "malformed_token",
);
// Buffer.from with base64url skips unknown characters, so without the re-encode check in b64uDecode the payload variant verifies.
const [goodHeader, goodPayload, goodSignature] = good.split(".") as [string, string, string];
check(
  "a non-canonical payload is refused",
  codeOf(signed.verify(`${goodHeader}.${goodPayload}!.${goodSignature}`, now)),
  "malformed_token",
);
check(
  "a non-canonical signature is refused",
  codeOf(signed.verify(`${goodHeader}.${goodPayload}.${goodSignature}!`, now)),
  "malformed_token",
);

process.stdout.write("\nthe clock\n");
const expMs = (iat + 300) * 1000;
const nbfMs = iat * 1000;
check("accepted exactly at the far edge of leeway", signed.verify(good, expMs + AUTH_LEEWAY_MS, aliceChannel).ok, true);
check("refused one ms past it", codeOf(signed.verify(good, expMs + AUTH_LEEWAY_MS + 1, aliceChannel)), "token_expired");
check("accepted exactly at the near edge of leeway", signed.verify(good, nbfMs - AUTH_LEEWAY_MS, aliceChannel).ok, true);
check("refused one ms before it", codeOf(signed.verify(good, nbfMs - AUTH_LEEWAY_MS - 1, aliceChannel)), "token_not_yet_valid");

skews.length = 0;
const late = signed.verify(good, expMs + AUTH_LEEWAY_MS + 30_000, aliceChannel);
check("a near miss reports suspected skew", skews.length, 1);
check("and says how far outside the window it fell", late.ok ? null : late.skewMs, 30_000);
skews.length = 0;
signed.verify(good, expMs + AUTH_LEEWAY_MS + 3_600_000, aliceChannel);
check("a wild miss does not", skews.length, 0);

skews.length = 0;
const early = signed.verify(good, nbfMs - AUTH_LEEWAY_MS - 30_000, aliceChannel);
check("a near miss the other way reports skew too", skews.length, 1);
check("and says how far the other way", early.ok ? null : early.skewMs, 30_000);
skews.length = 0;
signed.verify(good, nbfMs - AUTH_LEEWAY_MS - 3_600_000, aliceChannel);
check("a wild miss the other way does not", skews.length, 0);

process.stdout.write("\nthe shared secret\n");
const shared = new SharedSecretVerifier("hunter2");
check("the right secret is accepted", shared.verify("hunter2").ok, true);
check("a wrong secret is refused", codeOf(shared.verify("hunter3")), "bad_credential");
check("an empty credential is refused", codeOf(shared.verify("")), "missing_token");
const sharedOk = shared.verify("hunter2");
check("it grants every scope", sharedOk.ok ? [...sharedOk.principal.scopes] : null, [...ALL_SCOPES]);
check("it never expires", sharedOk.ok ? sharedOk.principal.expiresAt : "?", null);
// It names no key, so a channel that authenticated one refuses it, and a wrong guess there reads exactly as a right one (Q1.662).
check("the right secret on a channel is refused", codeOf(shared.verify("hunter2", now, aliceChannel)), "unbound_capability");
check("and a wrong one is refused alike", codeOf(shared.verify("hunter3", now, aliceChannel)), "unbound_capability");
check("the default channel is loopback", shared.verify("hunter2", now).ok, true);

// A capability names the device key the encrypted channel must have authenticated: authentication, not authorization.

process.stdout.write("\nthe device a capability was minted for\n");
{
  check("a capability presented by the device it names is accepted", signed.verify(good, now, aliceChannel).ok, true);
  if (signed.verify(good, now, aliceChannel).ok) {
    const principal = signed.verify(good, now, aliceChannel);
    check(
      "and the installation is carried through for the audit trail",
      principal.ok ? principal.principal.deviceId : "?",
      "dv_alice",
    );
  }

  check(
    "the same capability from another device is refused",
    codeOf(signed.verify(good, now, { peerKeyThumbprint: malloryThumbprint })),
    "wrong_device",
  );
  // No cnf is what an older control plane mints: its own code because the remedy is the operator's, and never accepted.
  const { cnf: _dropped, ...unbound } = claims;
  check(
    "a capability naming no device is refused over a channel that names one",
    codeOf(signed.verify(signToken(unbound, kid, privateKey), now, aliceChannel)),
    "unbound_capability",
  );
  const malformed = { ...claims, cnf: { jkt: "" } } as unknown as TokenClaims;
  check(
    "a confirmation claim that is present and malformed is malformed, not absent",
    codeOf(signed.verify(signToken(malformed, kid, privateKey), now, aliceChannel)),
    "malformed_token",
  );

  check(
    "a capability for another machine reports the machine, not the device",
    codeOf(signed.verify(signToken({ ...claims, aud: "m_other" }, kid, privateKey), now, NO_CHANNEL)),
    "wrong_machine",
  );
  check(
    "an expired capability from the wrong device reports the device",
    codeOf(signed.verify(good, expMs + AUTH_LEEWAY_MS + 1, { peerKeyThumbprint: malloryThumbprint })),
    "wrong_device",
  );
  // No channel and no cnf must stay accepted: that is the desktop app on loopback, reached through the NO_CHANNEL default.
  check("loopback accepts a capability with no channel to bind to", signed.verify(good, now, NO_CHANNEL).ok, true);
  check(
    "and one that names no device at all",
    signed.verify(signToken(unbound, kid, privateKey), now, NO_CHANNEL).ok,
    true,
  );
  check(
    "but it is still the same machine check",
    codeOf(signed.verify(signToken({ ...claims, aud: "m_other" }, kid, privateKey), now, NO_CHANNEL)),
    "wrong_machine",
  );
  // The auth gate calls verify with no channel argument, so the parameter default is driven too.
  check(
    "and the default channel answers exactly as naming it does",
    codeOf(signed.verify(signToken(unbound, kid, privateKey), now)),
    "(accepted)",
  );
}

process.stdout.write("\nboth modes at once\n");
const both = new CompositeVerifier(signed, shared);
check("a secret still works", both.verify("hunter2", now).ok, true);
check("but opens no channel", codeOf(both.verify("hunter2", now, aliceChannel)), "unbound_capability");
check("a signed token still works", both.verify(good, now, aliceChannel).ok, true);
check(
  "a bad signed token keeps its own failure",
  codeOf(both.verify(signToken({ ...claims, aud: "m_other" }, kid, privateKey), now)),
  "wrong_machine",
);

process.stdout.write("\nthe enrollment response\n");
const enrolled = parseEnrollResponse({
  machineId: "m_self",
  issuer: "reemoat-cp",
  keys: [{ kid, jwk: publicKeyToJwk(publicKey) }, { kid: "k_junk", jwk: { kty: "oct", k: "nope" } }],
});
check("usable keys survive", enrolled.keys.length, 1);
check("an unusable key is dropped, not fatal", enrolled.keys[0]?.kid, kid);
for (const [name, body] of [
  ["no machineId", { issuer: "x", keys: [{ kid, jwk: publicKeyToJwk(publicKey) }] }],
  ["no issuer", { machineId: "m", keys: [{ kid, jwk: publicKeyToJwk(publicKey) }] }],
  ["no keys at all", { machineId: "m", issuer: "x", keys: [] }],
  ["only unusable keys", { machineId: "m", issuer: "x", keys: [{ kid: "k", jwk: { kty: "oct" } }] }],
] as const) {
  let threw = false;
  try {
    parseEnrollResponse(body);
  } catch {
    threw = true;
  }
  check(`an enrollment response with ${name} is refused`, threw, true);
}

process.stdout.write("\nthe enrollment request\n");
{
  // fetch resolves at the headers, so enroll must clear its timer only after reading the body.
  const stalling = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.write("{");
  });
  await new Promise<void>((resolve) => stalling.listen(0, "127.0.0.1", () => resolve()));
  const stallPort = (stalling.address() as AddressInfo).port;

  // Raced against a watchdog because the regression hangs rather than fails; then(onOk, onErr) keeps the losing rejection handled.
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const code = await Promise.race([
    enroll({ controlPlane: `http://127.0.0.1:${stallPort}`, code: "ec_test", timeoutMs: 250 }).then(
      () => "(no error)",
      (error: unknown) => (error instanceof EnrollError ? error.code : "(not an EnrollError)"),
    ),
    new Promise<string>((resolve) => {
      watchdog = setTimeout(() => resolve("(never settled)"), 10_000);
    }),
  ]);
  clearTimeout(watchdog);
  check("a control plane that answers and then stalls is a timeout", code, "timeout");
  stalling.close();

  const refusing = createServer((_req, res) => {
    res.writeHead(409, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { code: "code_spent", message: "already used" } }));
  });
  await new Promise<void>((resolve) => refusing.listen(0, "127.0.0.1", () => resolve()));
  const refusePort = (refusing.address() as AddressInfo).port;
  let refusedCode = "(no error)";
  try {
    await enroll({ controlPlane: `http://127.0.0.1:${refusePort}`, code: "ec_spent", timeoutMs: 2_000 });
  } catch (error) {
    refusedCode = error instanceof EnrollError ? error.code : "(not an EnrollError)";
  }
  check("a refused code is reported as such", refusedCode, "code_rejected");
  refusing.close();

  // Method, path and content type are kept beside the body: a wrong path surfaces from enroll only as code_rejected.
  interface Recorded {
    method: string;
    path: string;
    contentType: string;
    body: string;
  }
  const posted: Recorded[] = [];
  const recording = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      posted.push({
        method: req.method ?? "(none)",
        path: req.url ?? "(none)",
        contentType: req.headers["content-type"] ?? "(none)",
        body: Buffer.concat(chunks).toString("utf8"),
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ machineId: "m_self", issuer: "reemoat-cp", keys: [{ kid, jwk: publicKeyToJwk(publicKey) }] }));
    });
  });
  await new Promise<void>((resolve) => recording.listen(0, "127.0.0.1", () => resolve()));
  const recordPort = (recording.address() as AddressInfo).port;

  const announced = Buffer.from(generateStaticKey().publicKey).toString("base64url");

  const bodyOf = (index: number): Record<string, unknown> => {
    const raw = posted[index]?.body;
    // An object either way, so a missing request fails an assertion by name instead of throwing.
    if (raw === undefined) return { "(no request arrived)": index };
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return { "(not an object)": raw };
      return parsed as Record<string, unknown>;
    } catch {
      return { "(unparseable)": raw };
    }
  };

  const exchangeErrors: string[] = [];
  const post = async (options: { code: string; machineKey?: string }): Promise<void> => {
    try {
      await enroll({ controlPlane: `http://127.0.0.1:${recordPort}`, timeoutMs: 2_000, ...options });
    } catch (error) {
      exchangeErrors.push(`${options.code}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  await post({ code: "ec_announced", machineKey: announced });
  await post({ code: "ec_silent" });
  await post({ code: "ec_blank", machineKey: "  \n\t " });
  await post({ code: " ec_padded \n", machineKey: `  ${announced}\n` });

  // A diagnostic only: an empty list is also what no calls would leave. The count below is the liveness check.
  check("no exchange threw", exchangeErrors, []);
  check("four requests reached the stub", posted.length, 4);

  // Exact arrays of distinct values, so a skipped request cannot hide the way it could behind a floor.
  const distinct = (pick: (entry: Recorded) => string): string[] => [...new Set(posted.map(pick))].sort();
  check("every one of them is a POST", distinct((entry) => entry.method), ["POST"]);
  check("to /v1/enroll and nothing else", distinct((entry) => entry.path), ["/v1/enroll"]);
  check("declaring itself JSON", distinct((entry) => entry.contentType), ["application/json"]);

  const withKey = bodyOf(0);
  check("the code a daemon redeems reaches the wire", withKey["code"], "ec_announced");
  check("and the machine key beside it, unaltered", withKey["machineKey"], announced);
  // The whole body: a third field would be a new dialect to an older control plane.
  check("and those two are the whole body", Object.keys(withKey).sort(), ["code", "machineKey"]);

  // Absent, not null or empty: an older daemon sent exactly { code }. `in`, because a missing body also reads as undefined.
  const silent = bodyOf(1);
  check("a daemon with no key to announce still sends its code", silent["code"], "ec_silent");
  check("and the field is absent rather than null", "machineKey" in silent, false);

  // Without the trim a whitespace-only key goes on the wire, the far side parses it to null, and the re-pin silently does not happen.
  const blank = bodyOf(2);
  check("whitespace is not a key to announce", blank["code"], "ec_blank");
  check("and it is absent too, not empty", "machineKey" in blank, false);

  const padded = bodyOf(3);
  check("a padded code reaches the wire trimmed", padded["code"], "ec_padded");
  check("and so does a padded key", padded["machineKey"], announced);

  recording.close();

  // Codes are single use, so a restart with the same code must be recognised without a network call.
  check("the same code fingerprints the same across a restart", codeFingerprint(" ec_test\n"), codeFingerprint("ec_test"));
  check(
    "a different code does not",
    codeFingerprint("ec_test") === codeFingerprint("ec_other"),
    false,
  );
  // A fingerprint, not the code: daemon.ts persists it as codeFp, and its width is a stored format.
  const fingerprinted = codeFingerprint("ec_test");
  check("a fingerprint does not carry the code it was made from", fingerprinted.includes("ec_test"), false);
  check("and it is a fixed-width hex digest", /^[0-9a-f]{32}$/.test(fingerprinted), true);
}

process.stdout.write("\na daemon that enrolled and is about to ignore it\n");
{
  // The half daemon.ts does not refuse: an enrolled daemon with REEMOAT_AUTH unset comes up shared_secret and is unreachable while /health answers.
  const enrolled = { machineId: "m_ffeaf8c7" };
  const warning = enrollmentIgnored(undefined, enrolled);
  check("an enrolled daemon with no REEMOAT_AUTH is warned about", warning !== null, true);
  check("and the warning names the machine it enrolled as", (warning ?? "").includes("m_ffeaf8c7"), true);
  check("and says what is lost, not just what is set", (warning ?? "").includes("relay"), true);

  // An explicit shared_secret is a supported break-glass move; only unset is warned about.
  check("an explicit shared_secret is a decision, not a mistake", enrollmentIgnored("shared_secret", enrolled), null);
  check("so is an explicit signed", enrollmentIgnored("signed", enrolled), null);
  check("and an explicit both", enrollmentIgnored("both", enrolled), null);
  // Empty counts as unset, as resolveAuthMode already treats it.
  check("an empty value is unset, not a decision", enrollmentIgnored("   ", enrolled) !== null, true);

  check("a daemon that never enrolled is not warned at", enrollmentIgnored(undefined, null), null);
  check("nor is one that never enrolled and asked for signed", enrollmentIgnored("signed", null), null);
}

process.stdout.write("\na key set announced on the tunnel dial\n");
{
  const ISS = "reemoat-cp";
  const pair = (name: string): { kid: string; jwk: ReturnType<typeof publicKeyToJwk>; privateKey: typeof privateKey } => {
    const made = generateKeyPairSync("ed25519");
    return { kid: `k_${name}`, jwk: publicKeyToJwk(made.publicKey), privateKey: made.privateKey };
  };
  const named = (key: { kid: string; jwk: unknown }): { kid: string; jwk: unknown } => ({ kid: key.kid, jwk: key.jwk });
  const k1 = pair("one");
  const k2 = pair("two");
  const stranger = pair("stranger");
  const root = pair("root");
  const root2 = pair("root2");
  const root3 = pair("root3");
  const otherRoot = pair("otherroot");

  const statement = (
    v: number,
    keys: { kid: string; jwk: unknown }[],
    signer = root,
    overrides: { iss?: string; kid?: string } = {},
  ): string =>
    signCompact(KEYSET_TYP, { iss: overrides.iss ?? ISS, v, iat, keys: keys.map(named) }, overrides.kid ?? signer.kid, signer.privateKey);
  const endorsement = (of: { kid: string; jwk: unknown }, by: ReturnType<typeof pair>, iss = ISS): string =>
    signCompact(ROOT_TYP, { iss, iat, root: named(of) }, by.kid, by.privateKey);

  const enrolled: KeysetHeld = { issuer: ISS, keys: [named(k1)], root: null, keysetVersion: null };
  const kids = (held: KeysetHeld): string[] => held.keys.map((key) => key.kid);
  /** A refusal's two halves: why, and that nothing at all moved. */
  const refusal = (held: KeysetHeld, announced: { statement: string | null; endorsements: string[] }): unknown[] => {
    const outcome = weighAnnouncement(held, announced);
    return [outcome.refused, outcome.next === held, outcome.rootChanged, outcome.keysChanged];
  };

  check("a relay that announces nothing changes nothing", refusal(enrolled, { statement: null, endorsements: [] }), ["absent", true, false, false]);
  check(
    "a statement with no root to check it against is refused",
    refusal(enrolled, { statement: statement(1, [k1, k2]), endorsements: [] }),
    ["no_root", true, false, false],
  );
  check(
    "an endorsement by a key this machine does not hold introduces nothing",
    refusal(enrolled, { statement: statement(1, [k1, k2]), endorsements: [endorsement(root, stranger)] }),
    ["no_root", true, false, false],
  );
  check(
    "nor one that names a held key and was signed by another",
    refusal(enrolled, {
      statement: statement(1, [k1, k2]),
      endorsements: [signCompact(ROOT_TYP, { iss: ISS, iat, root: named(root) }, k1.kid, stranger.privateKey)],
    }),
    ["no_root", true, false, false],
  );
  check(
    "nor one written for a different control plane",
    refusal(enrolled, { statement: statement(1, [k1, k2]), endorsements: [endorsement(root, k1, "somebody-else")] }),
    ["no_root", true, false, false],
  );
  check(
    "nor a statement dressed as an endorsement",
    refusal(enrolled, { statement: statement(1, [k1, k2]), endorsements: [statement(1, [k1], k1)] }),
    ["no_root", true, false, false],
  );

  const introduced = weighAnnouncement(enrolled, { statement: statement(1, [k1, k2]), endorsements: [endorsement(root, stranger), endorsement(root, k1)] });
  check("a held signing key introduces the root", [introduced.next.root?.kid, introduced.rootChanged], [root.kid, true]);
  check("and the statement it signed is taken whole", [introduced.refused, kids(introduced.next), introduced.next.keysetVersion], [null, [k1.kid, k2.kid], 1]);
  check("the identity it was weighed against is untouched", [kids(enrolled), enrolled.root, enrolled.keysetVersion], [[k1.kid], null, null]);

  const pinnedOnly = weighAnnouncement(enrolled, { statement: "not.a.statement", endorsements: [endorsement(root, k1)] });
  check(
    "a root introduced beside a statement that is refused is still pinned",
    [pinnedOnly.refused, pinnedOnly.next.root?.kid, kids(pinnedOnly.next), pinnedOnly.next.keysetVersion, pinnedOnly.keysChanged],
    ["unreadable", root.kid, [k1.kid], null, false],
  );

  const rooted = introduced.next;
  check(
    "a statement naming another root is refused",
    refusal(rooted, { statement: statement(2, [k2], otherRoot), endorsements: [] }),
    ["wrong_root", true, false, false],
  );
  check(
    "one that names the held root and was signed by another is refused",
    refusal(rooted, { statement: statement(2, [k2], otherRoot, { kid: root.kid }), endorsements: [] }),
    ["bad_signature", true, false, false],
  );
  check(
    "one for a different control plane is refused",
    refusal(rooted, { statement: statement(2, [k2], root, { iss: "somebody-else" }), endorsements: [] }),
    ["wrong_issuer", true, false, false],
  );
  check(
    "the statement already held is not newer",
    refusal(rooted, { statement: statement(1, [k1, k2]), endorsements: [] }),
    ["not_newer", true, false, false],
  );
  check(
    "one naming no usable key is refused, so the set is never emptied",
    refusal(rooted, { statement: statement(2, [{ kid: "k_junk", jwk: { kty: "oct", k: "nope" } }]), endorsements: [] }),
    ["no_usable_keys", true, false, false],
  );
  check(
    "a token is not a statement",
    refusal(rooted, { statement: signToken(claims, root.kid, root.privateKey), endorsements: [] }),
    ["unreadable", true, false, false],
  );
  check(
    "and a signing key cannot state the key set, whatever it claims in the header",
    refusal(rooted, { statement: statement(2, [k2], k1, { kid: root.kid }), endorsements: [] }),
    ["bad_signature", true, false, false],
  );
  check(
    "a held root is not replaced by a signing key's endorsement",
    refusal(rooted, { statement: null, endorsements: [endorsement(otherRoot, k1), endorsement(otherRoot, k2)] }),
    ["absent", true, false, false],
  );
  check(
    "nor by a root it never heard of",
    refusal(rooted, { statement: statement(2, [k2], otherRoot), endorsements: [endorsement(otherRoot, otherRoot)] }),
    ["wrong_root", true, false, false],
  );

  const retired = weighAnnouncement(rooted, { statement: statement(2, [k2]), endorsements: [] });
  check("a newer statement replaces the set, so a retired key is gone", [retired.refused, kids(retired.next), retired.next.keysetVersion, retired.rootChanged], [null, [k2.kid], 2, false]);
  check(
    "and the older one replayed cannot put it back",
    refusal(retired.next, { statement: statement(1, [k1, k2]), endorsements: [] }),
    ["not_newer", true, false, false],
  );

  const handed = weighAnnouncement(retired.next, { statement: statement(3, [k2], root2), endorsements: [endorsement(root2, root)] });
  check("the held root hands over to its successor", [handed.next.root?.kid, handed.rootChanged, handed.refused, handed.next.keysetVersion], [root2.kid, true, null, 3]);
  check(
    "after which the root it left signs nothing here",
    refusal(handed.next, { statement: statement(4, [k1], root), endorsements: [] }),
    ["wrong_root", true, false, false],
  );
  const chained = weighAnnouncement(retired.next, {
    statement: statement(5, [k2], root3),
    endorsements: [endorsement(root3, root2), endorsement(root2, root)],
  });
  check("a machine two roots behind follows both handovers", [chained.next.root?.kid, chained.refused, chained.next.keysetVersion], [root3.kid, null, 5]);
  const circled = weighAnnouncement(retired.next, {
    statement: null,
    endorsements: [endorsement(root2, root), endorsement(root, root2)],
  });
  check("two handovers naming each other are not followed in a circle", circled.next.root?.kid, root2.kid);

  const taking = new SignedTokenVerifier({ identity: { machineId: "m_self", issuer: ISS, keys: [...enrolled.keys] } });
  const byTwo = signToken(claims, k2.kid, k2.privateKey);
  const byOne = signToken(claims, k1.kid, k1.privateKey);
  check("before the statement a token by the new key is unknown", codeOf(taking.verify(byTwo, now)), "unknown_key");
  check("replacing the set is reported", taking.replaceKeys(introduced.next.keys), true);
  check("after it both keys verify", [taking.verify(byTwo, now).ok, taking.verify(byOne, now).ok], [true, true]);
  taking.replaceKeys(retired.next.keys);
  check("and once the old key is retired it stops", [codeOf(taking.verify(byOne, now)), taking.verify(byTwo, now).ok], ["unknown_key", true]);
  check("a set with no usable key is refused", taking.replaceKeys([{ kid: "k_junk", jwk: { kty: "oct" } }]), false);
  check("and changes nothing", [taking.keyCount, taking.verify(byTwo, now).ok], [1, true]);

  check(
    "a statement is not a token either",
    codeOf(new SignedTokenVerifier({ identity: { machineId: "m_self", issuer: ISS, keys: [named(root)] } }).verify(statement(1, [k1]), now)),
    "malformed_token",
  );

  // One payload every reader would take, so the typ is the only thing left to tell the three apart.
  const everything = { iss: ISS, sub: "u_alice", aud: "m_self", jti: "t_every", iat, nbf: iat, exp: iat + 300, scp: ["session:read"], v: 2, keys: [named(k2)], root: named(root) };
  const typed = (typ: string, by: ReturnType<typeof pair>): string => signCompact(typ, everything, by.kid, by.privateKey);
  const tokens = new SignedTokenVerifier({ identity: { machineId: "m_self", issuer: ISS, keys: [named(k1)] } });
  const introduces = (endorsements: string[]): string | null => weighAnnouncement(enrolled, { statement: null, endorsements }).next.root?.kid ?? null;
  const states = (text: string): string | null => weighAnnouncement(rooted, { statement: text, endorsements: [] }).refused;
  check(
    "under its own typ that payload is a token, an endorsement and a statement",
    [codeOf(tokens.verify(typed(TOKEN_TYP, k1), now)), introduces([typed(ROOT_TYP, k1)]), states(typed(KEYSET_TYP, root))],
    ["(accepted)", root.kid, null],
  );
  check(
    "under either other typ it is no token, whoever signed it",
    [codeOf(tokens.verify(typed(KEYSET_TYP, k1), now)), codeOf(tokens.verify(typed(ROOT_TYP, k1), now))],
    ["malformed_token", "malformed_token"],
  );
  check("nor an endorsement, though a held key signed it", introduces([typed(TOKEN_TYP, k1), typed(KEYSET_TYP, k1)]), null);
  check("nor a statement, though the held root signed it", [states(typed(TOKEN_TYP, root)), states(typed(ROOT_TYP, root))], ["unreadable", "unreadable"]);

  const base = { machineId: "m_self", issuer: ISS, keys: [named(k1)] };
  const withRoot = parseEnrollResponse({ ...base, root: named(root), keyset: statement(7, [k1, k2]) });
  check("enrollment pins the root it is handed", withRoot.root?.kid, root.kid);
  check("and takes the statement that verifies under it", [withRoot.keysetVersion, withRoot.keys.map((key) => key.kid)], [7, [k1.kid, k2.kid]]);
  const unverified = parseEnrollResponse({ ...base, root: named(root), keyset: statement(7, [k2], otherRoot) });
  check(
    "a statement that does not verify under that root is left out, and the keys answered stand",
    [unverified.root?.kid, unverified.keysetVersion, unverified.keys.map((key) => key.kid)],
    [root.kid, null, [k1.kid]],
  );
  const rootless = parseEnrollResponse({ ...base, keyset: statement(7, [k2]) });
  check("a statement with no root beside it is not taken on its own word", [rootless.root, rootless.keysetVersion, rootless.keys.length], [null, null, 1]);
  const older = parseEnrollResponse(base);
  check("an older control plane names neither, and enrollment is what it was", [older.root, older.keysetVersion], [null, null]);
  check("an unusable root is none", parseEnrollResponse({ ...base, root: { kid: "k_x", jwk: { kty: "oct" } } }).root, null);
  // Only ever turns the lock on, so nothing but the word itself counts (Q1.665).
  check(
    "a machine locks itself from the start only when told to in so many words",
    [older, parseEnrollResponse({ ...base, deviceLock: false }), parseEnrollResponse({ ...base, deviceLock: "true" }), parseEnrollResponse({ ...base, deviceLock: true })].map(
      (answer) => answer.deviceLock,
    ),
    [false, false, false, true],
  );
  check(
    "and skips asking about new devices only when told so, as for a machine its owner has no terminal on",
    [older, parseEnrollResponse({ ...base, deviceApproval: null }), parseEnrollResponse({ ...base, deviceApproval: false })].map((answer) => answer.deviceApproval),
    [true, true, false],
  );
  const daemonEntry = readFileSync(new URL("./daemon.ts", import.meta.url), "utf8");
  check(
    "before it dials, on a listener the lock covers, and never taking a lock off",
    [
      /result\.deviceLock && listensOn === "loopback"\) \{\s*deviceGate\.setLocked\(true\)/.test(daemonEntry),
      daemonEntry.indexOf("await buildVerifier()") < daemonEntry.indexOf("RelayTunnel.start({"),
      (daemonEntry.match(/deviceGate\.setLocked/g) ?? []).length,
    ],
    [true, true, 1],
  );

  // A real file, opened twice: what a restart verifies against is whatever this row holds.
  const path = join(tmp("reemoat-authcheck-"), "reemoat.db");
  const stored: StoredIdentity = {
    machineId: "m_self",
    issuer: ISS,
    keys: retired.next.keys.map(named),
    controlPlane: "https://cp.example",
    codeFp: codeFingerprint("ec_test"),
    enrolledAt: now,
    tunnelKey: "tk_test",
    relayUrl: "https://relay.example/",
    root: named(root),
    keysetVersion: 2,
  };
  const writer = openStores({ path, instanceId: "i_auth_w" });
  writer.identity.save(stored);
  writer.close();
  const reader = openStores({ path, instanceId: "i_auth_r" });
  check("the root, the version and the key set it named survive a restart", reader.identity.load(), stored);
  reader.identity.save({ ...stored, root: null, keysetVersion: null });
  check("re-enrolling against a control plane that names no root forgets the old one", [reader.identity.load()?.root, reader.identity.load()?.keysetVersion], [null, null]);
  reader.identity.save(stored);
  reader.db.prepare("UPDATE identity SET root_jwk = 'not json'").run();
  check("a root that cannot be read is none held, and the keys stand", [reader.identity.load()?.root, reader.identity.load()?.keys.length], [null, 1]);
  reader.close();

  // A file from before the columns existed: the same row, and nothing held that it did not have.
  const preRoot = new DatabaseSync(path);
  for (const column of ["root_kid", "root_jwk", "keyset_version"]) preRoot.exec(`ALTER TABLE identity DROP COLUMN ${column}`);
  preRoot.close();
  const upgraded = openStores({ path, instanceId: "i_auth_u" });
  check(
    "an identity enrolled before there was a root opens with none, and its keys as they were",
    [upgraded.identity.load()?.root, upgraded.identity.load()?.keysetVersion, upgraded.identity.load()?.keys, upgraded.identity.load()?.tunnelKey],
    [null, null, stored.keys, "tk_test"],
  );
  upgraded.identity.save(stored);
  check("and can take one from then on", upgraded.identity.load()?.root?.kid, root.kid);
  upgraded.close();

  check("the dial announces a version as digits", [parseKeysetVersion("12"), parseKeysetVersion(["7", "9"]), parseKeysetVersion("0")], [12, 7, 0]);
  check("and anything else is no announcement", [parseKeysetVersion("1.5"), parseKeysetVersion("-1"), parseKeysetVersion("v2"), parseKeysetVersion(undefined)], [null, null, null, null]);
  check("the ping carries the newest version", parseKeysetPing(formatKeysetPing(42)), 42);
  // Literals from here: a daemon and a relay from different releases meet on these bytes, and a round trip would agree with any spelling.
  check("spelled as every release spells it", [formatKeysetPing(42), parseKeysetPing("ks:42")], ["ks:42", 42]);
  check("each signed object has the typ another release compares it with", [KEYSET_TYP, ROOT_TYP], ["reemoat-keyset+jwt", "reemoat-root+jwt"]);
  check(
    "and the dial's three headers the names another release reads",
    [KEYSET_HEADER, KEYSET_ROOT_HEADER, KEYSET_VERSION_HEADER],
    ["x-reemoat-keyset", "x-reemoat-root", "x-reemoat-keyset-version"],
  );
  check("and a ping that carries something else says nothing", [parseKeysetPing(""), parseKeysetPing("ks:"), parseKeysetPing("42")], [null, null, null]);
  const headers = readKeysetHeaders(statement(1, [k1]), `${endorsement(root, k1)} not-a-jws ${endorsement(root, k2)}`);
  check("the 101's headers are read as a statement and its endorsements", [headers.statement !== null, headers.endorsements.length], [true, 2]);
  check("and absent headers as neither", readKeysetHeaders(undefined, undefined), { statement: null, endorsements: [] });
}

process.stdout.write(failures === 0 ? "\nall green\n\n" : `\n${failures} FAILED\n\n`);
process.exit(failures === 0 ? 0 : 1);
