import { spawn } from "node:child_process";
import { once } from "node:events";
import { PassThrough, Duplex } from "node:stream";
import { fileURLToPath } from "node:url";
import { createServer as createH2Server, connect as h2connect } from "node:http2";
import type { AddressInfo } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { serve } from "@hono/node-server";
import { WebSocket } from "ws";
import { generateStaticKey, localStaticKey } from "@reemoat/protocol";
import { SignedTokenVerifier } from "../src/auth.js";
import { CLOSE_TUNNEL_SUPERSEDED, RELAY_PROTOCOL_VERSION } from "../src/relay/protocol.js";
import { RelayTunnel } from "../src/relay/tunnel.js";
import { createControlPlaneApp } from "../packages/control-plane/src/app.js";
import { adoptDevice } from "../packages/control-plane/src/devices.js";
import { activePublicKeys, newApiKey, newId } from "../packages/control-plane/src/keys.js";
import { RELAY_CHANNEL_PATH, createRelayListener } from "../packages/control-plane/src/relay/listener.js";
import { RelayTunnel as EndpointTunnel, TunnelRegistry } from "../packages/control-plane/src/relay/registry.js";
import { mintSession } from "../packages/control-plane/src/sessions.js";

type ControlPlaneFetch = ReturnType<typeof createControlPlaneApp>["fetch"];

export interface VisibilityContext {
  db: DatabaseSync;
  issuer: string;
  check: (name: string, got: unknown, want: unknown) => void;
}

interface Listed {
  machines: { id: string; name: string; visibility?: { mode: string; devices: string[]; agents: boolean } }[];
  hidden: { id: string; name: string; lastSeenAt: number | null }[];
}

const keyText = (pair: { publicKey: Uint8Array }): string => Buffer.from(pair.publicKey).toString("base64url");
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const CPCTL = fileURLToPath(new URL("../packages/control-plane/scripts/cpctl.ts", import.meta.url));

/** The command as its owner runs it, against this app on a port of its own. */
async function cpctlShow(fetch: ControlPlaneFetch, key: string, machine: string): Promise<{ status: number | null; out: string }> {
  const listener = serve({ fetch, port: 0, hostname: "127.0.0.1" });
  if (!listener.listening) await once(listener, "listening");
  const { port } = listener.address() as AddressInfo;
  const child = spawn(process.execPath, [...process.execArgv, CPCTL, "show", machine], {
    env: { ...process.env, REEMOAT_CP_URL: `http://127.0.0.1:${String(port)}`, REEMOAT_CP_KEY: key },
    stdio: ["ignore", "pipe", "inherit"],
  });
  let out = "";
  child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString("utf8")));
  const [status] = (await once(child, "close")) as [number | null];
  listener.close();
  return { status, out: out.trim() };
}

