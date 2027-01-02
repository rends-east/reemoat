import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Duplex, PassThrough } from "node:stream";
import {
  ChannelExchange,
  generateStaticKey,
  keyThumbprint,
  localStaticKey,
  makeVouch,
  MAX_VOUCHES,
  VOUCH_SKEW_MS,
  VOUCH_TTL_MS,
  type HelloFrame,
  type Vouch,
  type VouchWord,
} from "@reemoat/protocol";
import { check, report } from "./daemoncheck.env.js";
import { boundToken, signedClaims, tokenWith, verifier } from "./daemoncheck.fixtures.js";
import type { Principal } from "../src/auth.js";
import { DeviceGate } from "../src/devices.js";
import { DEVICE_NOT_APPROVED, serveSecureSession } from "../src/e2ee.js";
import { linksFromBody } from "../src/peers/links.js";
import { openStores, SqliteKnownDeviceStore, SqlitePeerLinkStore } from "../src/store/sqlite.js";
import { jwkThumbprint, x25519Jwk } from "../src/token.js";

// Q1.668: one press in an app a machine already knows lets a new device in to every machine, and nothing else does.
process.stdout.write("\na new device, approved in an app rather than at each machine\n");

const b64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64url");
const kthOf = (key: Uint8Array): string => jwkThumbprint(x25519Jwk(key));
const peerOf = (key: { publicKey: Uint8Array }) => ({ kth: kthOf(key.publicKey), publicKey: key.publicKey });
const schema = readFileSync(new URL("../src/store/schema.sql", import.meta.url), "utf8");

const machine = generateStaticKey();
const here = localStaticKey(machine.secretKey);
const laptop = generateStaticKey();
const phone = generateStaticKey();
const now = Date.now();

function principal(extra: Partial<Principal> = {}): Principal {
  return {
    subject: "u_ab",
    scopes: ["session:read", "session:write", "machine:admin"],
    machineId: "m_self",
    expiresAt: null,
    tokenId: null,
    deviceId: "dv_new",
    keyThumbprint: null,
    via: "signed",
    link: null,
    ...extra,
  };
}

function freshGate(): { gate: DeviceGate; store: SqliteKnownDeviceStore; db: DatabaseSync } {
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  const store = new SqliteKnownDeviceStore(db);
  return { gate: new DeviceGate(store, () => b64(machine.publicKey)), store, db };
}

/** A machine under the lock that already knows the laptop. */
function known(): ReturnType<typeof freshGate> {
  const made = freshGate();
  made.gate.admit(peerOf(laptop), principal({ deviceId: "dv_laptop" }), { name: "Laptop", platform: "macos" }, now);
  made.gate.setLocked(true);
  return made;
}

const vouch = (at = now, from = laptop, to = machine.publicKey, asker = phone.publicKey, kind: "device" | "machine" = "device", word: VouchWord = "compared"): Promise<Vouch> =>
  makeVouch(localStaticKey(from.secretKey), to, asker, kind, at, word);

/** The two steps a channel takes, as src/e2ee.ts takes them. */
async function arrives(gate: DeviceGate, who: { publicKey: Uint8Array }, offered: unknown, as = principal(), at = now): Promise<boolean> {
  await gate.takeVouches(peerOf(who), as, { name: "Pixel", platform: "android" }, offered, here, at);
  return gate.admit(peerOf(who), as, { name: "Pixel", platform: "android" }, at);
}

{
  const { gate, store } = known();
  check("a new device with nobody's word waits", [await arrives(gate, phone, undefined), store.get(kthOf(phone.publicKey))?.state], [false, "pending"]);
  check("with a known device's word it is in, and no longer waiting", [await arrives(gate, phone, [await vouch()]), store.get(kthOf(phone.publicKey))?.state, gate.pendingCount(now)], [true, "known", 0]);
  check("and from then on it needs no word at all", await arrives(gate, phone, undefined), true);
}

