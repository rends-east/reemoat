import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { check } from "./daemoncheck.env.js";
import { app as bareApp, boundToken, now, registry, tokenFor, tokenWith, verifier } from "./daemoncheck.fixtures.js";
import { LocalOnly } from "../src/localonly.js";
import { SHELL_ORIGINS, bindIsLoopback, hostIsLoopback, pageOriginAllowed } from "../src/origin.js";
import { createApp } from "../src/server.js";
import { SqliteLocalOnlyStore, SqliteMachineSettingsStore } from "../src/store/sqlite.js";
import { jwkThumbprint, x25519Jwk } from "../src/token.js";

process.stdout.write("\na machine kept to its own computer\n");

const freshKth = (): string => {
  const jwk = generateKeyPairSync("x25519").publicKey.export({ format: "jwk" });
  return jwkThumbprint(x25519Jwk(Buffer.from(jwk.x as string, "base64url")));
};

function realStore(): { store: SqliteLocalOnlyStore; db: DatabaseSync } {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../src/store/schema.sql", import.meta.url), "utf8"));
  return { store: new SqliteLocalOnlyStore(db), db };
}

type Answer = { status: number; body: any };

async function call(app: typeof bareApp, method: string, path: string, token: string | null, body?: unknown, headers: Record<string, string> = {}): Promise<Answer> {
  const response = await app.fetch(
    new Request(`http://d${path}`, {
      method,
      headers: { ...headers, ...(token === null ? {} : { authorization: `Bearer ${token}` }), ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  const text = await response.text();
  return { status: response.status, body: text.startsWith("{") ? JSON.parse(text) : null };
}

const kth = freshKth();
const admin = tokenFor("u_ab");
const reader = tokenWith("u_ab", ["session:read", "session:write"]);
const refusal = (answer: Answer): unknown[] => [answer.status, answer.body?.error?.code ?? null];

{
  const { store, db } = realStore();
  const local = LocalOnly.over(store);
  check("a machine nobody has kept is open", local.on, false);
  db.prepare("INSERT INTO machine_settings (key, value) VALUES ('deviceLock', 'yes'), ('localOnly', 'yes')").run();
  check("and a value this build cannot read does not cut it off", local.on, false);
  store.setLocalOnly(true);
  store.setLocked(false);
  check("the switch counts only with the lock beside it, as a database already holds them", local.on, false);
  store.setLocked(true);
  check("one already kept local stays so", LocalOnly.over(new SqliteLocalOnlyStore(db)).on, true);

  let moves = 0;
  local.onChange(() => (moves += 1));
  local.set(false);
  check("opening it leaves the lock standing for a build that still reads it", [local.on, store.locked()], [false, true]);
  store.setLocked(false);
  local.set(true);
  check("keeping it writes both, and each write is told", [local.on, store.locked(), store.localOnly(), moves], [true, true, true, 2]);
}

{
  const { store, db } = realStore();
  const local = LocalOnly.over(store);
  let moves = 0;
  local.onChange(() => (moves += 1));
  const { app } = createApp({
    registry,
    verifier,
    instanceId: "i_local",
    startedAt: now,
    localOnly: local,
    listensOn: "loopback",
    machineKey: () => kth,
    // The switch's own table, so PATCH /settings gets as far as its key census.
    machineSettings: new SqliteMachineSettingsStore(db),
  });
  const here = { host: "127.0.0.1:7887" };
  const kept = async (): Promise<unknown> => (await call(app, "GET", "/health", null, undefined, here)).body.localOnly;

  const health = (await call(app, "GET", "/health", null, undefined, here)).body;
  check("the unauthenticated route names the machine's key, and no channel protocol", [health.machineKey, "protocol" in health, "localOnly" in health], [kth, false, false]);
  check("opening or closing it is machine:admin's", refusal(await call(app, "PUT", "/local-only", reader, { on: true }, here)), [403, "insufficient_scope"]);
  check("and needs a capability at all", (await call(app, "PUT", "/local-only", null, { on: true }, here)).status, 401);
  check("a word that is not a switch is refused", refusal(await call(app, "PUT", "/local-only", admin, { on: "yes" }, here)), [400, "bad_request"]);
  check("and none of those wrote anything", [local.on, moves], [false, 0]);
  const closed = await call(app, "PUT", "/local-only", admin, { on: true }, here);
  check("closed, both answers say so", [closed.status, closed.body, await kept(), moves], [200, { localOnly: true }, true, 1]);
  const named = await call(app, "PATCH", "/settings", reader, { localOnly: "0", deviceLock: "0" }, here);
  check("PATCH /settings, which session:write reaches, cannot name the switch though it is a row in that table", [refusal(named), local.on], [[400, "unknown_setting"], true]);
  const elsewhere = { ...here, origin: "https://evil.example" };
  check("a signed admin token carried by a page from elsewhere opens nothing", [refusal(await call(app, "PUT", "/local-only", admin, { on: false }, elsewhere)), local.on], [[403, "foreign_origin"], true]);
  const opened = await call(app, "PUT", "/local-only", admin, { on: false }, here);
  check("the same token from this computer does", [opened.status, opened.body, await kept()], [200, { localOnly: false }, undefined]);

  const without = await call(bareApp, "PUT", "/local-only", admin, { on: true });
  check("a daemon with nowhere to keep it says so", refusal(without), [503, "local_only_unavailable"]);
  const beyondStore = realStore().store;
  const beyond = createApp({ registry, verifier, instanceId: "i_local_beyond", startedAt: now, localOnly: LocalOnly.over(beyondStore), listensOn: "beyond" }).app;
  const taken = await call(beyond, "PUT", "/local-only", admin, { on: true });
  check("a daemon that listens beyond this computer is not kept to it", [refusal(taken), beyondStore.localOnly()], [[409, "local_only_needs_loopback"], false]);
  check("and is still opened on request", (await call(beyond, "PUT", "/local-only", admin, { on: false })).status, 200);
  check(
    "no list of devices is served any more",
    [(await call(app, "GET", "/devices", admin, undefined, here)).status, (await call(app, "PUT", "/devices/lock", admin, { on: false }, here)).status],
    [404, 404],
  );
}

// A capability minted for one key, on a channel that proved another or none; loopback and the team link prove none.
{
  const other = freshKth();
  const code = (token: string, peer: string | null): unknown => {
    const verdict = verifier.verify(token, Date.now(), { peerKeyThumbprint: peer });
    return verdict.ok ? "ok" : verdict.code;
  };
  check(
    "a bound capability holds on its own key, and an unbound or foreign one opens no channel",
    [code(boundToken("u_ab", kth), kth), code(boundToken("u_ab", kth), other), code(tokenFor("u_ab"), kth), code(boundToken("u_ab", kth), null)],
    ["ok", "wrong_device", "unbound_capability", "ok"],
  );
}

// Loopback has no channel and so no key to hold a caller to: what it is held to is being this computer's own (Q1.655).
{
  process.stdout.write("\nwho may speak to the listener at all\n");
  check(
    "the app's own document may, wherever the shell serves it from, and so may a program, which sends no Origin",
    [...SHELL_ORIGINS, undefined].map(pageOriginAllowed),
    [true, true, true, true],
  );
  check(
    "so may a page served from this computer, which is the shell in development",
    ["http://localhost:5173", "http://127.0.0.1:5173", "http://[::1]:5173"].map(pageOriginAllowed),
    [true, true, true],
  );
  const foreign = ["https://evil.example", "null", "", "tauri://evil", "http://localhost.evil.example", "http://tauri.localhost.evil.example", "http://127.0.0.1:5173/"];
  check("no page from elsewhere may: not a sandboxed one, not one whose name only begins like ours", foreign.filter(pageOriginAllowed), []);
  check(
    "a request is this computer's by the name it was addressed to",
    [["127.0.0.1:7887", "localhost:7887", "[::1]:7887", "127.0.0.1"].map(hostIsLoopback), ["evil.example:7887", "127.0.0.1.evil.example", "", undefined].map(hostIsLoopback)],
    [[true, true, true, true], [false, false, false, false]],
  );
  check(
    "and a daemon is bound to this computer or beyond it",
    [["127.0.0.1", "localhost", "::1", "127.0.0.53"].map(bindIsLoopback), ["0.0.0.0", "192.168.1.5", "::", "example.com"].map(bindIsLoopback)],
    [[true, true, true, true], [false, false, false, false]],
  );

  const guarded = createApp({ registry, verifier, instanceId: "i_local_guarded", startedAt: now, localOnly: LocalOnly.over(realStore().store), listensOn: "loopback" }).app;
  const ask = async (headers: Record<string, string>, method = "GET", path = "/health"): Promise<unknown[]> => {
    const response = await guarded.fetch(new Request(`http://d${path}`, { method, headers }));
    const text = await response.text();
    const error = text.length > 0 ? ((JSON.parse(text) as { error?: { code?: string } }).error?.code ?? null) : null;
    return [response.status, error, response.headers.get("access-control-allow-origin")];
  };
  const here = { host: "127.0.0.1:7887" };
  const elsewhere = { ...here, origin: "https://evil.example" };

  check("this computer's own app is answered, and may read the answer", await ask({ ...here, origin: "tauri://localhost" }), [200, null, "*"]);
  check("so is a program on it", (await ask(here)).slice(0, 2), [200, null]);
  check("a page from elsewhere is refused before anything else, with nothing it could read", await ask(elsewhere), [403, "foreign_origin", null]);
  check("its preflight too, so the request it guards is never sent", await ask({ ...elsewhere, "access-control-request-method": "PUT" }, "OPTIONS", "/local-only"), [403, "foreign_origin", null]);
  check("and a sandboxed page with it", await ask({ ...here, origin: "null" }), [403, "foreign_origin", null]);
  check("a name rebound to this address is not this computer, and its GET carries no Origin to refuse", await ask({ host: "evil.example:7887" }), [403, "foreign_host", null]);
  check("nor is a request that names no host", await ask({}), [403, "foreign_host", null]);
  check("an upgrade is a request like any other", await ask({ ...elsewhere, upgrade: "websocket", connection: "upgrade" }, "GET", "/sessions/s_none/ws"), [403, "foreign_origin", null]);
}