/** Which of an owner's devices a machine is shown to (Q1.665), and that what was open ends when its rows go. */
export async function visibility(ctx: VisibilityContext): Promise<void> {
  const { db, issuer, check } = ctx;
  process.stdout.write("\nwhich of its owner's devices a machine is shown to\n");

  const app = createControlPlaneApp({ db, issuer, tokenTtlSeconds: 300, relayUrl: "https://relay.example" });
  type Who = { id: string; headers: Record<string, string>; device: string | null };
  const person = (name: string): string => {
    const id = newId("u");
    db.prepare("INSERT INTO users (id, name, is_admin, created_at) VALUES (?, ?, 0, ?)").run(id, `${name}-${id}`, Date.now());
    return id;
  };
  const signedIn = (user: string, deviceName: string | null): Who => {
    const key = keyText(generateStaticKey());
    const device = deviceName === null ? null : adoptDevice(db, user, null, { name: deviceName, platform: "macos", publicKey: key });
    const minted = mintSession(db, user, { ip: null, userAgent: null }, device);
    return { id: user, device, headers: { authorization: `Bearer ${minted.token}`, "content-type": "application/json" } };
  };
  const send = (who: Who, method: string, path: string, body?: unknown): Promise<Response> =>
    Promise.resolve(app.request(path, { method, headers: who.headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
  const said = async (response: Response): Promise<[number, string]> => [
    response.status,
    ((await response.json()) as { error?: { code?: string } }).error?.code ?? "ok",
  ];
  const listing = async (who: Who): Promise<Listed> => (await (await send(who, "GET", "/v1/machines")).json()) as Listed;
  const seen = async (who: Who): Promise<[string[], string[]]> => {
    const answer = await listing(who);
    return [answer.machines.map((one) => one.name).sort(), answer.hidden.map((one) => one.name)];
  };
  const shown = async (who: Who, id: string): Promise<unknown> => (await listing(who)).machines.find((one) => one.id === id)?.visibility;
  const rowsOf = (id: string): number[] =>
    ["machine_visibility", "machine_visible_devices"].map((table) =>
      Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE machine_id = ?`).get(id)?.["n"] ?? -1),
    );

  const owner = person("viewer");
  const laptop = signedIn(owner, "laptop");
  const phone = signedIn(owner, "phone");
  const nameless = signedIn(owner, null);
  const key = newApiKey();
  const keyId = newId("ak");
  db.prepare("INSERT INTO api_keys (id, user_id, prefix, key_hash, created_at) VALUES (?, ?, ?, ?, ?)").run(keyId, owner, key.prefix, key.hash, Date.now());
  const script: Who = { id: owner, device: null, headers: { authorization: `Bearer ${key.key}`, "content-type": "application/json" } };
  const other = signedIn(person("bystander"), "their phone");

  const create = async (who: Who, body: unknown): Promise<{ id: string; code: string; machine: Listed["machines"][number] }> => {
    const answer = (await (await send(who, "POST", "/v1/machines", body)).json()) as {
      machine: Listed["machines"][number];
      enrollment: { code: string };
    };
    return { id: answer.machine.id, code: answer.enrollment.code, machine: answer.machine };
  };
  const server = await create(laptop, { name: "server" });
  check("a machine nobody said anything about is shown to every device", server.machine.visibility, { mode: "all", devices: [], agents: true });
  check(
    "a script's key and a sign-in with no device included",
    [await seen(phone), await seen(script), await seen(nameless)],
    Array(3).fill([["server"], []]),
  );

  const home = await create(laptop, { name: "home", private: true });
  check("made private, it is shown to the device that made it, and its agents to no other machine", home.machine.visibility, {
    mode: "listed",
    devices: [laptop.device],
    agents: false,
  });
  check("which goes on listing it", await seen(laptop), [["home", "server"], []]);
  check(
    "and every other device of the account is only told there is one",
    [await seen(phone), await seen(script), await seen(nameless)],
    Array(3).fill([["server"], ["home"]]),
  );
  check("by the name its owner gave it", (await listing(phone)).hidden.map((one) => one.name), ["home"]);
  check("private asked by nobody in particular would hide it from everybody", await said(await send(nameless, "POST", "/v1/machines", { name: "lost", private: true })), [
    409,
    "device_required",
  ]);
  check("and it is a yes or a no", await said(await send(laptop, "POST", "/v1/machines", { name: "lost", private: "yes" })), [400, "bad_request"]);
  check("neither of which made a machine", (await listing(laptop)).machines.length, 2);

  const machineStatic = generateStaticKey();
  const enroll = async (code: string, publicKey: string): Promise<Record<string, unknown>> =>
    (await (await app.request("/v1/enroll", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, machineKey: publicKey }) })).json()) as Record<string, unknown>;
  check("a hidden machine is told to lock itself as it joins", (await enroll(home.code, keyText(machineStatic)))["deviceLock"], true);
  check("and one shown to all is not", (await enroll(server.code, keyText(generateStaticKey())))["deviceLock"], false);

  check("the phone is minted nothing for it", await said(await send(phone, "POST", "/v1/tokens", { machine: home.id })), [403, "machine_hidden"]);
  check("the laptop is", (await send(laptop, "POST", "/v1/tokens", { machine: home.id })).status, 200);
  check(
    "nor may the phone rename it, mint it a code, share it, or show it to itself by naming itself",
    [
      await said(await send(phone, "PATCH", `/v1/machines/${home.id}`, { name: "x" })),
      await said(await send(phone, "POST", `/v1/machines/${home.id}/enrollments`)),
      await said(await send(phone, "GET", `/v1/machines/${home.id}/grants`)),
      await said(await send(phone, "PUT", `/v1/machines/${home.id}/permissions`, { agentMessaging: true })),
      await said(await send(phone, "PUT", `/v1/machines/${home.id}/visibility`, { mode: "all" })),
      await said(await send(phone, "POST", `/v1/machines/${home.id}/links`)),
    ],
    Array(6).fill([403, "machine_hidden"]),
  );
  check("somebody else's hidden machine is the unknown one", await said(await send(other, "PUT", `/v1/machines/${home.id}/visibility`, { mode: "all" })), [
    404,
    "machine_not_found",
  ]);

  db.prepare("INSERT INTO grants (user_id, machine_id, scopes, created_at) VALUES (?, ?, ?, ?)").run(other.id, home.id, "session:read session:write machine:admin", Date.now());
  check(
    "a person it is shared with is not one of its owner's devices: they list it and reach it, and are told of no list",
    [(await listing(other)).machines.map((one) => one.id), (await seen(other))[1], await shown(other, home.id), (await send(other, "POST", "/v1/tokens", { machine: home.id })).status],
    [[home.id], [], undefined, 200],
  );

  const put = (body: unknown, who = laptop): Promise<Response> => send(who, "PUT", `/v1/machines/${home.id}/visibility`, body);
  check(
    "a body naming nothing, or naming it wrongly, changes nothing",
    await Promise.all(
      [{}, { mode: "some" }, { devices: "all" }, { devices: [7] }, { devices: Array(65).fill("dv_x") }, { agents: "yes" }, { mode: null }].map(async (body) =>
        said(await put(body)),
      ),
    ),
    Array(7).fill([400, "bad_request"]),
  );
  const kept = async (body: unknown): Promise<unknown> => ((await (await put(body)).json()) as { visibility: unknown }).visibility;
  const sorted = (...refs: (string | null)[]): string[] => refs.filter((ref) => ref !== null).sort();
  check("a list keeps this account's own devices and keys, and always the one asking", await kept({ devices: [phone.device, keyId, other.device, "dv_nobody"] }), {
    mode: "listed",
    devices: sorted(laptop.device, phone.device, keyId),
    agents: false,
  });
  check("so the phone and the script see it, and the nameless sign-in does not", [await seen(phone), await seen(script), await seen(nameless)], [
    [["home", "server"], []],
    [["home", "server"], []],
    [["server"], ["home"]],
  ]);
  check("its agents are a separate answer", await kept({ agents: true }), { mode: "listed", devices: sorted(laptop.device, phone.device, keyId), agents: true });
  check("shown to all, nobody is counted, and the answer about its agents stands", await kept({ mode: "all" }), { mode: "all", devices: [], agents: true });
  check("hidden again, only the one asking is left on the list", await kept({ mode: "listed" }), { mode: "listed", devices: [laptop.device], agents: true });
  check("an answer taken back follows the mode again", [await kept({ agents: null }), await kept({ mode: "all" })], [
    { mode: "listed", devices: [laptop.device], agents: false },
    { mode: "all", devices: [], agents: true },
  ]);
  check("a sign-in with no device may not hide it, from itself first of all", await said(await put({ mode: "listed" }, nameless)), [409, "device_required"]);

  await put({ mode: "listed" });
  check("a device may ask to be shown it: the lock is the door, and this is only the list", (await send(phone, "POST", `/v1/machines/${home.id}/visibility/me`)).status, 200);
  check("and it is", await seen(phone), [["home", "server"], []]);
  check("but not one with no name to add", await said(await send(nameless, "POST", `/v1/machines/${home.id}/visibility/me`)), [409, "device_required"]);
  await kept({ devices: [] });
  check("taken off the list, it is hidden again", await seen(phone), [["server"], ["home"]]);

  // Every device it was kept to is gone: a key minted by the next sign-in is the way back, and it does not start on the list.
  await cpctlShow(app.fetch, key.key, home.id).then((run) => check("cpctl shows it to every device again, by a key that was not on its list", [run.status, run.out.split("\n")[0]], [0, "shown to every device of yours."]));
  check("so a phone signed in since lists it", await seen(phone), [["home", "server"], []]);
  await kept({ mode: "listed", devices: [] });

  // Agents on other machines: a link into the hidden one, never the ones out of it.
  const links = async (id: string): Promise<string[]> => {
    const answer = (await (await send(laptop, "POST", `/v1/machines/${id}/links`)).json()) as { links?: { target: { id: string } }[] };
    return (answer.links ?? []).map((link) => link.target.id);
  };
  const live = (target: string): number =>
    Number(db.prepare("SELECT COUNT(*) AS n FROM machine_links WHERE target_machine_id = ? AND revoked_at IS NULL").get(target)?.["n"] ?? -1);
  check("the server's agents are given no way to a hidden machine", await links(server.id), []);
  check("and the hidden machine's have one to the server", await links(home.id), [server.id]);
  await put({ agents: true });
  check("allowed, they are", [await links(server.id), live(home.id)], [[home.id], 1]);
  await put({ agents: false });
  check("taken back, the link ends with the switch and the other way stands", [live(home.id), live(server.id)], [0, 1]);

  // What lets a computer be told which key to let in.
  const devices = async (who: Who): Promise<Record<string, unknown>[]> =>
    ((await (await send(who, "GET", "/v1/me/devices")).json()) as { devices: Record<string, unknown>[] }).devices;
  const publicOf = (id: string | null): unknown => db.prepare("SELECT public_key FROM devices WHERE id = ?").get(id)?.["public_key"];
  check("the account's own devices are listed with their public keys", (await devices(laptop)).map((row) => row["publicKey"]).sort(), [
    publicOf(laptop.device),
    publicOf(phone.device),
  ].sort());
  check("and its scripts' with none until one is bound", ((await (await send(laptop, "GET", "/v1/me/keys")).json()) as { keys: Record<string, unknown>[] }).keys.map((row) => row["publicKey"]), [null]);
  await send(laptop, "DELETE", `/v1/me/devices/${phone.device}`);
  check("a retired one's is not offered", (await devices(laptop)).find((row) => row["id"] === phone.device)?.["publicKey"], null);

  check("the server itself is told nothing of who sees it by a script it hides from", (await listing(script)).hidden.map((one) => Object.keys(one).sort()), [
    ["id", "lastSeenAt", "name"],
  ]);
  check("and any device may still give it up", [(await send(script, "POST", `/v1/machines/${home.id}/revoke`)).status, rowsOf(home.id)], [200, [0, 0]]);

  process.stdout.write("\nwhat is open when a machine is retired\n");
  {
    const device = signedIn(person("retirer"), "desk");
    const made = await create(device, { name: "stolen" });
    const pair = generateStaticKey();
    await enroll(made.code, keyText(pair));
    const registry = new TunnelRegistry();
    const events: string[] = [];
    const listener = createRelayListener({
      db,
      issuer,
      host: "127.0.0.1",
      port: 0,
      registry,
      channelRecheckMs: 50,
      tunnelPingMs: 50,
      onEvent: (event) => events.push(event),
    });
    await new Promise<void>((resolve) => (listener.server.listening ? resolve() : listener.server.once("listening", resolve)));
    const port = (listener.server.address() as AddressInfo).port;
    const minted = (await (await send(device, "POST", "/v1/tokens", { machine: made.id })).json()) as { token: string };

    // A tunnel parked in the registry, so the channel's own check is what ends it and not the tunnel going.
    const toDaemon = new PassThrough();
    const fromDaemon = new PassThrough();
    const h2server = createH2Server();
    h2server.on("stream", (stream) => {
      stream.on("error", () => {});
      stream.respond({ ":status": 200 });
    });
    h2server.emit("connection", Duplex.from({ readable: toDaemon, writable: fromDaemon }));
    const parked = h2connect("http://tunnel", { createConnection: () => Duplex.from({ readable: fromDaemon, writable: toDaemon }) });
    parked.on("error", () => {});
    registry.register(new EndpointTunnel(made.id, Date.now(), RELAY_PROTOCOL_VERSION, parked, () => parked.destroy()), CLOSE_TUNNEL_SUPERSEDED);

    const socket = new WebSocket(`ws://127.0.0.1:${port}${RELAY_CHANNEL_PATH}?token=${encodeURIComponent(minted.token)}`);
    socket.on("error", () => {});
    let closed = false;
    socket.on("close", () => (closed = true));
    await new Promise<void>((resolve) => socket.once("open", () => resolve()));
    await sleep(200);
    check("an open channel outlives the checks while nothing changed", closed, false);
    await send(device, "POST", `/v1/machines/${made.id}/revoke`);
    await sleep(300);
    check("a retired machine's is ended, not left to its token", [closed, events.includes("channel_ended")], [true, true]);
    parked.destroy();
    h2server.close();

    const again = await create(device, { name: "stolen" });
    const answer = await enroll(again.code, keyText(pair));
    const tunnel = RelayTunnel.start({
      relayUrl: `http://127.0.0.1:${port}`,
      tunnelKey: String(answer["tunnelKey"]),
      local: { host: "127.0.0.1", port: 9 },
      staticKey: localStaticKey(pair.secretKey),
      verifier: new SignedTokenVerifier({
        identity: { machineId: again.id, issuer, keys: activePublicKeys(db).map((one) => ({ kid: one.kid, jwk: one.jwk })) },
      }),
    });
    const until = async (want: boolean): Promise<boolean> => {
      for (let n = 0; n < 60 && registry.isOnline(again.id) !== want; n += 1) await sleep(50);
      return registry.isOnline(again.id);
    };
    check("a daemon is dialled in", await until(true), true);
    await send(device, "POST", `/v1/machines/${again.id}/revoke`);
    check("and put off when its machine is retired", [await until(false), events.includes("tunnel_retired")], [false, true]);
    await tunnel.stop();
    listener.close();
  }

}
