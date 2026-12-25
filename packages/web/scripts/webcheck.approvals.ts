import { readFileSync } from "node:fs";
import { approvalCode, generateStaticKey, keyFingerprint, localStaticKey, makeVouch, readVouch, VOUCH_RENEW_MS } from "@reemoat/protocol";
import {
  ApprovalDesk,
  askingCode,
  owedVouches,
  seedTrust,
  stillAsking,
  vouchWriter,
  wantedVouches,
  type Asking,
  type MadeVouch,
  type SentVouch,
  type VouchTarget,
} from "../src/approvals.js";
import { dropTrust, saveTrust, startTrust, trustOf } from "../src/trust.js";
import type { DeviceRecord } from "../src/wire.js";
import { check, report } from "./webcheck.env.js";

// Who this device says is its owner's (Q1.668): what it may take the server's word for, what it says, and to whom.
process.stdout.write("\nletting a new device in from this one\n");

const pair = () => generateStaticKey();
const text = (key: { publicKey: Uint8Array }): string => Buffer.from(key.publicKey).toString("base64url");
const self = pair();
const mac = pair();
const server = pair();
const phone = pair();
const HERE = "dv_here";

const target = (id: string, key: string | null, more: Partial<VouchTarget> = {}): VouchTarget => ({
  id,
  key,
  owned: true,
  enrolled: true,
  linked: true,
  visibility: { mode: "all", devices: [], agents: true },
  lockedByHand: false,
  ...more,
});
const lands = (list: ReturnType<typeof seedTrust>, machines: VouchTarget[]): string[] => wantedVouches(list, machines).map((one) => `${one.kind} ${one.ref} at ${one.machine}`).sort();

{
  dropTrust(HERE);
  check("a device that never kept a list has none, which is not an empty one", trustOf(HERE), null);
  startTrust(HERE);
  check("one the server has just named starts with nobody on it", trustOf(HERE), { keys: {}, later: {} });
  saveTrust(HERE, { keys: { dv_phone: { key: text(phone), kind: "device" } }, later: { m_x: text(mac) } });
  check("what is kept is read back", trustOf(HERE), { keys: { dv_phone: { key: text(phone), kind: "device" } }, later: { m_x: text(mac) } });
  window.localStorage.setItem(`reemoat.trusted.${HERE}`, JSON.stringify({ keys: { a: { key: "short", kind: "device" }, b: { key: text(phone), kind: "person" }, c: null }, later: { d: 7 } }));
  check("and nothing in it that is not a key", trustOf(HERE), { keys: {}, later: {} });
  window.localStorage.setItem(`reemoat.trusted.${HERE}`, JSON.stringify({ keys: { a: { key: text(phone), kind: "device", seeded: "yes" } }, later: {} }));
  check("and one nobody compared a code for stays so, however that is spelled", trustOf(HERE)?.keys["a"]?.seeded, true);
  dropTrust(HERE);

  const device = (id: string, more: Partial<DeviceRecord> = {}): DeviceRecord => ({ id, name: id, platform: "macos", createdAt: 1, revokedAt: null, lastSeenAt: 1, publicKey: text(phone), approved: true, current: false, ...more });
  check(
    "a device from before the list takes, once, whoever could open everything already, and nobody who still waits",
    Object.entries(
      seedTrust(
        [device("dv_here", { current: true }), device("dv_old"), device("dv_new", { approved: false }), device("dv_gone", { revokedAt: 5 }), device("dv_keyless", { publicKey: null })],
        [{ id: "ak_1", revokedAt: null, publicKey: text(phone), approved: true }, { id: "ak_2", revokedAt: null, publicKey: null }],
        [{ id: "m_mac", key: text(mac) }],
      ).keys,
    ).map(([ref, one]) => [ref, one.kind, one.seeded]),
    [["dv_old", "device", true], ["ak_1", "device", true], ["m_mac", "machine", true]],
  );
}