{
  const stranger = generateStaticKey();
  const otherMachine = generateStaticKey();
  const good = await vouch();
  const cases: [string, unknown, Principal?][] = [
    ["made by a device this machine does not know", [await vouch(now, stranger)]],
    ["made for another machine", [await vouch(now, laptop, otherMachine.publicKey)]],
    ["made for another key", [await vouch(now, laptop, machine.publicKey, stranger.publicKey)]],
    ["made for a machine's agents, brought by a device", [await vouch(now, laptop, machine.publicKey, phone.publicKey, "machine")]],
    ["with its time moved", [{ ...good, at: good.at + 1 }]],
    ["with its author swapped for one that is known", [{ ...(await vouch(now, stranger)), by: b64(laptop.publicKey) }]],
    ["older than an approval lives", [await vouch(now - VOUCH_TTL_MS - 1)]],
    ["dated further ahead than a clock may run", [await vouch(now + VOUCH_SKEW_MS + 60_000)]],
    ["about another account's device", [good], principal({ subject: "u_other" })],
    ["that is not one", [{ by: "short", at: now, mac: good.mac }, null, 7, { by: good.by, at: "now", mac: good.mac }]],
    ["that is not even a list", { 0: good }],
  ];
  const got: [string, boolean][] = [];
  for (const [name, offered, as] of cases) got.push([name, await arrives(known().gate, phone, offered, as)]);
  check("an approval lets nobody in", got, cases.map(([name]) => [name, false]));
  report("(the one they were all made from does)", await arrives(known().gate, phone, [good]), "control");
  check("a good one behind bad ones is still found", await arrives(known().gate, phone, [await vouch(now, stranger), { by: 1 }, good]), true);
  const crowd = [...(await Promise.all(Array.from({ length: MAX_VOUCHES }, () => vouch(now, generateStaticKey())))), good];
  check("but no more than are offered at once are read", await arrives(known().gate, phone, crowd), false);
}

{
  const { gate, store } = known();
  const link = principal({ deviceId: null, link: { id: "lk_1", sourceMachineId: "m_server", sourceLabel: "server" }, scopes: ["session:message"] });
  const server = generateStaticKey();
  check("another machine's agents are let in on the same word", [await arrives(gate, server, [await vouch(now, laptop, machine.publicKey, server.publicKey, "machine")], link), store.get(kthOf(server.publicKey))?.kind], [true, "machine"]);
  check("but not that machine's key as a device", await arrives(gate, server, undefined, principal({ deviceId: "dv_x" })), false);
  check("which costs it nothing as a machine", [store.get(kthOf(server.publicKey))?.kind, await arrives(gate, server, undefined, link)], ["machine", true]);
  check("and its word lets no device in", await arrives(gate, phone, [await vouch(now, server)]), false);
}

{
  const { gate, store } = known();
  await arrives(gate, phone, [await vouch()]);
  gate.remove(kthOf(phone.publicKey), now);
  check("put out here, an approval does not bring it back, the old one or a new one", [await arrives(gate, phone, [await vouch()]), await arrives(gate, phone, [await vouch(now + 1000)], principal(), now + 1000)], [false, false]);
  const later = now + 7 * 60_000;
  check("it waits like anybody else", [await arrives(gate, phone, [await vouch(later)], principal(), later), store.get(kthOf(phone.publicKey))?.state], [false, "pending"]);
  gate.approve(kthOf(phone.publicKey));
  gate.remove(kthOf(phone.publicKey), later);
  gate.add({ publicKey: b64(phone.publicKey), kth: kthOf(phone.publicKey), kind: "device", ref: null, subject: "u_ab" }, null);
  store.remove(kthOf(phone.publicKey));
  check("until it is let in here, which ends that", await arrives(gate, phone, [await vouch(later)], principal(), later), true);

  const early = known();
  early.gate.remove(kthOf(phone.publicKey), now);
  check("a key put out before it ever came stays out too", await arrives(early.gate, phone, [await vouch()]), false);
  const denied = known();
  await arrives(denied.gate, phone, undefined);
  denied.gate.remove(kthOf(phone.publicKey), now);
  check("one only refused while it waited may still be approved", await arrives(denied.gate, phone, [await vouch()]), true);
  early.gate.remove("not-a-thumbprint", now);
  check("and nothing but a key's own name is kept as put out", early.db.prepare("SELECT COUNT(*) AS n FROM put_out_devices").get()?.["n"], 1);

  const gone = known();
  gone.gate.remove(kthOf(laptop.publicKey), now);
  check("the word of a device put out is worth nothing", await arrives(gone.gate, phone, [await vouch()]), false);
}

