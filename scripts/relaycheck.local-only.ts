import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { SignedTokenVerifier } from "../src/auth.js";
import { DeviceGate } from "../src/devices.js";
import { createKeysetTaker } from "../src/keyset.js";
import { STREAM_ENCRYPTION_NOISE_IK } from "../src/relay/protocol.js";
import { RelayTunnel, type TunnelEventKind } from "../src/relay/tunnel.js";
import { SqliteKnownDeviceStore, type StoredIdentity } from "../src/store/sqlite.js";
import { signToken } from "../src/token.js";
import { ensureSigningKey, issueTunnelKey, newId } from "../packages/control-plane/src/keys.js";
import { createRelayListener } from "../packages/control-plane/src/relay/listener.js";
import { TunnelRegistry } from "../packages/control-plane/src/relay/registry.js";
import { applyControlPlaneSchema } from "../packages/control-plane/src/store.js";
import { ensureTrustRoot, rotateSigningKey } from "../packages/control-plane/src/trustroot.js";

export interface LocalOnlyContext {
  issuer: string;
  check: (name: string, got: unknown, want: unknown) => void;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function until(holds: () => boolean, timeoutMs = 6_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (holds()) return true;
    await sleep(10);
  }
  return holds();
}

export async function localOnly({ issuer, check }: LocalOnlyContext): Promise<void> {
  process.stdout.write("\na machine kept to its own computer\n");
  const db = new DatabaseSync(":memory:");
  applyControlPlaneSchema(db);
  const first = ensureSigningKey(db);
  ensureTrustRoot(db, issuer);
  const machineId = "m_kept";
  db.prepare("INSERT INTO machines (id, name, created_at, enrolled_at) VALUES (?, ?, ?, ?)").run(machineId, machineId, Date.now(), Date.now());
  // Whoever stands at the relay asks for a stream as soon as the machine is there, before anything else can happen.
  let asked = 0;
  let answered = 0;
  let touched = 0;
  let asking = false;
  const local = createServer((socket) => {
    touched += 1;
    socket.destroy();
  });
  await new Promise<void>((resolve) => local.listen(0, "127.0.0.1", () => resolve()));
  const registry = new TunnelRegistry((event, id) => {
    if (event !== "tunnel_up" || !asking) return;
    const stream = registry.get(id)?.open("u_k", { key: "u_k", max: 4, link: false }, STREAM_ENCRYPTION_NOISE_IK) ?? null;
    if (stream === null) return;
    asked += 1;
    stream.on("response", () => (answered += 1));
    stream.on("data", () => (answered += 1));
    stream.on("error", () => {});
  });
  const listener = createRelayListener({ db, issuer, host: "127.0.0.1", port: 0, registry, tunnelPingMs: 30 });
  await new Promise<void>((resolve) => listener.server.once("listening", () => resolve()));
  const relayUrl = `http://127.0.0.1:${String((listener.server.address() as AddressInfo).port)}`;

  const known = new DatabaseSync(":memory:");
  known.exec(readFileSync(new URL("../src/store/schema.sql", import.meta.url), "utf8"));
  const gate = new DeviceGate(new SqliteKnownDeviceStore(known), () => null);
  gate.setLocked(true, true);

  let tunnel: RelayTunnel | null = null;
  let unreadable = false;
  const enrolled: StoredIdentity = {
    machineId, issuer, keys: [{ kid: first.kid, jwk: first.jwk }], controlPlane: "https://cp.example", codeFp: "relaycheck",
    enrolledAt: Date.now(), tunnelKey: issueTunnelKey(db, machineId), relayUrl, root: null, keysetVersion: null,
  };
  const verifier = new SignedTokenVerifier({ identity: enrolled, onUnknownKey: () => tunnel?.checkInSoon() });
  let full = false;
  const taker = createKeysetTaker<StoredIdentity>({
    held: enrolled,
    store: { save: () => { if (full) throw new Error("database or disk is full"); } },
    verifier,
    onRefused: () => {},
    onSaveFailed: () => {},
  });
  const said: TunnelEventKind[] = [];
  const count = (kind: TunnelEventKind): number => said.filter((one) => one === kind).length;
  const GAP_MS = 250;
  const start = (over: { checkInMs?: number } = {}): RelayTunnel =>
    RelayTunnel.start({
      relayUrl,
      tunnelKey: enrolled.tunnelKey as string,
      local: { host: "127.0.0.1", port: (local.address() as AddressInfo).port },
      random: () => 0,
      keysetVersion: taker.keysetVersion,
      onKeyset: taker.onKeyset,
      keysetRetryMs: 200,
      localOnly: () => {
        if (unreadable) throw new Error("database is locked");
        return gate.localOnly;
      },
      checkInMs: over.checkInMs ?? 60_000,
      checkInGapMs: GAP_MS,
      onEvent: (kind) => said.push(kind),
    });
  tunnel = start();
  gate.onReachChanged(() => tunnel?.reconsider());

  check("it dials, takes the key set off the answer", [await until(() => count("checked_in") === 1), taker.held().keysetVersion], [true, 1]);
  check("and is gone again: nobody finds it at the relay", await until(() => !registry.isOnline(machineId)), true);
  await sleep(150);
  check("having served nothing, and not dialling again for it", [count("connected"), count("disconnected"), count("checked_in")], [0, 0, 1]);

  const seconds = Math.floor(Date.now() / 1000);
  const verdict = (key: { kid: string; privateKey: Parameters<typeof signToken>[2] }): string => {
    const answer = verifier.verify(
      signToken({ iss: issuer, sub: "u_k", aud: machineId, jti: newId("t"), iat: seconds, nbf: seconds, exp: seconds + 300, scp: ["session:read"] }, key.kid, key.privateKey),
    );
    return answer.ok ? "accepted" : answer.code;
  };
  const rotate = (): { kid: string; privateKey: Parameters<typeof signToken>[2] } => {
    const answer = rotateSigningKey(db, issuer);
    if (!answer.ok) throw new Error(`the rotation was refused: ${answer.reason}`);
    return answer.key;
  };

  await sleep(GAP_MS);
  // The relay reads its key set at most once a second.
  const ANNOUNCED_MS = 1_100;
  const second = rotate();
  await sleep(ANNOUNCED_MS);
  check("a token under a signing key it has not heard of is refused", verdict(second), "unknown_key");
  check("and sends it to ask, with no ping to have told it", [await until(() => taker.held().keysetVersion === 2), verdict(second)], [true, "accepted"]);
  const nonsense = { kid: "k_nobody", privateKey: generateKeyPairSync("ed25519").privateKey };
  for (let sent = 0; sent < 20; sent += 1) verdict(nonsense);
  await sleep(GAP_MS / 2);
  check("nonsense sends it nowhere while it has just asked", count("checked_in"), 2);
  await until(() => !registry.isOnline(machineId));
  await sleep(GAP_MS);
  for (let sent = 0; sent < 20; sent += 1) verdict(nonsense);
  await sleep(150);
  check("and once when it has not, however much of it there is", count("checked_in"), 3);

  await until(() => !registry.isOnline(machineId));
  await sleep(GAP_MS);
  full = true;
  const third = rotate();
  await sleep(ANNOUNCED_MS);
  verdict(third);
  await until(() => count("checked_in") === 4);
  check("a key set that could not be stored is not taken", verdict(third), "unknown_key");
  full = false;
  check("and is asked for again soon, not at the next visit in hours", [await until(() => taker.held().keysetVersion === 3), verdict(third)], [true, "accepted"]);

  await until(() => !registry.isOnline(machineId));
  gate.setLocked(true, false);
  check("opened, it dials at once and is served", [await until(() => count("connected") === 1), registry.isOnline(machineId)], [true, true]);
  await sleep(120);
  check("and stays, as any machine does", [count("connected"), registry.isOnline(machineId)], [1, true]);
  const before = count("checked_in");
  gate.setLocked(true, true);
  check("closed, what it served ends at once", [await until(() => !registry.isOnline(machineId), 1_000), count("closed"), count("disconnected")], [true, 1, 0]);
  await sleep(200);
  check("with no dial after it, the key set being minutes old", [count("connected"), count("checked_in")], [1, before]);

  gate.add({ publicKey: "p", kth: "k_phone", kind: "device", ref: null, subject: "u_k" }, null);
  check("letting a device in opens it, or the device would find no way to it", [gate.localOnly, gate.locked, await until(() => count("connected") === 2)], [false, true, true]);
  gate.setLocked(true, true);
  await until(() => !registry.isOnline(machineId));
  gate.setLocked(false);
  check("and so does taking the lock off", [gate.localOnly, await until(() => count("connected") === 3)], [false, true]);

  unreadable = true;
  tunnel.reconsider();
  await until(() => !registry.isOnline(machineId));
  await sleep(200);
  const unread = count("connected");
  unreadable = false;
  check("an answer that cannot be read serves nothing, and is asked again in seconds rather than hours", [unread, await until(() => count("connected") === 4)], [3, true]);
  await tunnel.stop();

  gate.setLocked(true, true);
  said.length = 0;
  asking = true;
  tunnel = start({ checkInMs: 100 });
  check("left alone it comes back for the key set by itself", await until(() => count("checked_in") >= 3), true);
  check("never once served", count("connected"), 0);
  await tunnel.stop();

  check("and a stream asked of it the moment it is at the relay is answered by nobody", [asked > 0, answered, touched], [true, 0, 0]);
  local.close();
  listener.close();
  known.close();
  db.close();
}