{
  const list = { keys: { dv_phone: { key: text(phone), kind: "device" as const }, m_mac: { key: text(mac), kind: "machine" as const } }, later: {} };
  const both = [target("m_mac", text(mac)), target("m_server", text(server))];
  check("a trusted device is spoken for at every machine, a machine's agents at the others", lands(list, both), ["device dv_phone at m_mac", "device dv_phone at m_server", "machine m_mac at m_server"]);
  check("not at one hidden from it", lands(list, [target("m_mac", text(mac), { visibility: { mode: "listed", devices: [HERE], agents: true } })]), []);
  check("but at one that lists it", lands(list, [target("m_mac", text(mac), { visibility: { mode: "listed", devices: [HERE, "dv_phone"], agents: false } })]), ["device dv_phone at m_mac"]);
  check("and at one shared with this account, where there are no agents to speak for", lands(list, [target("m_mac", text(mac)), target("m_shared", text(server), { owned: false, visibility: undefined })]), ["device dv_phone at m_mac", "device dv_phone at m_shared"]);
  check("nothing is said to a machine this device holds no key for, or that has not joined", lands(list, [target("m_a", null), target("m_b", text(server), { enrolled: false })]), []);
  const agentsAt = (source: Partial<VouchTarget>, other: Partial<VouchTarget>): string[] => lands(list, [target("m_mac", text(mac), source), target("m_server", text(server), other)]).filter((line) => line.startsWith("machine"));
  check(
    "no agents are spoken for from a machine kept to itself, to one, to one closed to them, or under another key than was let in",
    [agentsAt({ linked: false }, {}), agentsAt({}, { linked: false }), agentsAt({}, { visibility: { mode: "all", devices: [], agents: false } }), agentsAt({ key: text(server) }, {})],
    [[], [], [], []],
  );

  // Whoever was signed in before any of this, and whoever the server says was, would otherwise walk in where the owner had shut the door (Q1.655).
  const taken = { keys: { dv_phone: { ...list.keys.dv_phone, seeded: true as const }, m_mac: { ...list.keys.m_mac, seeded: true as const } }, later: {} };
  const under = (lockedByHand: boolean | null): VouchTarget[] => both.map((one) => ({ ...one, lockedByHand }));
  check(
    "one taken on the server's word is spoken for only at a machine that locked itself, never at one its owner locked, nor at one that has not said",
    [lands(taken, under(false)).length, lands(taken, under(true)), lands(taken, under(null)), lands(list, under(true)).length],
    [3, [], [], 3],
  );
  check("and what is said of it says so, which the machine goes by if its owner locks it later", [wantedVouches(taken, both), wantedVouches(list, both)].map((all) => [...new Set(all.map((one) => one.word))]), [["told"], ["compared"]]);
  const [first] = await vouchWriter(localStaticKey(self.secretKey))(wantedVouches(taken, both), 1_800_000_000_000);
  check("inside the proof", first?.mac, (await makeVouch(localStaticKey(self.secretKey), mac.publicKey, phone.publicKey, "device", 1_800_000_000_000, "told")).mac);

  const now = 1_800_000_000_000;
  const wanted = wantedVouches(list, both);
  const made = wanted.map((one): MadeVouch => ({ ref: one.ref, publicKey: one.publicKey, machine: one.machine, machineKey: one.machineKey, at: now - 1000 }));
  const owes = (rows: MadeVouch[], at = now): number => [...owedVouches(wanted, rows, at).values()].flat().length;
  check(
    "said once it is not said again, until it goes stale, or either key moves",
    [owes([]), owes(made), owes(made, now + VOUCH_RENEW_MS), owes(made.map((one) => ({ ...one, publicKey: text(self) }))), owes(made.map((one, at) => (at === 0 ? { ...one, machineKey: text(self) } : one)))],
    [3, 0, 3, 3, 1],
  );
}

