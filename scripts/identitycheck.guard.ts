import { DatabaseSync } from "node:sqlite";
import { createControlPlaneApp, drainDeferred } from "../packages/control-plane/src/app.js";
import { mintEmailToken } from "../packages/control-plane/src/emails.js";
import { newId } from "../packages/control-plane/src/keys.js";
import { hashPassword } from "../packages/control-plane/src/password.js";
import { mintSession } from "../packages/control-plane/src/sessions.js";
import { writeSetting } from "../packages/control-plane/src/settings.js";
import { applyControlPlaneSchema } from "../packages/control-plane/src/store.js";
import { totpCode, totpStep } from "../packages/control-plane/src/totp.js";
import { Authenticator, standInGoogle, type Answer, type SecondFactorContext } from "./identitycheck.second-factor.js";

const PASSWORD = "the owner's own password";
const OTHER = "somebody else's password";
const ORIGIN = "https://team.example";
const CLIENT = "client-1.apps.example";
const DAY = 86_400_000;

/** One proof for every act on an account, a sign-up that is its sender's own, and what a wait may not outlive. */
export async function guard({ issuer, check }: SecondFactorContext): Promise<void> {
  process.stdout.write("\nwhat an account asks before it changes\n");
  const db = new DatabaseSync(":memory:");
  applyControlPlaneSchema(db);
  for (const [key, value] of [["mail.public_url", ORIGIN], ["registration.enabled", "true"], ["smtp.host", "smtp.example"], ["mail.from", "a@team.example"], ["smtp.auth", "none"]] as const) writeSetting(db, key, value, null);
  const google = await standInGoogle();
  const letters: { kind: string; to: string; text: string }[] = [];
  let offset = 0;
  const now = (): number => Date.now() + offset;
  const app = createControlPlaneApp({
    db, issuer, tokenTtlSeconds: 300, trustedProxyHops: 1, secretKey: "k".repeat(40), passkeys: true, now,
    mail: { enqueue: (one: never) => (letters.push(one), "m1"), wake() {} } as never,
    google: { clientId: CLIENT, clientSecret: "s3cret", endpoints: { authorize: `${google.url}/auth`, token: `${google.url}/token`, keys: `${google.url}/certs`, issuers: ["https://accounts.google.com"] } },
  });
  let visitor = 0;
  const elsewhere = (): void => void (visitor += 1);
  const ask = async (method: string, path: string, token: string | null, body?: unknown, extra: Record<string, string> = {}): Promise<Answer> => {
    const response = await app.request(path, {
      method,
      headers: { "x-forwarded-for": `10.1.${Math.floor(visitor / 250)}.${visitor % 250}`, ...(token !== null && { authorization: `Bearer ${token}` }), ...(body !== undefined && { "content-type": "application/json" }), ...extra },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    const read = ((response.headers.get("content-type") ?? "").includes("json") ? JSON.parse(text) : {}) as Record<string, unknown>;
    const error = read["error"] as { code?: string; detail?: Record<string, unknown> } | undefined;
    return { status: response.status, code: error?.code ?? "ok", body: read, detail: error?.detail ?? {}, location: response.headers.get("location") ?? "", cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "" };
  };
  const said = (answer: Answer): [number, string] => [answer.status, answer.code];
  const hash = await hashPassword(PASSWORD, "authenticated");
  const account = (name: string, more: { password?: boolean; admin?: boolean } = {}): { id: string; token: string } => {
    const id = newId("u");
    db.prepare("INSERT INTO users (id, name, is_admin, created_at) VALUES (?, ?, ?, ?)").run(id, name, more.admin === true ? 1 : 0, Date.now());
    if (more.password !== false) db.prepare("INSERT INTO user_passwords (user_id, hash, updated_at) VALUES (?, ?, ?)").run(id, hash, Date.now());
    db.prepare("INSERT INTO user_emails (user_id, email, email_folded, verified_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(id, `${name}@example.com`, `${name}@example.com`, Date.now(), Date.now());
    return { id, token: mintSession(db, id, { ip: null, userAgent: null }, null).token };
  };
  const signIn = (id: string): string => mintSession(db, id, { ip: null, userAgent: null }, null).token;
  const byPassword = { proof: { kind: "password", password: PASSWORD } };
  const login = (name: string, password = PASSWORD, extra: Record<string, string> = {}): Promise<Answer> => ask("POST", "/v1/login", null, { name, password }, extra);

  type Act = [name: string, method: string, path: string, body: Record<string, unknown>];
  const acts = (id: string): Act[] => [
    ["a key", "POST", "/v1/me/keys", { name: "k" }],
    ["the address", "PUT", "/v1/me/email", { email: `${id.toLowerCase()}@new.example` }],
    ["the name", "PATCH", "/v1/me", { name: `n-${id.slice(-6).toLowerCase()}` }],
    ["other sign-ins", "DELETE", "/v1/me/sessions?keepCurrent=1", {}],
    ["the password", "POST", "/v1/me/password", { newPassword: "a brand new password 1" }],
  ];
  const tried = async (token: string, id: string, more: () => Promise<object> | object): Promise<[string, number, string][]> => {
    const out: [string, number, string][] = [];
    for (const [name, method, path, body] of acts(id)) {
      elsewhere();
      if (path.startsWith("/v1/me/sessions")) signIn(id);
      const answer = await ask(method, path, token, { ...body, ...(await more()) });
      out.push([name, answer.status < 300 ? 200 : answer.status, answer.code]);
    }
    return out;
  };
  const every = (status: number, code: string): [string, number, string][] => acts("x").map(([name]) => [name, status, code]);

  try {
    // ---- with a password only
    const plain = account("plain");
    check("with a password alone, each of them takes it", (await tried(plain.token, plain.id, () => ({}))).filter(([, status]) => status < 400), []);
    check("and is done with it", await tried(plain.token, plain.id, () => byPassword), every(200, "ok"));

    // ---- with an authenticator app
    const two = account("two");
    const setup = await ask("POST", "/v1/me/two-factor/totp", two.token, byPassword);
    const secret = String(setup.body["secret"]);
    await ask("POST", "/v1/me/two-factor/totp/confirm", two.token, { code: totpCode(secret, totpStep(now())) });
    check("with a second step on, the password proves none of them", await tried(two.token, two.id, () => byPassword), every(403, "proof_required"));
    check("nor sent the old way", said(await ask("POST", "/v1/me/keys", two.token, { name: "k", currentPassword: PASSWORD })), [403, "proof_required"]);
    check("nor deletes the account", [said(await ask("POST", "/v1/me/delete", two.token, byPassword)), db.prepare("SELECT 1 FROM users WHERE id = ?").get(two.id) !== undefined], [[403, "proof_required"], true]);
    const code = (): object => {
      offset += 31_000;
      return { proof: { kind: "totp", code: totpCode(secret, totpStep(now())) } };
    };
    check("a code does", await tried(two.token, two.id, code), every(200, "ok"));

    // ---- with a passkey and nothing else
    const lone = account("lone", { password: false });
    const device = new Authenticator();
    db.prepare("INSERT INTO google_links (user_id, sub, email, linked_at) VALUES (?, 'g-lone', 'lone@example.com', 1)").run(lone.id);
    const googleProof = async (token: string, sub: string): Promise<object> => {
      const begun = await ask("POST", "/v1/me/google/start", token, { purpose: "proof", to: "#/" });
      const url = new URL(String(begun.body["url"]));
      const granted = google.grant(
        { iss: "https://accounts.google.com", aud: CLIENT, sub, email: `${sub}@example.com`, email_verified: true, nonce: url.searchParams.get("nonce"), exp: Math.floor(Date.now() / 1000) + 600 },
        url.searchParams.get("code_challenge") ?? "",
      );
      const back = await ask("GET", `/v1/google/callback?state=${url.searchParams.get("state")}&code=${granted}`, null, undefined, { cookie: begun.cookie });
      return { proof: { kind: "google", code: decodeURIComponent(/google_proof=([^&]+)/.exec(back.location)?.[1] ?? "") } };
    };
    check("an account with Google alone is not refused for having no password", (await tried(lone.token, lone.id, () => ({}))).filter(([, status, why]) => status !== 403 || why !== "proof_required"), []);
    check("and acts on Google's word", (await tried(lone.token, lone.id, () => googleProof(lone.token, "g-lone"))).filter(([, status]) => status !== 200), []);
    const bare = account("bare", { password: false });
    db.prepare("INSERT INTO google_links (user_id, sub, email, linked_at) VALUES (?, 'g-bare', 'bare@example.com', 1)").run(bare.id);
    const begun = await ask("POST", "/v1/me/passkeys/begin", bare.token, await googleProof(bare.token, "g-bare"));
    check("a passkey is added", (await ask("POST", "/v1/me/passkeys", bare.token, { ceremony: begun.body["ceremony"], credential: device.create((begun.body["options"] as { challenge: string }).challenge), name: "Laptop" })).status < 300, true);
    const passkey = async (): Promise<object> => {
      const asked = await ask("POST", "/v1/me/proof/passkey", bare.token, {});
      return { proof: { kind: "passkey", ceremony: asked.body["ceremony"], credential: device.get((asked.body["options"] as { challenge: string }).challenge) } };
    };
    await ask("DELETE", "/v1/me/google", bare.token, await passkey());
    check("where a passkey is all there is, the sign-in alone proves nothing", (await tried(signIn(bare.id), bare.id, () => ({}))).filter(([, status, why]) => status !== 403 || why !== "proof_required"), []);
    check("and the passkey does", (await tried(bare.token, bare.id, passkey)).filter(([, status]) => status !== 200), []);

    process.stdout.write("  Google's link\n");
    const vic = account("vic");
    letters.length = 0;
    const linking = await ask("POST", "/v1/me/google/start", vic.token, { purpose: "link", to: "#/", ...byPassword });
    const url = new URL(String(linking.body["url"]));
    const granted = google.grant(
      { iss: "https://accounts.google.com", aud: CLIENT, sub: "other", email: "other@example.com", email_verified: true, nonce: url.searchParams.get("nonce"), exp: Math.floor(Date.now() / 1000) + 600 },
      url.searchParams.get("code_challenge") ?? "",
    );
    await ask("GET", `/v1/google/callback?state=${url.searchParams.get("state")}&code=${granted}`, null, undefined, { cookie: linking.cookie });
    await drainDeferred();
    const linked = (id: string): boolean => db.prepare("SELECT 1 FROM google_links WHERE user_id = ?").get(id) !== undefined;
    check("a link is told by a letter", [linked(vic.id), letters.map((one) => [one.kind, one.to])], [true, [["security_notice", "vic@example.com"]]]);
    letters.length = 0;
    const reset = mintEmailToken(db, vic.id, "reset", "vic@example.com", 60_000);
    check("a password set by mail drops a link with another address", [(await ask("POST", "/v1/reset", null, { token: reset.token, newPassword: "a brand new password 2" })).status < 300, linked(vic.id)], [true, false]);
    const own = account("own-link");
    db.prepare("INSERT INTO google_links (user_id, sub, email, linked_at) VALUES (?, 'g-own', 'own-link@example.com', 1)").run(own.id);
    const again = mintEmailToken(db, own.id, "reset", "own-link@example.com", 60_000);
    await ask("POST", "/v1/reset", null, { token: again.token, newPassword: "a brand new password 3" });
    check("and keeps one with the account's own", linked(own.id), true);

    process.stdout.write("  signing up\n");
    const register = (name: string, password: string, email = "carol@corp.example"): Promise<Answer> => ask("POST", "/v1/register", null, { name, email, password, acceptedTerms: true });
    const pressed = (): string => /confirm#t=([\w-]+)/.exec(letters.at(-1)?.text ?? "")?.[1] ?? "";
    const confirm = (token: string, more: object = {}): Promise<Answer> => ask("POST", "/v1/register/confirm", null, { token, ...more });
    letters.length = 0;
    const first = await register("carol", OTHER);
    await drainDeferred();
    const firstLink = pressed();
    elsewhere();
    const second = await register("carol", PASSWORD);
    await drainDeferred();
    const secondLink = pressed();
    check("each request is its own, with a letter of its own", [said(first)[1], said(second)[1], letters.length, firstLink !== secondLink], ["ok", "ok", 2, true]);
    check("each is told a word to come back with", [typeof first.body["claim"], first.body["claim"] !== second.body["claim"]], ["string", true]);
    elsewhere();
    check("a link alone makes no account", said(await confirm(firstLink)), [403, "password_required"]);
    check("nor with another's password or word", [said(await confirm(firstLink, { password: PASSWORD })), said(await confirm(firstLink, { claim: second.body["claim"] }))], [[403, "wrong_password"], [403, "wrong_password"]]);
    check("one's own link with one's own password does", (await confirm(secondLink, { password: PASSWORD })).status < 300, true);
    elsewhere();
    check("the other request is over", (await confirm(firstLink, { password: OTHER })).status >= 400, true);
    check("the account is of who confirmed it", [(await login("carol")).status, (await login("carol", OTHER)).status], [200, 401]);
    elsewhere();
    const third = await register("dora", PASSWORD, "dora@corp.example");
    await drainDeferred();
    check("the browser that asked needs no password", (await confirm(pressed(), { claim: third.body["claim"] })).status < 300, true);
    elsewhere();
    const taken = await register("zed", PASSWORD, "dora@corp.example");
    check("an address that is taken answers alike", [taken.status, Object.keys(taken.body).sort()], [second.status, Object.keys(second.body).sort()]);
    const quiet = letters.length;
    check("an address whose letters only look alike is refused", (await register("kel", PASSWORD, "dora@Korp.example")).status, 400);
    check("and nobody is written to", letters.length, quiet);

    process.stdout.write("  what a wait may not outlive\n");
    const count = (table: string, id: string): number => Number(db.prepare(`SELECT count(*) n FROM ${table} WHERE user_id = ? AND revoked_at IS NULL`).get(id)?.["n"]);
    const moved = await hashPassword("the password it became", "authenticated");
    const during = async <T>(asked: Promise<T>, change: () => void): Promise<T> => {
      await new Promise((resolve) => setTimeout(resolve, 12));
      change();
      return asked;
    };
    const swap = (id: string) => (): void => {
      db.prepare("UPDATE user_passwords SET hash = ? WHERE user_id = ?").run(moved, id);
      db.prepare("UPDATE user_sessions SET revoked_at = ? WHERE user_id = ?").run(Date.now(), id);
    };
    const rae = account("rae");
    elsewhere();
    check("a sign-in begun on the old password", [said(await during(login("rae"), swap(rae.id))), count("user_sessions", rae.id)], [[401, "invalid_login"], 0]);
    const rob = account("rob");
    check("a key begun on it", [(await during(ask("POST", "/v1/me/keys", rob.token, { name: "k", ...byPassword }), swap(rob.id))).status, count("api_keys", rob.id)], [401, 0]);
    const roy = account("roy");
    await during(ask("POST", "/v1/me/password", roy.token, { newPassword: "what the other one chose", ...byPassword }), swap(roy.id));
    check("a new password begun on it", db.prepare("SELECT hash FROM user_passwords WHERE user_id = ?").get(roy.id)?.["hash"] === moved, true);
    const ria = account("ria");
    elsewhere();
    check("the check of a password begun before a sign-in ended", (await during(ask("POST", "/v1/me/keys", ria.token, { name: "k", ...byPassword }), () => void db.prepare("UPDATE user_sessions SET revoked_at = ? WHERE user_id = ?").run(Date.now(), ria.id))).status, 401);

    process.stdout.write("  guessing\n");
    account("dave");
    const guesses: number[] = [];
    for (let at = 1; at <= 40; at += 1) guesses.push((await login("dave", `guess number ${at} of many`, { "x-forwarded-for": `2001:db8:1:1::${at.toString(16)}` })).status);
    check("one network's addresses are one address", guesses.slice(-30).every((status) => status === 429), true);
    check("another network is not held back by it", (await login("dave", PASSWORD, { "x-forwarded-for": "2001:db8:1:2::1" })).status, 200);
    const erin = account("erin");
    letters.length = 0;
    for (let at = 0; at < 25; at += 1) await login("erin", `guess ${at} from everywhere`, { "x-forwarded-for": `198.51.${at}.7` });
    await drainDeferred();
    const told = letters.filter((one) => one.to === "erin@example.com").length;
    check("many wrong passwords from everywhere are told once", told, 1);
    check("and hold nobody out", (await login("erin", PASSWORD, { "x-forwarded-for": "203.0.113.200" })).status, 200);
    void erin;

    const finn = account("finn");
    const his = await ask("POST", "/v1/me/two-factor/totp", finn.token, byPassword);
    const key = String(his.body["secret"]);
    await ask("POST", "/v1/me/two-factor/totp/confirm", finn.token, { code: totpCode(key, totpStep(now())) });
    letters.length = 0;
    let wrong = 0;
    const until = now() + DAY;
    let step = 0;
    while (now() < until && step < 5_000) {
      step += 1;
      elsewhere();
      const half = await login("finn");
      const challenge = half.detail["challenge"];
      if (typeof challenge !== "string") {
        offset += 60_000;
        continue;
      }
      const answer = await ask("POST", "/v1/login/second", null, { challenge, method: "totp", code: "000000" });
      if (answer.status === 429) offset += Math.max(60_000, Number(answer.detail["retryAfterSeconds"] ?? 0) * 1000);
      else wrong += 1;
    }
    await drainDeferred();
    check("a day of wrong codes is a couple of dozen of them", [wrong >= 20, wrong <= 30], [true, true]);
    check("and its person is told that the password is known", letters.filter((one) => one.kind === "security_notice" && one.to === "finn@example.com").length, 1);
  } finally {
    google.close();
    db.close();
  }
}