{
  const fresh = freshGate();
  check("a machine nobody has chosen for locks itself", [fresh.gate.lockByDefault(false), fresh.gate.locked, fresh.gate.localOnly], [true, true, false]);
  const link = principal({ link: { id: "lk_1", sourceMachineId: "m_server", sourceLabel: "server" } });
  const guest = principal({ subject: "u_guest", scopes: ["session:read", "session:write"] });
  const script = principal({ deviceId: "ak_script" });
  check(
    "the first in is a device that may run it: not a machine, not a guest, and not a script, which has nobody at it to let the app in",
    [await arrives(fresh.gate, generateStaticKey(), undefined, link), await arrives(fresh.gate, generateStaticKey(), undefined, guest), await arrives(fresh.gate, generateStaticKey(), undefined, script), await arrives(fresh.gate, laptop, undefined)],
    [false, false, false, true],
  );
  check("and only the first", await arrives(fresh.gate, phone, undefined), false);
  check("asked again it changes nothing", [fresh.gate.lockByDefault(false), await arrives(fresh.gate, phone, undefined)], [false, false]);

  const had = freshGate();
  had.gate.admit(peerOf(laptop), principal(), null, now);
  had.gate.lockByDefault(true);
  check("one that already knew devices keeps them and takes nobody at their word", [await arrives(had.gate, laptop, undefined), await arrives(had.gate, phone, undefined)], [true, false]);

  const used = freshGate();
  check("one used before it kept a list knows nobody to let in, so it stays open and takes nobody as the first", [used.gate.lockByDefault(true), used.gate.locked, await arrives(used.gate, laptop, undefined)], [false, false, true]);
  check("and locks at its next start, with whoever it wrote down meanwhile", [used.gate.lockByDefault(true), await arrives(used.gate, laptop, undefined), await arrives(used.gate, phone, undefined)], [true, true, false]);

  const open = freshGate();
  open.gate.setLocked(false);
  check("one whose owner turned it off stays off", [open.gate.lockByDefault(false), open.gate.locked, await arrives(open.gate, phone, undefined)], [false, false, true]);

  const provisioned = freshGate();
  provisioned.gate.leaveOpen();
  check("nor does one set up for somebody with no terminal on it", [provisioned.gate.lockByDefault(false), provisioned.gate.locked], [false, false]);
  const chosen = known();
  chosen.gate.leaveOpen();
  check("which opens nothing that was locked already", chosen.gate.locked, true);

  const hidden = freshGate();
  hidden.gate.lockByDefault(false);
  hidden.gate.setLocked(true);
  check("one hidden from birth takes nobody at their word", [hidden.gate.lockByDefault(false), await arrives(hidden.gate, phone, undefined)], [false, false]);

  const byHand = freshGate();
  byHand.gate.lockByDefault(false);
  byHand.gate.vouch(b64(laptop.publicKey), kthOf(laptop.publicKey), principal(), null, now);
  check("let in over loopback, the app on it is the first", await arrives(byHand.gate, phone, undefined), false);

  // An app speaks for the devices it was told of, rather than compared a code with, only where the lock is the machine's own.
  const said = (made: ReturnType<typeof freshGate>): boolean => made.gate.lockedByHand;
  const own = freshGate();
  own.gate.lockByDefault(false);
  const before = said(own);
  own.gate.setLocked(true);
  check("the machine says whether somebody turned the lock on, or it did itself", [before, said(own), said(open), said(known())], [false, true, false, true]);
  own.gate.setLocked(false);
  check("and with it off nobody did", said(own), false);
  const earlier = freshGate();
  earlier.store.setLocked(true);
  check("a lock from before the machine kept this is somebody's", said(earlier), true);

  // Made while the machine's lock was its own, and shown to it after its owner turned the lock on.
  const word = await vouch(now, laptop, machine.publicKey, phone.publicKey, "device", "told");
  const itself = freshGate();
  itself.gate.admit(peerOf(laptop), principal({ deviceId: "dv_laptop" }), null, now);
  itself.gate.lockByDefault(true);
  const shut = known();
  check(
    "a word about a device nobody compared a code of opens a machine that locked itself, and never one its owner locked",
    [await arrives(itself.gate, phone, [word]), await arrives(shut.gate, phone, [word]), await arrives(shut.gate, phone, [word, await vouch()])],
    [true, false, true],
  );

  const emptied = known();
  emptied.gate.remove(kthOf(laptop.publicKey), now);
  check("a list emptied later is not a machine with nobody yet", await arrives(emptied.gate, phone, undefined), false);
}