{
  const ask = (ref: string, kind: Asking["kind"], key = text(phone)): Asking => ({ ref, kind, name: ref, platform: null, publicKey: key, since: 1 });
  const list = { keys: { dv_a: { key: text(phone), kind: "device" as const } }, later: { m_a: text(mac) } };
  check(
    "asked about: whoever is not trusted by this very key, and a machine put off comes back only under another",
    stillAsking([ask("dv_a", "device"), ask("dv_a", "device", text(self)), ask("dv_b", "device"), ask("m_a", "machine", text(mac)), ask("m_a", "machine", text(server)), ask("dv_c", "device", "short")], list).map((one) => [one.ref, one.publicKey === text(phone)]),
    [["dv_a", false], ["dv_b", true], ["m_a", false]],
  );
  check("a person's own device is asked about before any machine's agents", stillAsking([ask("m_b", "machine", text(mac)), ask("dv_b", "device")], null).map((one) => one.ref), ["dv_b", "m_b"]);
  const posing = { ...ask("dv_d", "device"), name: `Pixel ${approvalCode(self.publicKey)}\u202e\u200b`, platform: "K7F2M-9QXTR" };
  check("a name comes to the card without a code of its own or anything that turns the line round", stillAsking([posing, { ...ask("dv_e", "device"), name: approvalCode(self.publicKey) }], null).map((one) => [one.name, one.platform]), [["Pixel", ""], ["Unnamed device", null]]);
  check("the code beside a device is the one its own screen shows, and beside a machine the one its daemon prints", [askingCode(ask("x", "device")), askingCode(ask("x", "key")), askingCode(ask("x", "machine", text(mac))), askingCode(ask("x", "device", "short"))], [
    approvalCode(phone.publicKey),
    approvalCode(phone.publicKey),
    keyFingerprint(mac.publicKey),
    null,
  ]);
}

/** A server that keeps what it is sent, and the desk in front of it. */
function office(waiting: Asking[], machines: VouchTarget[] = [target("m_mac", text(mac)), target("m_server", text(server))]) {
  const sent: { ref: string; publicKey: string; vouches: readonly SentVouch[] }[] = [];
  const drawn: string[][] = [];
  const held = { waiting, made: [] as MadeVouch[], reads: 0, links: 0, refuse: null as Error | null, now: 1_800_000_000_000 };
  const desk = new ApprovalDesk({
    device: () => HERE,
    self: () => localStaticKey(self.secretKey),
    read: () => {
      held.reads += 1;
      return Promise.resolve({ waiting: held.waiting, made: held.made });
    },
    send: (ref, publicKey, vouches) => {
      if (held.refuse !== null) return Promise.reject(held.refuse);
      sent.push({ ref, publicKey, vouches });
      held.waiting = held.waiting.filter((one) => one.ref !== ref);
      held.made = [...held.made.filter((one) => one.ref !== ref), ...vouches.map((one) => ({ ref, publicKey, machine: one.machine, machineKey: one.machineKey, at: one.at }))];
      return Promise.resolve();
    },
    seed: () => Promise.resolve({ keys: { dv_old: { key: text(server), kind: "device" } }, later: {} }),
    targets: () => machines,
    here: () => ({ id: "m_mac", key: text(mac) }),
    asking: (asking) => drawn.push(asking.map((one) => one.ref)),
    linksOwed: () => (held.links += 1),
    gone: (error) => (error as Error).message === "gone",
    now: () => held.now,
  });
  return { desk, sent, drawn, held };
}

{
  startTrust(HERE);
  const ask: Asking = { ref: "dv_phone", kind: "device", name: "Pixel", platform: "android", publicKey: text(phone), since: 1 };
  const { desk, sent, drawn, held } = office([ask]);
  await desk.landed({ approved: false, waiting: 0 });
  await desk.landed(null);
  check("a device that waits itself, or a server that asks nobody, is asked nothing and draws nobody", [held.reads, drawn.length], [0, 0]);
  await desk.landed({ approved: true, waiting: 1 });
  check("somebody waiting is drawn, and nothing is said for them", [drawn, sent.filter((one) => one.ref === "dv_phone").length], [[["dv_phone"]], 0]);
  check("while this computer's own machine is spoken for at the other with nobody asked", [sent.map((one) => [one.ref, one.vouches.map((entry) => entry.machine)]), held.links], [[["m_mac", ["m_server"]]], 1]);

  await desk.letIn(ask);
  const word = sent.at(-1);
  check("one press says it to every machine", [word?.ref, word?.vouches.map((one) => one.machine).sort(), drawn.at(-1)], ["dv_phone", ["m_mac", "m_server"], []]);
  const holds = async (at: typeof mac, id: string, asker = phone): Promise<boolean> => {
    const one = word?.vouches.find((entry) => entry.machine === id);
    return one !== undefined && (await readVouch(localStaticKey(at.secretKey), asker.publicKey, "device", { by: text(self), at: one.at, mac: one.mac })) === "compared";
  };
  check("in words each of them can check for itself, and nobody can use for another key", [await holds(mac, "m_mac"), await holds(server, "m_server"), await holds(server, "m_mac"), await holds(mac, "m_mac", self)], [true, true, false, false]);
  const before = [sent.length, held.reads];
  await desk.landed({ approved: true, waiting: 0 });
  await desk.landed({ approved: true, waiting: 0 });
  check("compared with the server once more, and then left alone", [sent.length - before[0]!, held.reads - before[1]!], [0, 1]);
  held.now += VOUCH_RENEW_MS + 1;
  await desk.landed({ approved: true, waiting: 0 });
  check("until it is a month old, when it is said afresh", sent.slice(before[0]).map((one) => one.ref).sort(), ["dv_phone", "m_mac"]);
  dropTrust(HERE);
}

