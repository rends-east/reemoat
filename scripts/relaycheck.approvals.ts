import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { generateStaticKey, localStaticKey, makeVouch, MAX_VOUCHES, VOUCH_TTL_MS, type Vouch } from "@reemoat/protocol";
import { SignedTokenVerifier } from "../src/auth.js";
import { DeviceGate } from "../src/devices.js";
import { SqliteKnownDeviceStore } from "../src/store/sqlite.js";
import { jwkThumbprint, x25519Jwk } from "../src/token.js";
import { createControlPlaneApp } from "../packages/control-plane/src/app.js";
import { APPROVAL_TTL_MS, MAX_APPROVALS_OFFERED, pruneApprovals } from "../packages/control-plane/src/approvals.js";
import { adoptDevice, revokeDevice } from "../packages/control-plane/src/devices.js";
import { activePublicKeys, newApiKey, newId } from "../packages/control-plane/src/keys.js";
import { hashPassword } from "../packages/control-plane/src/password.js";
import { mintSession } from "../packages/control-plane/src/sessions.js";
import { applyControlPlaneSchema } from "../packages/control-plane/src/store.js";

export interface ApprovalsContext {
  db: DatabaseSync;
  issuer: string;
  check: (name: string, got: unknown, want: unknown) => void;
}

type StaticPair = ReturnType<typeof generateStaticKey>;
const keyText = (pair: { publicKey: Uint8Array }): string => Buffer.from(pair.publicKey).toString("base64url");