{
  const entry = readFileSync(new URL("./daemon.ts", import.meta.url), "utf8");
  check(
    "decided after enrollment and before the listener or the dial, on loopback alone, and off where the environment says",
    [
      entry.indexOf("await buildVerifier()") < entry.indexOf("deviceGate.lockByDefault(usedBefore)"),
      entry.indexOf("deviceGate.lockByDefault(usedBefore)") < entry.indexOf("RelayTunnel.start({"),
      /authMode !== "shared_secret" && listensOn === "loopback" && !SWITCHED_OFF\.has\(\(process\.env\["REEMOAT_DEVICE_APPROVAL"\]/.test(entry),
    ],
    [true, true, true],
  );
  check("the app's thumbprint of a key is the daemon's", [keyThumbprint(b64(phone.publicKey)), keyThumbprint("short"), keyThumbprint(`${b64(phone.publicKey).slice(0, 42)}!`)], [kthOf(phone.publicKey), null, null]);
}

/** The real responder over a pipe. Nothing listens on loopback, so being let in reads as the 502 of a daemon that is not there. */
async function dial(gate: DeviceGate, who: { secretKey: Uint8Array }, hello: HelloFrame): Promise<string> {
  const toDaemon = new PassThrough();
  const toPeer = new PassThrough();
  serveSecureSession({ stream: Duplex.from({ readable: toDaemon, writable: toPeer }), staticKey: here, verifier, devices: gate, local: { host: "127.0.0.1", port: 9 } });
  const exchange = ChannelExchange.start({
    staticKey: localStaticKey(who.secretKey),
    remoteStatic: machine.publicKey,
    hello,
    request: { method: "GET", path: "/health" },
    carrier: { send: (bytes) => void toDaemon.write(bytes) },
    maxResponseBytes: 1024,
  });
  toPeer.on("data", (chunk: Buffer) => exchange.receiveBytes(new Uint8Array(chunk)));
  toPeer.on("close", () => exchange.closed());
  exchange.opened();
  const outcome = await exchange.outcome;
  toDaemon.destroy();
  return outcome.kind === "refused" ? (outcome.reason === DEVICE_NOT_APPROVED ? "waits" : outcome.requestSent ? "in" : outcome.reason) : outcome.kind === "answered" ? "in" : outcome.kind;
}

{
  const { gate, store } = freshGate();
  gate.admit(peerOf(laptop), principal({ subject: "u_ab" }), null, now);
  gate.setLocked(true);
  const token = boundToken("u_ab", kthOf(phone.publicKey));
  check("over a real channel: no word, a wrong one, and the right one", [await dial(gate, phone, { capability: token }), await dial(gate, phone, { capability: token, vouches: [await vouch(now, generateStaticKey())] }), await dial(gate, phone, { capability: token, vouches: [await vouch()] })], ["waits", "waits", "in"]);
  const thief = generateStaticKey();
  check("somebody else's word presented with a capability of one's own", await dial(gate, thief, { capability: boundToken("u_ab", kthOf(thief.publicKey)), vouches: [await vouch()] }), "waits");
  check("an unsigned capability is refused before any word is weighed", [await dial(gate, thief, { capability: "nonsense", vouches: [await vouch(now, laptop, machine.publicKey, thief.publicKey)] }) !== "in", store.get(kthOf(thief.publicKey))?.state], [true, "pending"]);
  const server = generateStaticKey();
  const link = signedClaims({ sub: "u_ab", lnk: "lk_7", src: "m_server", srcl: "server", cnf: { jkt: kthOf(server.publicKey) } });
  check("a link's own hello is read the same", [await dial(gate, server, { capability: link }), await dial(gate, server, { capability: link, vouches: [await vouch(now, laptop, machine.publicKey, server.publicKey, "machine")] })], ["waits", "in"]);
  check("a guest's own device brings in a guest's next one, with what a guest may do", await (async () => {
    const first = generateStaticKey();
    const second = generateStaticKey();
    gate.add({ publicKey: b64(first.publicKey), kth: kthOf(first.publicKey), kind: "device", ref: null, subject: "u_guest" }, null);
    return [
      await dial(gate, second, { capability: tokenWith("u_guest", ["session:read"], { jkt: kthOf(second.publicKey) }), vouches: [await vouch(now, laptop, machine.publicKey, second.publicKey)] }),
      await dial(gate, second, { capability: tokenWith("u_guest", ["session:read"], { jkt: kthOf(second.publicKey) }), vouches: [await vouch(now, first, machine.publicKey, second.publicKey)] }),
    ];
  })(), ["waits", "in"]);
}

{
  const token = "t";
  const target = { id: "m_t", name: "mini", key: b64(machine.publicKey), relayUrl: null };
  const said = await vouch(now, laptop, machine.publicKey, phone.publicKey, "machine");
  const read = linksFromBody({ links: [{ id: "lk_1", token, expiresAt: 1, target, vouches: [said, { by: 1 }] }, { id: "lk_2", token, expiresAt: 1, target }] });
  const stores = openStores({ path: ":memory:", instanceId: "i_approvals" });
  const links = new SqlitePeerLinkStore(stores.db);
  if (typeof read !== "string") links.replaceAll(read);
  check("a link keeps what the app said of this machine, and one that came without says nothing", links.list().map((one) => one.vouches), [[said], []]);
  stores.close();
}