{
  startTrust(HERE);
  const planted: Asking = { ref: "m_planted", kind: "machine", name: "server2", platform: null, publicKey: text(self), since: 1 };
  const { desk, sent, drawn, held } = office([planted], [target("m_mac", text(mac)), target("m_planted", text(self))]);
  await desk.landed({ approved: true, waiting: 1 });
  check("a machine this device was only told of is asked about, never spoken for", [drawn.at(-1), sent.some((one) => one.ref === "m_planted")], [["m_planted"], false]);
  desk.later(planted);
  await desk.landed({ approved: true, waiting: 1 });
  check("put off, it stays put off, and still nothing is said for it", [drawn.at(-1), sent.some((one) => one.ref === "m_planted")], [[], false]);

  held.refuse = new Error("the server is away");
  const failed = await desk.letIn(planted).then(() => null, (error: unknown) => (error as Error).message);
  check("a press that did not go through says so and trusts nobody", [failed, trustOf(HERE)?.keys["m_planted"]], ["the server is away", undefined]);
  dropTrust(HERE);
}

{
  dropTrust(HERE);
  const { desk, sent, held } = office([]);
  held.refuse = new Error("gone");
  await desk.landed({ approved: true, waiting: 0 });
  check("somebody the server no longer knows by that key is dropped, and the rest goes on", [Object.keys(trustOf(HERE)?.keys ?? {}), sent.length], [[], 0]);
  held.refuse = new Error("the server is away");
  dropTrust(HERE);
  held.now += 25 * 60 * 60 * 1000;
  await desk.landed({ approved: true, waiting: 0 });
  const reads = held.reads;
  await desk.landed({ approved: true, waiting: 0 });
  check("a pass that failed is not asked again on the next listing", held.reads, reads);
  held.refuse = null;
  held.now += 60_001;
  await desk.landed({ approved: true, waiting: 0 });
  check("but is a minute later, the first list taken from what stood before", sent.map((one) => one.ref).sort(), ["dv_old", "m_mac"]);
  dropTrust(HERE);
}

{
  const cp = readFileSync(new URL("../src/cp.ts", import.meta.url), "utf8");
  const store = readFileSync(new URL("../src/store.ts", import.meta.url), "utf8");
  const card = readFileSync(new URL("../src/ui/ApprovalNotice.tsx", import.meta.url), "utf8");
  report("a list is begun empty only where the server names a device this one was not", /if \(device\.id !== body\.id\) startTrust\(body\.id\)/.test(cp), "cp.ts");
  report("and goes with a device given up", /const held = currentDevice\(\);\s*if \(held !== null\) dropTrust\(held\)/.test(cp), "cp.ts");
  report("the machine here is known by the key read off it, never one the server named", /isDirect\(\) && connection\.state\(\)\.owned/.test(store), "store.ts");
  report("the code is on a line holding nothing the asker chose", /\{code !== null && <p className=\{`mt-1 \$\{APPROVAL_CODE\}`\}>\{code\}<\/p>\}/.test(card), "ApprovalNotice.tsx");
  report("letting in is the last of the two, where a double tap on the first does not reach", card.indexOf("onClick={refuse}") < card.indexOf("store.letIn(ask)"), "ApprovalNotice.tsx");
}
