import { spawn } from "node:child_process";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createControlPlaneApp } from "../packages/control-plane/src/app.js";
import { adoptDevice } from "../packages/control-plane/src/devices.js";
import { newApiKey, newId } from "../packages/control-plane/src/keys.js";
import { hashPassword } from "../packages/control-plane/src/password.js";
import { mintSession } from "../packages/control-plane/src/sessions.js";
import { DEFAULT_THROTTLE } from "../packages/control-plane/src/throttle.js";

export interface PasswordProofContext {
  db: DatabaseSync;
  issuer: string;
  check: (name: string, got: unknown, want: unknown) => void;
}

const PASSWORD = "the owner's own password";
const CPCTL = fileURLToPath(new URL("../packages/control-plane/scripts/cpctl.ts", import.meta.url));

/** What a stolen sign-in may not do with nothing else in hand: make a key, end another device or another sign-in (Q1.667). */
export async function passwordProof(ctx: PasswordProofContext): Promise<void> {
  const { db, issuer, check } = ctx;
  process.stdout.write("\nwhat a stolen sign-in may not do alone\n");

  const app = createControlPlaneApp({ db, issuer, tokenTtlSeconds: 300 });
  const hash = await hashPassword(PASSWORD, "authenticated");
  const now = Date.now();

  const account = (name: string, withPassword = true): string => {
    const id = newId("u");
    db.prepare("INSERT INTO users (id, name, is_admin, created_at) VALUES (?, ?, 0, ?)").run(id, name, now);
    if (withPassword) db.prepare("INSERT INTO user_passwords (user_id, hash, updated_at) VALUES (?, ?, ?)").run(id, hash, now);
    return id;
  };
  const signIn = (user: string, device: string | null): { token: string; id: string } =>
    mintSession(db, user, { ip: null, userAgent: null }, device);
  const keyFor = (user: string): string => {
    const key = newApiKey();
    db.prepare("INSERT INTO api_keys (id, user_id, prefix, key_hash, created_at) VALUES (?, ?, ?, ?, ?)").run(newId("ak"), user, key.prefix, key.hash, now);
    return key.key;
  };
  const send = (method: string, path: string, token: string, body?: object): Promise<Response> =>
    Promise.resolve(
      app.request(path, {
        method,
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  const ask = async (method: string, path: string, token: string, currentPassword?: string): Promise<[number, string]> => {
    const response = await send(method, path, token, currentPassword === undefined ? (path === "/v1/me/keys" ? { name: "proof" } : undefined) : { currentPassword, ...(path === "/v1/me/keys" && { name: "proof" }) });
    const body = (await response.json()) as { error?: { code?: string } };
    return [response.status, body.error?.code ?? "ok"];
  };
  /** Which device a sign-in ends up on when it registers as `id`. */
  const registerAs = async (token: string, id: string): Promise<string> =>
    String(((await (await send("POST", "/v1/me/devices", token, { id, name: "Taken", platform: "macos" })).json()) as { id?: unknown }).id);
  const count = (table: "api_keys" | "devices" | "user_sessions", user: string): number =>
    Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ? AND revoked_at IS NULL`).get(user)?.["n"]);
  const live = (user: string): number[] => [count("api_keys", user), count("devices", user), count("user_sessions", user)];

  /** Signed in on a Mac and a phone, with a script's key: whoever holds the Mac's sign-in is the thief below. */
  const household = (name: string) => {
    const user = account(name);
    const mac = adoptDevice(db, user, null, { name: "Mac", platform: "macos", publicKey: null });
    const phone = adoptDevice(db, user, null, { name: "Phone", platform: "ios", publicKey: null });
    return { user, mac, phone, stolen: signIn(user, mac), onPhone: signIn(user, phone), script: keyFor(user) };
  };

  type Household = ReturnType<typeof household>;
  const acts: [string, string, (of: Household) => string][] = [
    ["a new API key", "POST", () => "/v1/me/keys"],
    ["retiring another device", "DELETE", (of) => `/v1/me/devices/${of.phone}`],
    ["ending another sign-in", "DELETE", (of) => `/v1/me/sessions/${of.onPhone.id}`],
    ["ending every other sign-in", "DELETE", () => "/v1/me/sessions?keepCurrent=1"],
    ["ending all of them", "DELETE", () => "/v1/me/sessions"],
  ];
  for (const [at, [what, method, path]] of acts.entries()) {
    const of = household(`proof-${String(at)}`);
    check(
      `${what} is refused to a sign-in and to an API key with no password, and with a wrong one, and changes nothing`,
      [
        await ask(method, path(of), of.stolen.token),
        await ask(method, path(of), of.script),
        await ask(method, path(of), of.stolen.token, "a guess"),
        live(of.user),
      ],
      [[400, "password_required"], [400, "password_required"], [401, "invalid_password"], [1, 2, 2]],
    );
  }

  const { user: tess, mac, phone, stolen, onPhone } = household("tess-proof");
  check(
    "a device that is not there, or not yours, is still a 404 with no password asked",
    [await ask("DELETE", "/v1/me/devices/dv_none", stolen.token), await ask("DELETE", "/v1/me/sessions/s_none", stolen.token)],
    [[404, "device_not_found"], [404, "session_not_found"]],
  );

  process.stdout.write("  with the password\n");
  check("a key is made", await ask("POST", "/v1/me/keys", stolen.token, PASSWORD), [201, "ok"]);
  check("another sign-in ends", await ask("DELETE", `/v1/me/sessions/${onPhone.id}`, stolen.token, PASSWORD), [200, "ok"]);
  signIn(tess, phone);
  check("another device is retired, and its sign-ins with it", [await ask("DELETE", `/v1/me/devices/${phone}`, stolen.token, PASSWORD), live(tess).slice(1)], [[200, "ok"], [1, 1]]);
  check("a retired one is gone, password or not", await ask("DELETE", `/v1/me/devices/${phone}`, stolen.token, PASSWORD), [404, "device_not_found"]);

  process.stdout.write("  what is your own\n");
  check("the one sign-in left ends with no password", await ask("DELETE", "/v1/me/sessions", stolen.token), [200, "ok"]);
  const again = signIn(tess, mac);
  check("so does naming your own", await ask("DELETE", `/v1/me/sessions/${again.id}`, again.token), [200, "ok"]);
  const held = signIn(tess, mac);
  check("and the device you hold is yours to retire", await ask("DELETE", `/v1/me/devices/${mac}`, held.token), [200, "ok"]);

  process.stdout.write("  what it may not call its own\n");
  const nora = household("nora-proof");
  check("a sign-in stays on the device it has, whichever it names", await registerAs(nora.stolen.token, nora.phone), nora.mac);
  check("so the other one is still another's to retire", await ask("DELETE", `/v1/me/devices/${nora.phone}`, nora.stolen.token), [400, "password_required"]);
  check(
    "and retiring its own ends it",
    [await ask("DELETE", `/v1/me/devices/${nora.mac}`, nora.onPhone.token, PASSWORD), (await ask("GET", "/v1/me", nora.stolen.token))[0]],
    [[200, "ok"], 401],
  );
  const loose = signIn(nora.user, null);
  const landed = await registerAs(loose.token, nora.phone);
  check("one with no device takes none that somebody is signed in on", [landed === nora.phone, landed.startsWith("dv_")], [false, true]);
  const spare = adoptDevice(db, nora.user, null, { name: "Spare", platform: "linux", publicKey: null });
  check("and does take one nobody is", await registerAs(signIn(nora.user, null).token, spare), spare);
  const beside = signIn(nora.user, nora.phone);
  check("a device two are signed in on is no longer one's own to retire", await ask("DELETE", `/v1/me/devices/${nora.phone}`, beside.token), [400, "password_required"]);

  process.stdout.write("  what outlives the password it was made under\n");
  const olga = account("olga-proof");
  db.prepare("UPDATE users SET is_admin = 1 WHERE id = ?").run(olga);
  const guest = account("guest-proof");
  const taken = signIn(olga, null).token;
  const box = String(((await (await send("POST", "/v1/machines", taken, { name: "olga-box" })).json()) as { machine?: { id?: unknown } }).machine?.id);
  const saying = async (method: string, path: string, token: string, body: object): Promise<[number, string]> => {
    const response = await send(method, path, token, body);
    return [response.status, ((await response.json()) as { error?: { code?: string } }).error?.code ?? "ok"];
  };
  const share = { userId: guest, scopes: ["session:read"] };
  const shared = (): number => Number(db.prepare("SELECT COUNT(*) AS n FROM grants WHERE user_id = ?").get(guest)?.["n"]);
  check(
    "sharing a machine with another account asks for it, and a wrong one shares nothing",
    [
      await saying("PUT", `/v1/machines/${box}/grants`, taken, share),
      await saying("PUT", `/v1/machines/${box}/grants`, keyFor(olga), share),
      await saying("PUT", `/v1/machines/${box}/grants`, taken, { ...share, currentPassword: "a guess" }),
      shared(),
    ],
    [[400, "password_required"], [400, "password_required"], [401, "invalid_password"], 0],
  );
  check("a machine that is not yours is still a 404 with none asked", await saying("PUT", "/v1/machines/m_none/grants", taken, share), [404, "machine_not_found"]);
  check("with it the share is made", [await saying("PUT", `/v1/machines/${box}/grants`, taken, { ...share, currentPassword: PASSWORD }), shared()], [[200, "ok"], 1]);
  check("and ending one asks for nothing", [await ask("DELETE", `/v1/machines/${box}/grants?userId=${guest}`, taken), shared()], [[200, "ok"], 0]);

  const admins = (): number => Number(db.prepare("SELECT COUNT(*) AS n FROM users WHERE is_admin = 1 AND name LIKE 'second-%'").get()?.["n"]);
  check(
    "making another admin asks for it too",
    [
      await saying("POST", "/v1/admin/users", taken, { name: "second-one", isAdmin: true }),
      await saying("POST", "/v1/admin/users", taken, { name: "second-one", isAdmin: true, currentPassword: "a guess" }),
      admins(),
    ],
    [[400, "password_required"], [401, "invalid_password"], 0],
  );
  check("with it one is made", [await saying("POST", "/v1/admin/users", taken, { name: "second-one", isAdmin: true, currentPassword: PASSWORD }), admins()], [[201, "ok"], 1]);
  check("and an ordinary account takes none", await saying("POST", "/v1/admin/users", taken, { name: "plain-one" }), [201, "ok"]);

  // An account from before passwords has nothing to prove, and may not be locked out of its own keys for it.
  const ulla = account("ulla-proof", false);
  check("an account with no password makes a key on the key it has", await ask("POST", "/v1/me/keys", keyFor(ulla)), [201, "ok"]);

  process.stdout.write("  guessing it\n");
  const vera = account("vera-proof");
  const thief = signIn(vera, null);
  const owner = signIn(vera, null);
  const guesses: string[] = [];
  for (let at = 0; at <= DEFAULT_THROTTLE.threshold; at += 1) {
    const [method, path] = at % 2 === 0 ? ["POST", "/v1/me/keys"] : ["DELETE", "/v1/me/sessions"];
    guesses.push((await ask(method, path, thief.token, `guess ${String(at)}`))[1]);
  }
  check("every guess counts on one counter, whichever route it is made at", guesses, Array.from({ length: DEFAULT_THROTTLE.threshold + 1 }, () => "invalid_password"));
  check("past it even the right one waits", await ask("POST", "/v1/me/keys", thief.token, PASSWORD), [429, "too_many_attempts"]);
  for (let at = 0; at < 70; at += 1) await ask("DELETE", "/v1/me/sessions/s_none", thief.token);
  check("and it is out of writes", await ask("DELETE", "/v1/me/sessions/s_none", thief.token), [429, "too_many_attempts"]);
  check("neither of which holds the owner out of ending it", await ask("DELETE", `/v1/me/sessions/${thief.id}`, owner.token, PASSWORD), [200, "ok"]);

  // A device id is on every sign-in's list, so naming one must not be enough to become it.
  process.stdout.write("  a sign-in naming somebody's device\n");
  {
    const victim = account("victim-proof");
    const [own, thief] = ["O".repeat(43), "T".repeat(43)];
    const first = adoptDevice(db, victim, null, { name: "first", platform: "macos", publicKey: own });
    signIn(victim, first);
    const login = async (publicKey?: string): Promise<string> => {
      const response = await app.request("/v1/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "victim-proof", password: PASSWORD, device: { name: "first", platform: "macos", id: first, ...(publicKey === undefined ? {} : { publicKey }) } }),
      });
      return ((await response.json()) as { deviceId: string }).deviceId;
    };
    check("one somebody is signed in on is left alone, and the sign-in gets a new device", (await login(thief)) === first, false);
    check("the owner's own app, its sign-in lost and its key kept, is itself again beside it", await login(own), first);
    db.prepare("UPDATE user_sessions SET revoked_at = ? WHERE device_id = ?").run(now, first);
    check("nor is one signed out of taken with another key, or with none", [(await login(thief)) === first, (await login()) === first], [false, false]);
    check("while the device itself comes back as itself", await login(own), first);
  }

  process.stdout.write("  cpctl\n");
  const wade = account("wade-proof");
  const listener = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
  if (!listener.listening) await once(listener, "listening");
  const { port } = listener.address() as AddressInfo;
  const child = spawn(process.execPath, [...process.execArgv, CPCTL, "key"], {
    env: { ...process.env, REEMOAT_CP_URL: `http://127.0.0.1:${String(port)}`, REEMOAT_CP_KEY: keyFor(wade) },
    stdio: ["pipe", "pipe", "ignore"],
  });
  child.stdin.end(`${PASSWORD}\n`);
  let out = "";
  child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString("utf8")));
  const [status] = (await once(child, "close")) as [number | null];
  listener.close();
  check("asks for it and sends it", [status, /^API key: rk_/.test(out), count("api_keys", wade)], [0, true, 2]);
}