/** One device says another is its owner's (Q1.668): who may, what is kept, and that the machine at the end of it agrees. */
export async function approvals(ctx: ApprovalsContext): Promise<void> {
  const { db, issuer, check } = ctx;
  process.stdout.write("\na new device, approved from one already in use\n");

  check("the bounds the two packages each write down are the same", [MAX_APPROVALS_OFFERED, APPROVAL_TTL_MS], [MAX_VOUCHES, VOUCH_TTL_MS]);

  const app = createControlPlaneApp({ db, issuer, tokenTtlSeconds: 300, relayUrl: "https://relay.example" });
  type Who = { user: string; device: string; key: StaticPair; headers: Record<string, string> };
  const password = "correct horse battery staple 9";
  const hash = await hashPassword(password, "public");
  const person = (name: string): string => {
    const id = newId("u");
    db.prepare("INSERT INTO users (id, name, is_admin, created_at) VALUES (?, ?, 0, ?)").run(id, `${name}-${id}`, Date.now());
    db.prepare("INSERT INTO user_passwords (user_id, hash, updated_at) VALUES (?, ?, ?)").run(id, hash, Date.now());
    return id;
  };
  const signedIn = (user: string, name: string): Who => {
    const key = generateStaticKey();
    const device = adoptDevice(db, user, null, { name, platform: "macos", publicKey: keyText(key) });
    const minted = mintSession(db, user, { ip: null, userAgent: null }, device);
    return { user, device, key, headers: { authorization: `Bearer ${minted.token}`, "content-type": "application/json" } };
  };
  const send = (who: { headers: Record<string, string> }, method: string, path: string, body?: unknown): Promise<Response> =>
    Promise.resolve(app.request(path, { method, headers: who.headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
  const said = async (response: Response): Promise<[number, string]> => [response.status, ((await response.json()) as { error?: { code?: string } }).error?.code ?? "ok"];
  const json = async (response: Response): Promise<any> => await response.json();
  const standing = async (who: { headers: Record<string, string> }): Promise<unknown> => (await json(await send(who, "GET", "/v1/machines"))).approval;
  const waiting = async (who: Who): Promise<string[]> => (await json(await send(who, "GET", "/v1/me/approvals"))).waiting.map((one: { ref: string }) => one.ref);

  const owner = person("approver");
  const laptop = signedIn(owner, "laptop");
  check("the account's first device waits for nobody", await standing(laptop), { approved: true, waiting: 0 });
  const phone = signedIn(owner, "phone");
  check("the next one does, and is not told who else does", [await standing(phone), await waiting(phone)], [{ approved: false, waiting: 0 }, []]);
  check("which the first is told of, by the key it dials with", [await standing(laptop), (await json(await send(laptop, "GET", "/v1/me/approvals"))).waiting.map((one: Record<string, unknown>) => [one["ref"], one["kind"], one["name"], one["platform"], one["publicKey"]])], [
    { approved: true, waiting: 1 },
    [[phone.device, "device", "phone", "macos", keyText(phone.key)]],
  ]);
  check("the devices' own list says it too", (await json(await send(laptop, "GET", "/v1/me/devices"))).devices.map((one: Record<string, unknown>) => [one["name"], one["approved"]]).sort(), [["laptop", true], ["phone", false]]);

  // Two machines of the owner's, and the gate each would run.
  const machine = async (who: Who, name: string): Promise<{ id: string; key: StaticPair; gate: DeviceGate; answer: Record<string, unknown> }> => {
    const made = await json(await send(who, "POST", "/v1/machines", { name }));
    const key = generateStaticKey();
    const answer = await json(await app.request("/v1/enroll", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: made.enrollment.code, machineKey: keyText(key) }) }));
    const store = new DatabaseSync(":memory:");
    store.exec(readFileSync(new URL("../src/store/schema.sql", import.meta.url), "utf8"));
    const gate = new DeviceGate(new SqliteKnownDeviceStore(store), () => keyText(key));
    gate.lockByDefault(false);
    return { id: made.machine.id, key, gate, answer };
  };
  const mac = await machine(laptop, "mac");
  const server = await machine(laptop, "server");
  check("a machine somebody set up asks about new devices", mac.answer["deviceApproval"], true);

  const enters = async (who: { headers: Record<string, string>; key: StaticPair }, at: typeof mac): Promise<[number, boolean]> => {
    const minted = await json(await send(who, "POST", "/v1/tokens", { machine: at.id }));
    const kth = jwkThumbprint(x25519Jwk(who.key.publicKey));
    const verified = new SignedTokenVerifier({ identity: { machineId: at.id, issuer, keys: activePublicKeys(db).map((one) => ({ kid: one.kid, jwk: one.jwk })) } }).verify(minted.token, Date.now(), { peerKeyThumbprint: kth });
    if (!verified.ok) return [-1, false];
    const peer = { kth, publicKey: who.key.publicKey };
    await at.gate.takeVouches(peer, verified.principal, null, minted.vouches, localStaticKey(at.key.secretKey));
    return [minted.vouches.length, at.gate.admit(peer, verified.principal, null)];
  };
  check("the first device in needs nobody's word", [await enters(laptop, mac), await enters(laptop, server)], [[0, true], [0, true]]);
  check("the phone is minted a capability and still let in nowhere", [await enters(phone, mac), await enters(phone, server)], [[0, false], [0, false]]);

  const about = async (by: Who, asker: { ref: string; publicKey: Uint8Array }, at: typeof mac, kind: "device" | "machine" = "device", when = Date.now()): Promise<Vouch & { machine: string; machineKey: string }> => ({
    ...(await makeVouch(localStaticKey(by.key.secretKey), at.key.publicKey, asker.publicKey, kind, when)),
    machine: at.id,
    machineKey: keyText(at.key),
  });
  // A machine's agents, let in to another machine on the same word: a planted machine would else message them on the server's.
  {
    const waits = async (): Promise<unknown> => (await json(await send(laptop, "GET", "/v1/me/approvals"))).waiting.filter((one: { kind: string }) => one.kind === "machine").map((one: Record<string, unknown>) => [one["name"], one["publicKey"]]).sort();
    check("two machines wait for somebody to say their agents may message each other's", await waits(), [["mac", keyText(mac.key)], ["server", keyText(server.key)]]);
    const speak = async (from: typeof mac, to: typeof mac): Promise<Response> =>
      send(laptop, "POST", "/v1/me/approvals", { ref: from.id, publicKey: keyText(from.key), vouches: [await about(laptop, { ref: from.id, publicKey: from.key.publicKey }, to, "machine")] });
    await speak(mac, server);
    check("spoken for, one no longer does", await waits(), [["server", keyText(server.key)]]);
    await speak(server, mac);
    check("nor the other", await waits(), []);
    const links = await json(await send(laptop, "POST", `/v1/machines/${mac.id}/links`));
    check("a link carries what was said of its machine, for the one it leads to", links.links.map((one: { target: { id: string }; vouches: Vouch[] }) => [one.target.id, one.vouches.map((entry) => entry.by)]), [[server.id, [keyText(laptop.key)]]]);
    await send(laptop, "PUT", `/v1/machines/${server.id}/visibility`, { agents: false });
    db.prepare("DELETE FROM approvals WHERE ref = ?").run(mac.id);
    check("nor does one that could reach no other", await waits(), []);
    await send(laptop, "PUT", `/v1/machines/${server.id}/visibility`, { agents: true });
    await speak(mac, server);
  }

  const phoneAsks = { ref: phone.device, publicKey: phone.key.publicKey };
  const good = await about(laptop, phoneAsks, mac);
  const body = { ref: phone.device, publicKey: keyText(phone.key), vouches: [good] };
  const stranger = signedIn(person("stranger"), "theirs");
  const script = newApiKey();
  const scriptId = newId("ak");
  db.prepare("INSERT INTO api_keys (id, user_id, prefix, key_hash, created_at) VALUES (?, ?, ?, ?, ?)").run(scriptId, owner, script.prefix, script.hash, Date.now());
  const scriptKey = generateStaticKey();
  const scripted = { key: scriptKey, headers: { authorization: `Bearer ${script.key}`, "content-type": "application/json" } };
  check(
    "it cannot approve itself, nor can a key, nor can somebody else's device",
    [await said(await send(phone, "POST", "/v1/me/approvals", body)), await said(await send(scripted, "POST", "/v1/me/approvals", body)), await said(await send(stranger, "POST", "/v1/me/approvals", body))],
    [[403, "device_waiting"], [409, "device_required"], [404, "approval_not_found"]],
  );
  check(
    "nor is a word taken about a key it no longer has, or that is not one",
    [
      await said(await send(laptop, "POST", "/v1/me/approvals", { ...body, publicKey: keyText(generateStaticKey()) })),
      await said(await send(laptop, "POST", "/v1/me/approvals", { ...body, vouches: [{ ...good, mac: "short" }] })),
      await said(await send(laptop, "POST", "/v1/me/approvals", { ...body, vouches: [{ ...good, at: Date.now() + 3 * 86_400_000 }] })),
      await said(await send(laptop, "POST", "/v1/me/approvals", { ...body, vouches: "all" })),
    ],
    [[409, "approval_key_changed"], [400, "bad_request"], [400, "bad_request"], [400, "bad_request"]],
  );
  check("and none of it approved the phone", await standing(phone), { approved: false, waiting: 0 });

  const elsewhere = { ...good, machine: "m_nobodys" };
  check("one press, for both machines at once", await json(await send(laptop, "POST", "/v1/me/approvals", { ...body, vouches: [good, await about(laptop, phoneAsks, server), elsewhere] })), { approved: true, kept: 2 });
  check("the phone is told, and nobody waits", [await standing(phone), await standing(laptop)], [{ approved: true, waiting: 0 }, { approved: true, waiting: 0 }]);
  check("and it enters both, neither having been asked", [await enters(phone, mac), await enters(phone, server)], [[1, true], [1, true]]);
  check("what was said is read back, so it is not said again", (await json(await send(laptop, "GET", "/v1/me/approvals"))).made.filter((one: { ref: string }) => one.ref === phone.device).map((one: Record<string, unknown>) => [one["ref"], one["machine"], one["machineKey"]]).sort(), [
    [phone.device, mac.id, keyText(mac.key)],
    [phone.device, server.id, keyText(server.key)],
  ].sort());
  check("the phone, being in, may bring in the next", await (async () => {
    const tablet = signedIn(owner, "tablet");
    const asks = { ref: tablet.device, publicKey: tablet.key.publicKey };
    const before = await enters(tablet, mac);
    await send(phone, "POST", "/v1/me/approvals", { ref: tablet.device, publicKey: keyText(tablet.key), vouches: [await about(phone, asks, mac)] });
    return [before, await enters(tablet, mac)];
  })(), [[0, false], [1, true]]);

  // The server making a word up: it holds every public key and no secret one.
  {
    const planted = signedIn(owner, "planted");
    const forged = await makeVouch(localStaticKey(generateStaticKey().secretKey), server.key.publicKey, planted.key.publicKey, "device", Date.now());
    db.prepare("INSERT INTO approvals (user_id, ref, asker_key, machine_id, machine_key, by_key, at, mac) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
      owner, planted.device, keyText(planted.key), server.id, keyText(server.key), keyText(laptop.key), forged.at, forged.mac,
    );
    db.prepare("UPDATE devices SET approved = 1 WHERE id = ?").run(planted.device);
    check("a word the server wrote itself reaches the machine and opens nothing", await enters(planted, server), [1, false]);
    revokeDevice(db, owner, planted.device);
  }

  check("a script's key is bound, and waits like a device", [
    (await send(scripted, "PUT", "/v1/me/keys/current/binding", { publicKey: keyText(scriptKey) })).status,
    await standing(scripted),
    (await json(await send(laptop, "GET", "/v1/me/approvals"))).waiting.map((one: Record<string, unknown>) => [one["ref"], one["kind"], one["name"]]),
    await enters(scripted, mac),
  ], [200, { approved: false, waiting: 0 }, [[scriptId, "key", script.prefix]], [0, false]]);
  await send(laptop, "POST", "/v1/me/approvals", { ref: scriptId, publicKey: keyText(scriptKey), vouches: [await about(laptop, { ref: scriptId, publicKey: scriptKey.publicKey }, mac)] });
  check("until somebody says it is theirs", [await standing(scripted), await enters(scripted, mac)], [{ approved: true, waiting: 0 }, [1, true]]);

  // Another key is another device.
  {
    const again = generateStaticKey();
    const same = await send(phone, "POST", "/v1/me/devices", { id: phone.device, name: "phone", platform: "macos", publicKey: keyText(phone.key) });
    check("registering the same key on every start asks nobody again", [same.status, await standing(phone)], [200, { approved: true, waiting: 0 }]);
    await send(phone, "POST", "/v1/me/devices", { id: phone.device, name: "phone", platform: "macos", publicKey: keyText(again) });
    const rekeyed = { ...phone, key: again };
    check("another key on it does, and is offered nothing said of the last", [await standing(rekeyed), await enters(rekeyed, server)], [{ approved: false, waiting: 0 }, [0, false]]);
    check("nor may it still bring anybody in", await said(await send(rekeyed, "POST", "/v1/me/approvals", body)), [403, "device_waiting"]);
  }

  // Everything a stolen password can say about an approved device: its id is on every sign-in's list, and its key is not.
  {
    const victim = person("victim");
    const first = signedIn(victim, "first");
    const signIn = async (device: Record<string, unknown>): Promise<{ deviceId: string; headers: Record<string, string> }> => {
      const answer = await json(await app.request("/v1/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: `victim-${victim}`, password, device }) }));
      return { deviceId: answer.deviceId, headers: { authorization: `Bearer ${answer.token}`, "content-type": "application/json" } };
    };
    const thiefKey = generateStaticKey();
    const thief = await signIn({ name: "first", platform: "macos", id: first.device, publicKey: keyText(thiefKey) });
    const listed = (await json(await send(thief, "GET", "/v1/me/devices"))).devices as { id: string; publicKey: string | null }[];
    check("a sign-in naming a device somebody is signed in on is a new one, and waits", [thief.deviceId === first.device, await standing(thief)], [false, { approved: false, waiting: 0 }]);
    check("it reads the others' names and no key but its own", [listed.length, listed.find((one) => one.id === first.device)?.publicKey, listed.find((one) => one.id === thief.deviceId)?.publicKey], [2, null, keyText(thiefKey)]);
    check("the owner's own app, its sign-in lost and its key kept, is itself again beside it", (await signIn({ name: "first", platform: "macos", id: first.device, publicKey: keyText(first.key) })).deviceId, first.device);
    db.prepare("UPDATE user_sessions SET revoked_at = ? WHERE device_id = ?").run(Date.now(), first.device);
    const next = await signIn({ name: "first", platform: "macos", id: first.device, publicKey: keyText(thiefKey) });
    const keyless = await signIn({ name: "first", platform: "macos", id: first.device });
    check("nor is one signed out of taken with another key, or with none", [next.deviceId === first.device, keyless.deviceId === first.device], [false, false]);
    const back = await signIn({ name: "first", platform: "macos", id: first.device, publicKey: keyText(first.key) });
    check("while the device itself comes back as itself, approved", [back.deviceId, await standing(back)], [first.device, { approved: true, waiting: 2 }]);

    const own = await machine({ ...first, headers: back.headers }, "own");
    const seen = `/v1/machines/${own.id}/visibility`;
    check(
      "a waiting device hides no machine and quiets none, which would hide it from whoever turns that device away",
      [await said(await send(next, "PUT", seen, { mode: "listed" })), await said(await send(keyless, "PUT", seen, { mode: "listed" })), await said(await send(next, "PUT", seen, { agents: false })), await said(await send(back, "PUT", seen, { mode: "listed" }))],
      [[403, "device_waiting"], [403, "device_waiting"], [403, "device_waiting"], [200, "ok"]],
    );
    check("showing one to every device is the way back, and is refused to nobody", await (async () => {
      await send(next, "POST", `${seen}/me`);
      return said(await send(next, "PUT", seen, { mode: "all" }));
    })(), [200, "ok"]);
  }

  // Turning one away.
  {
    const thief = signedIn(owner, "thief");
    check("an approved device turns a waiting one away with no password", (await send(laptop, "DELETE", `/v1/me/devices/${thief.device}`)).status, 200);
    check("which signs it out", (await send(thief, "GET", "/v1/machines")).status, 401);
    const second = signedIn(owner, "second");
    check("a waiting one turns nobody away without it", [(await send(second, "DELETE", `/v1/me/devices/${laptop.device}`)).status !== 200, (await send(second, "DELETE", `/v1/me/devices/${phone.device}`)).status !== 200], [true, true]);
    await send(laptop, "POST", "/v1/me/approvals", { ref: second.device, publicKey: keyText(second.key), vouches: [await about(laptop, { ref: second.device, publicKey: second.key.publicKey }, server)] });
    check("nor does an approved one another approved one", (await send(laptop, "DELETE", `/v1/me/devices/${second.device}`)).status !== 200, true);
    revokeDevice(db, owner, second.device);
    check("what was said of a retired device goes with it", db.prepare("SELECT COUNT(*) AS n FROM approvals WHERE ref = ?").get(second.device)?.["n"], 0);
  }

  {
    const pair = person("pair");
    const first = signedIn(pair, "first");
    const second = signedIn(pair, "second");
    revokeDevice(db, pair, first.device);
    check("left with nobody to ask, a waiting device is taken as the first", await standing(second), { approved: true, waiting: 0 });
    check("and the next one waits for it", [await standing(signedIn(pair, "third")), await standing(second)], [{ approved: false, waiting: 0 }, { approved: true, waiting: 1 }]);
    const lone = person("lone");
    const only = signedIn(lone, "only");
    revokeDevice(db, lone, only.device);
    check("with every other device retired, the next is the first again", await standing(signedIn(lone, "replacement")), { approved: true, waiting: 0 });
  }

  {
    const machineId = mac.id;
    db.prepare("UPDATE approvals SET at = ? WHERE machine_id = ? AND ref = ?").run(Date.now() - APPROVAL_TTL_MS - 1, machineId, scriptId);
    const minted = await json(await send(scripted, "POST", "/v1/tokens", { machine: machineId }));
    check("a stale word is not offered", minted.vouches, []);
    pruneApprovals(db);
    check("and is swept", db.prepare("SELECT COUNT(*) AS n FROM approvals WHERE machine_id = ? AND ref = ?").get(machineId, scriptId)?.["n"], 0);
  }

  // What stood before the question was asked.
  {
    const old = new DatabaseSync(":memory:");
    old.exec("CREATE TABLE devices (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, platform TEXT NOT NULL, created_at INTEGER NOT NULL, revoked_at INTEGER, public_key TEXT, key_set_at INTEGER)");
    old.exec("INSERT INTO devices VALUES ('dv_old', 'u_1', 'laptop', 'macos', 1, NULL, 'k', 1)");
    applyControlPlaneSchema(old);
    check("a device registered before this is taken as approved", old.prepare("SELECT approved FROM devices WHERE id = 'dv_old'").get()?.["approved"], 1);
  }
}
