import { spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { serve } from "@hono/node-server";
import { createControlPlaneApp } from "../packages/control-plane/src/app.js";
import { adoptDevice } from "../packages/control-plane/src/devices.js";
import { newApiKey, newId } from "../packages/control-plane/src/keys.js";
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

const x25519Key = (): string => String(generateKeyPairSync("x25519").publicKey.export({ format: "jwk" })["x"]);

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

/** Which of an owner's devices a machine is shown to (Q1.665). */
export async function visibility(ctx: VisibilityContext): Promise<void> {
  const { db, issuer, check } = ctx;
  process.stdout.write("\nwhich of its owner's devices a machine is shown to\n");

  const app = createControlPlaneApp({ db, issuer, tokenTtlSeconds: 300 });
  type Who = { id: string; headers: Record<string, string>; device: string | null };
  const person = (name: string): string => {
    const id = newId("u");
    db.prepare("INSERT INTO users (id, name, is_admin, created_at) VALUES (?, ?, 0, ?)").run(id, `${name}-${id}`, Date.now());
    return id;
  };
  const signedIn = (user: string, deviceName: string | null): Who => {
    const key = x25519Key();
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

  const enroll = async (code: string, publicKey: string): Promise<Record<string, unknown>> =>
    (await (await app.request("/v1/enroll", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, machineKey: publicKey }) })).json()) as Record<string, unknown>;
  check("a hidden machine joins like any other", (await enroll(home.code, x25519Key()))["machineId"], home.id);
  check("and so does one shown to all", (await enroll(server.code, x25519Key()))["machineId"], server.id);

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
  check("a device may ask to be shown it: the list is all this is", (await send(phone, "POST", `/v1/machines/${home.id}/visibility/me`)).status, 200);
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

  const devices = async (who: Who): Promise<Record<string, unknown>[]> =>
    ((await (await send(who, "GET", "/v1/me/devices")).json()) as { devices: Record<string, unknown>[] }).devices;
  const listedKeys = ((await (await send(laptop, "GET", "/v1/me/keys")).json()) as { keys: Record<string, unknown>[] }).keys;
  const listedDevices = await devices(laptop);
  check(
    "the account's devices and keys are listed with no public key",
    [listedDevices.length, [...listedDevices, ...listedKeys].filter((row) => "publicKey" in row || "approved" in row)],
    [2, []],
  );
  await send(laptop, "DELETE", `/v1/me/devices/${phone.device}`);

  check("the server itself is told nothing of who sees it by a script it hides from", (await listing(script)).hidden.map((one) => Object.keys(one).sort()), [
    ["id", "lastSeenAt", "name"],
  ]);
  check("and any device may still give it up", [(await send(script, "POST", `/v1/machines/${home.id}/revoke`)).status, rowsOf(home.id)], [200, [0, 0]]);
}
